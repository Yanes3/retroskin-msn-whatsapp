# Retro Messenger para WhatsApp

WhatsApp Web con la cara de **MSN Messenger 7.5** o **ICQ 2000b**. La versión 0.2.5 trae estas mejoras:

- Modo oscuro para la skin de MSN.
- Notificaciones del sistema con la foto del contacto. Aparecen en la esquina y siguen el tema de Omarchy.
- Ya no le roba el foco ni el cursor a lo que estés usando en Hyprland/Omarchy cuando llega un mensaje o un zumbido.
- Letra Tahoma incluida (la libre de Wine), así se ve como MSN aunque Linux no tenga la de Windows.
- Barra de la conversación como MSN 7.5 (Enviar archivos, Voz, Cámara web), botón Enviar al lado del cuadro, sin horas en cada mensaje (aparecen al pasar el mouse).
- Lista de contactos compacta, menús con estilo Windows XP y zumbido que sacude también en Hyprland.
- Al cerrar la ventana sigue en la bandeja, como MSN (se puede desactivar en Herramientas).

## Requisitos

- Linux de 64 bits (x86_64). Probado en **Omarchy (Arch + Hyprland)**.
- No necesita `sudo`: todo se instala en tu usuario.

## Instalación

1. Descomprime el zip y entra en la carpeta. Si lo bajaste en Descargas:

   ```bash
   cd ~/Descargas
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

Si te pasan una versión nueva, descomprímela y vuelve a ejecutar `./instalar.sh`. Tu sesión de WhatsApp se mantiene.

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
- **La ventana sale en blanco:** ciérrala con `pkill -f retro-messenger` y ábrela de nuevo.

## Privacidad

La app carga el WhatsApp Web oficial y le pone una piel encima con CSS. No usa servidores propios. El nick, el estado y el número de ICQ son solo decorativos y se guardan en tu computador.

---

Basado en [retroskin-msn-icq-for-wsp](https://github.com/Lisandro46/retroskin-msn-icq-for-wsp) de Lisandro Arrigoni (licencia MIT, ver `LICENSE`).
