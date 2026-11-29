#!/usr/bin/env bash
# Quita Retro Messenger. Tu sesión de WhatsApp queda en ~/.config/retro-messenger-whatsapp
# (bórrala a mano si quieres cerrar sesión y liberar espacio).
set -euo pipefail
pkill -f "$HOME/.local/opt/retro-messenger/retro-messenger" 2>/dev/null || true
rm -rf "$HOME/.local/opt/retro-messenger"
rm -f "$HOME/.local/share/applications/retro-messenger.desktop"
rm -f "$HOME/.local/share/icons/hicolor/512x512/apps/retro-messenger.png"
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "✔ Retro Messenger desinstalado."
