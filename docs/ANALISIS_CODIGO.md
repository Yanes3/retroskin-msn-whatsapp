# Análisis del código (2026-12-02)

## En qué está hecho

Retro Messenger es una app de escritorio **Electron** que carga WhatsApp Web y le pone
encima la apariencia de MSN Messenger 7.5 o ICQ 2000b. No usa ningún framework de
interfaz (ni React, ni Vue): todo es **TypeScript** y **CSS** sin librerías, compilado
con **electron-vite** y empaquetado con **electron-builder**.

| Lenguaje | Líneas | Dónde |
|---|---|---|
| TypeScript | ~3 870 | `src/main` (proceso principal), `src/preload` (lo que corre dentro de WhatsApp), `src/renderer` (el marco de la ventana), `src/shared` |
| CSS | ~3 150 | `src/wa/css` (skin sobre WhatsApp), `src/renderer/styles` (marco) |
| HTML | ~1 390 | `src/renderer/index.html`, página web de descarga en `web/` |
| JavaScript (módulos .mjs) | ~720 | `scripts/` (vista de prueba, capturas, iconos) |
| Bash | ~80 | `scripts/empaquetar-linux.sh`, instalador de Linux |

Archivos clave:

- `src/preload/whatsapp.ts` (1 480 líneas): el corazón. Marca los nodos de WhatsApp con
  atributos `data-wm-*` y dibuja una capa propia (`#wm-root`: barras, botón Enviar,
  fotos, perfil, pie de la lista).
- `src/wa/selectors.ts`: los `data-testid` de WhatsApp de los que depende todo.
- `src/wa/css/msn.css` + `msn-75.css` + `msn-dark.css`: el skin MSN en tres capas
  (base, rediseño 7.5, modo oscuro).
- `src/main/index.ts`: ventana, zoom (115 %), sonidos, notificaciones, opciones.

## Cómo funciona el frontend (y por qué falla)

El skin no controla el HTML: WhatsApp lo genera y lo cambia cuando quiere. La app
solo puede **marcar** nodos existentes y **sobrescribir** su CSS. Casi todas las fallas
visuales vistas en esta sesión vienen de ahí:

1. **Se suponía una estructura de WhatsApp que no era la real.** La vista de prueba
   (`npm run preview:retro`) imitaba un WhatsApp simplificado. La cabecera de la lista,
   los filtros, la barra de iconos, los paneles laterales (`drawer-*`) y el ancho
   mínimo de 748 px no existían en ella, así que lo que se veía bien en la prueba fallaba
   en la app real. Desde 2026-12-02 la vista de prueba copia la estructura medida con
   Ctrl+Shift+D, pero hay que volver a medir cada vez que WhatsApp cambie.
2. **Diseño pensado para una sola ventana grande.** No había nada para ventanas
   pequeñas: el contenido se salía por la derecha y se cortaba (fotos, Enviar). Ya está
   corregido (modo estrecho), pero no hay pruebas automáticas a varios tamaños.
3. **Lógica que depende de lo que hay en pantalla.** WhatsApp solo dibuja los mensajes
   visibles. Las reglas que deciden por lo visible (por ejemplo, «¿es un grupo?») cambiaban
   al hacer scroll y movían los mensajes. Corregido para los grupos; vale la pena revisar
   las demás decisiones de ese tipo en `markMessages`.
4. **Capa propia con posiciones fijas.** La barra de herramientas, Enviar y las fotos son
   elementos `position: fixed` colocados con variables (`--wm-main-left`,
   `--wm-footer-top`…) que se recalculan en cada `tick`. Si WhatsApp mueve algo sin que
   se recalcule, la capa queda desalineada durante un momento.
5. **Guerra de especificidad.** 404 `!important` y 42 selectores `:has()` en
   `src/wa/css`. Una regla nueva puede perder contra otra sin que se note (pasó con el
   botón «Buscar un contacto» en modo estrecho). Además `:has()` sobre un DOM grande
   como el de WhatsApp es caro de recalcular.
6. **Idioma mezclado.** Los textos de la app estaban fijos en español (MSN) o en inglés
   (ICQ), sin importar el idioma de WhatsApp. **Corregido el 2026-12-02:** la app habla el
   idioma de WhatsApp. El preload lee el `<html lang>` de WhatsApp (o el del navegador
   mientras WhatsApp no lo pone), lo manda con `wa:lang` y el proceso principal lo guarda en
   el ajuste `lang`. Inglés por defecto, español si WhatsApp está en español. Los textos
   están en pares español/inglés con `translator()` de `src/shared/i18n.ts`; los del CSS
   («dice:», «Para:») tienen una regla `html[data-wm-lang='es']` por cada texto. La vista
   de prueba acepta `?lang=es`. El texto del zumbido (`*ZUMBIDO*`) no cambia con el idioma,
   porque las otras copias de la app lo buscan así.
7. **Detalles visuales pendientes:**
   - En modo estrecho la fila «Archivados» puede quedar con el texto cortado.
   - Los mensajes con foto, video o sticker tienen un recuadro más ancho que el archivo.
   - La barra de iconos de WhatsApp (64 px) sigue a la izquierda en modo estrecho.
8. **Sin pruebas ni linter.** No hay tests, ESLint ni Prettier; la única verificación es
   `npm run typecheck`. Las revisiones visuales se hacen a mano.

## Recomendaciones, por prioridad

1. Capturas automáticas de la vista de prueba a 3 tamaños (pequeño, mediano, grande) en
   claro y oscuro, para comparar antes de cada versión. Los scripts de
   `scripts/capture-web.mjs` ya sirven de base.
2. Agrupar las reglas del skin MSN en capas CSS (`@layer base, msn75, dark, narrow`) para
   dejar de depender de `!important` y del orden de los archivos.
3. Repasar `markMessages` y `watchChatList` buscando otras decisiones que dependan de lo
   que está en pantalla.
4. Añadir ESLint con reglas básicas de TypeScript.
