# Retro Messenger para WhatsApp

WhatsApp Web con la cara de **MSN Messenger 7.5** o **ICQ 2000b**.

## Novedades de la versión 0.2.6

- **Rediseño de MSN 7.5:** franjas de título azules, lista de contactos bajo "Contactos", historial y caja de texto hundidos como en el original, y modo oscuro rehecho con la misma paleta.
- **ICQ oscuro:** nueva skin *ICQ 2000b (oscuro)*, el Windows 98 en gris carbón. Se elige en el menú de skins.
- **Todo al 115 %:** las tres skins usan el mismo tamaño y la lista de contactos se lee mejor.
- **Solo el botón X:** en Linux la ventana muestra solo el botón de cerrar. Minimizar y maximizar no tienen sentido en un gestor en mosaico como Hyprland.
- **Enviar archivos:** abre un menú propio (*Enviar un archivo…* / *Enviar fotos o videos…*). Ya no se abre el menú de WhatsApp Web, ni se vuelve a abrir solo al cancelar o terminar.
- **Botones que ahora funcionan:** *Buscar un contacto* y *Personaliza tu Messenger*.
- **Botones quitados:** Invitar, Actividades y Juegos, que no hacían nada.
- **Alineación:** el botón Enviar queda a la altura de la caja de texto y las imágenes para mostrar quedan centradas en su columna.
- **ICQ:** arreglado el botón **+** (nuevo chat), que mostraba franjas verdes.

### De la versión 0.2.5

- Notificaciones del sistema con la foto del contacto, con el tema de Omarchy.
- No le roba el foco a lo que estés usando cuando llega un mensaje o un zumbido.
- Letra Tahoma incluida (la libre de Wine).
- Zumbido que sacude la ventana también en Hyprland.
- Al cerrar la ventana sigue en la bandeja, como MSN (se puede desactivar en Herramientas).

## Requisitos

- Linux de 64 bits (x86_64). Probado en **Omarchy (Arch + Hyprland)**.
- No necesita `sudo`: todo se instala en tu usuario.

## Instalación

1. Descomprime el zip y entra en la carpeta. Si lo bajaste en Descargas (en Omarchy suele ser `~/Downloads`):

   ```bash
   cd ~/Downloads
   unzip Retro-Messenger-linux.zip
   cd Retro-Messenger-linux
   ```

2. Ejecuta el instalador:

   ```bash
   ./instalar.sh
   ```

   Si te dice `Permission denied`, usa `bash instalar.sh`.

   En Omarchy te pregunta si quiere quitarle a la ventana el borde y las esquinas de
   Hyprland (la app ya dibuja su marco de Windows XP). Guarda un respaldo antes.

3. Abre el lanzador con **Super + Espacio**, busca **Retro Messenger** y ábrelo.

4. En el celular entra a **WhatsApp → Dispositivos vinculados → Vincular un dispositivo** y escanea el código QR.

## Dónde queda cada cosa

| Qué | Dónde |
|---|---|
| Programa | `~/.local/opt/retro-messenger/` |
| Acceso directo | `~/.local/share/applications/retro-messenger.desktop` |
| Tu sesión y ajustes | `~/.config/retro-messenger-whatsapp/` |

## Actualizar

Si te pasan una versión nueva, descomprímela y vuelve a ejecutar `./instalar.sh`. El instalador cierra la app si está abierta, reemplaza el programa y mantiene tu sesión de WhatsApp y tus ajustes. Si borraste la carpeta vieja no pasa nada: no hace falta desinstalar antes.

## Desinstalar

```bash
./desinstalar.sh
```

Esto deja tu sesión guardada. Si también quieres borrarla y cerrar la sesión:

```bash
rm -rf ~/.config/retro-messenger-whatsapp
```

## Problemas comunes

- **No aparece en el lanzador:** cierra sesión y vuelve a entrar, o ejecuta `update-desktop-database ~/.local/share/applications`.
- **La ventana sale en blanco:** ciérrala con `pkill -x retro-messenger` y ábrela de nuevo.
- **Un botón no hace nada:** con la app abierta presiona **Ctrl+Shift+D**. Se guarda `~/.config/retro-messenger-whatsapp/diag.json`, que tiene solo la estructura de la página, sin mensajes ni nombres. Pásaselo a quien te dio la app.

## Privacidad

La app carga el WhatsApp Web oficial y le pone una piel encima con CSS. No usa servidores propios. El nick, el estado y el número de ICQ son solo decorativos y se guardan en tu computador.

---

Basado en [retroskin-msn-icq-for-wsp](https://github.com/Lisandro46/retroskin-msn-icq-for-wsp) de Lisandro Arrigoni (licencia MIT, ver `LICENSE`).
