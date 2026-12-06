#!/usr/bin/env bash
# Instala Retro Messenger (WhatsApp con skin de MSN / ICQ) para el usuario actual.
set -euo pipefail
cd "$(dirname "$0")"
DEST="$HOME/.local/opt/retro-messenger"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor/512x512/apps"

pkill -f "$DEST/retro-messenger" 2>/dev/null && sleep 1 || true
rm -rf "$DEST"
mkdir -p "$DEST" "$APPS" "$ICONS"
cp -a app/. "$DEST/"
chmod +x "$DEST/retro-messenger"
cp icon.png "$ICONS/retro-messenger.png"

# --ozone-platform=x11 (XWayland): en Wayland el proceso de la GPU de Chromium se cae 3
# veces en cada arranque (visto con Mesa 26.3 en AMD Polaris; a la Chromium del sistema le
# pasa igual) y Omarchy avisa «Process crashed». Con X11 la GPU funciona. Tiene que ir en
# el lanzador: Electron elige Wayland/X11 antes de ejecutar el código de la app.
cat > "$APPS/retro-messenger.desktop" <<DESK
[Desktop Entry]
Name=Retro Messenger (WhatsApp)
Comment=WhatsApp Web con skin de MSN Messenger / ICQ
Exec="$DEST/retro-messenger" --ozone-platform=x11 %U
Icon=retro-messenger
Terminal=false
Type=Application
Categories=Network;InstantMessaging;
StartupWMClass=retro-messenger-whatsapp
DESK

update-desktop-database "$APPS" 2>/dev/null || true
gtk-update-icon-cache -q "$HOME/.local/share/icons/hicolor" 2>/dev/null || true
# Omarchy / Hyprland: la app dibuja su propio marco de Windows XP. Sin el borde, las
# esquinas y la sombra de Hyprland no queda doble marco. Se pregunta antes de tocar nada.
HYPR="$HOME/.config/hypr/hyprland.lua"
if [ -f "$HYPR" ] && grep -q "o.window" "$HYPR" && ! grep -q "retro-messenger-whatsapp" "$HYPR"; then
  read -r -p "¿Quitar el borde de Hyprland a la ventana de Retro Messenger? [S/n] " answer || answer="n"
  if [[ ! "$answer" =~ ^[Nn] ]]; then
    cp "$HYPR" "$HYPR.bak.$(date +%s)"
    cat >> "$HYPR" <<'RULE'

-- Retro Messenger: dibuja su propio marco de Windows XP; sin borde, esquinas ni sombra.
o.window({ class = "^retro-messenger-whatsapp$" }, {
  border_size = 0,
  rounding = 0,
  no_shadow = true,
})
RULE
    hyprctl reload >/dev/null 2>&1 || true
    if [ -n "$(hyprctl configerrors 2>/dev/null | tr -d '[:space:]')" ]; then
      echo "⚠ Hyprland reportó errores: se restaura tu configuración anterior."
      cp "$(ls -t "$HYPR".bak.* | head -1)" "$HYPR"
      hyprctl reload >/dev/null 2>&1 || true
    else
      echo "✔ Regla de Hyprland agregada (respaldo en $HYPR.bak.*)."
    fi
  fi
fi

echo "✔ Retro Messenger instalado. Búscalo en el lanzador (Super + Espacio en Omarchy)."
