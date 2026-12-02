/** The window chrome around WhatsApp for each skin. Plain template strings. */
import {
  CHAT_FONTS,
  ICQ_STATUS_LABEL,
  MSN_STATUS_LABEL,
  SOUND_IDS,
  type ChatFont,
  type OptionsTab,
  type Settings,
  type SoundId,
  type SoundSource
} from '@shared/types'
import { BACKGROUND_PATTERNS } from '@shared/backgrounds'
import { icqFlower, msnBuddy, msnLogo } from '@shared/icons'

const esc = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/*
 * Tiling compositors on Linux (Hyprland, Omarchy) have no minimize, and they place and
 * size windows themselves: there only the close button means anything. GNOME, KDE and
 * other floating desktops keep all three (main decides, see tilingDesktop).
 */
const tiling = window.messenger?.tiling ?? navigator.userAgent.includes('Linux')

const winButtons = (maximized: boolean): string => `
  <div class="tbtns">${
    tiling
      ? ''
      : `
    <button data-win="minimize" title="Minimizar"><i class="g-min"></i></button>
    <button data-win="maximize" title="${maximized ? 'Restaurar' : 'Maximizar'}"><i class="${maximized ? 'g-restore' : 'g-max'}"></i></button>`
  }
    <button data-win="close" class="close" title="Cerrar"><i class="g-close"></i></button>
  </div>`

/* ------------------------------------------------------------------ MSN 7.5 */

export function msnChrome(s: Settings, maximized: boolean): string {
  return `
  <div class="window">
    <div class="titlebar">
      <span class="ticon">${msnBuddy(s.msnStatus, 16)}</span>
      <span class="ttext">MSN Messenger</span>
      ${winButtons(maximized)}
    </div>
    <nav class="menubar">
      <button data-menu="file">Archivo</button>
      <button data-menu="contacts">Contactos</button>
      <button data-menu="actions">Acciones</button>
      <button data-menu="tools">Herramientas</button>
      <button data-menu="help">Ayuda</button>
    </nav>
    <main id="content"><div class="loading"><div class="spin">${msnLogo(72)}</div><p>Iniciando sesión...</p></div></main>
  </div>`
}

/* ----------------------------------------------------------------- ICQ 2000b */

export function icqChrome(s: Settings, maximized: boolean): string {
  return `
  <div class="window">
    <div class="titlebar">
      <span class="ticon">${icqFlower(s.icqStatus, 16)}</span>
      <span class="ttext">${esc(s.nick)}</span>
      ${winButtons(maximized)}
    </div>
    <nav class="icq-menubar"><button class="btn98" data-menu="icq-main">Main</button><button class="btn98" data-menu="icq-services">Services</button><button class="btn98" data-menu="skin">Skin ▾</button></nav>
    <main id="content"><div class="loading"><div class="blink">${icqFlower('logo',64)}</div><p>Connecting...</p></div></main>
  </div>`
}

/* ------------------------------------------------------- WhatsApp original */

export function offChrome(_s: Settings, maximized: boolean): string {
  return `
  <div class="window">
    <div class="titlebar">
      <span class="ttext">WhatsApp</span>
      <button class="skinbtn" data-menu="skin">Skin ▾</button>
      ${winButtons(maximized)}
    </div>
    <main id="content"><div class="loading"><p>Cargando WhatsApp…</p></div></main>
  </div>`
}

/* ---------------------------------------------------------------- dialogs */

const SOUND_LABEL: Record<SoundId, [string, string]> = {
  message: ['Mensaje nuevo', 'Incoming message'],
  nudge: ['Zumbido', 'Zumbido'],
  online: ['Contacto en línea', 'Contact online']
}
const SOURCE_LABEL: Record<SoundSource, [string, string]> = {
  skin: ['Según la skin', 'Same as the skin'],
  msn: ['MSN Messenger', 'MSN Messenger'],
  icq: ['ICQ', 'ICQ'],
  custom: ['Archivo propio', 'My own file'],
  none: ['Sin sonido', 'No sound']
}
export const OPTIONS_TABS: OptionsTab[] = ['personal', 'sounds', 'alerts', 'chats', 'general']
const TAB_LABEL: Record<OptionsTab, [string, string]> = {
  personal: ['Personal', 'My Details'],
  sounds: ['Sonidos', 'Sounds'],
  alerts: ['Alertas', 'Alerts'],
  chats: ['Conversaciones', 'Messages'],
  general: ['General', 'General']
}

const check = (name: string, label: string, on: boolean): string =>
  `<label class="check"><input type="checkbox" name="${name}"${on ? ' checked' : ''} /> ${label}</label>`
const option = (value: string, label: string, selected: boolean): string =>
  `<option value="${value}"${selected ? ' selected' : ''}>${esc(label)}</option>`

/** Opciones, as in Messenger 7.5: categories on the left, one page each. Everything is local. */
export function optionsDialog(s: Settings, tab: OptionsTab = 'personal'): string {
  const icq = s.skin === 'icq'
  const t = (pair: [string, string]): string => (icq ? pair[1] : pair[0])
  const tr = (es: string, en: string): string => (icq ? en : es)

  const status = icq
    ? Object.entries(ICQ_STATUS_LABEL).map(([k, v]) => option(k, v, s.icqStatus === k)).join('')
    : Object.entries(MSN_STATUS_LABEL).map(([k, v]) => option(k, v, s.msnStatus === k)).join('')
  const personal = `
    <label>${tr('Nombre para mostrar', 'Nickname')}<input name="nick" value="${esc(s.nick)}" maxlength="80" /></label>
    ${icq ? `<label>ICQ#<input name="uin" value="${esc(s.uin)}" maxlength="12" inputmode="numeric" /></label>`
      : `<label>Mensaje personal<input name="personalMessage" value="${esc(s.personalMessage)}" maxlength="120" /></label>`}
    <label>${tr('Estado', 'Status')}<select name="status">${status}</select></label>
    <p class="hint">${tr('Solo se muestra en esta ventana: nada de esto cambia tu WhatsApp.', 'Only shown here. Nothing is sent to WhatsApp.')}</p>`

  const soundRows = SOUND_IDS.map((id) => {
    const current = s.soundChoice?.[id] ?? 'skin'
    const sources = (Object.keys(SOURCE_LABEL) as SoundSource[]).map((k) => option(k, t(SOURCE_LABEL[k]), current === k)).join('')
    return `<div class="sound-row"><span>${t(SOUND_LABEL[id])}</span>
      <select name="sound-${id}">${sources}</select>
      <button type="button" class="btn small" data-pick-sound="${id}" title="${tr('Elegir un archivo de sonido', 'Choose a sound file')}">${tr('Archivo…', 'File…')}</button>
      <button type="button" class="btn small" data-test-sound="${id}" title="${tr('Probar', 'Play')}">▶</button></div>`
  }).join('')
  const sounds = `
    ${check('sounds', tr('Reproducir sonidos', 'Play sounds'), s.sounds)}
    <label class="row">${tr('Volumen', 'Volume')}<input type="range" name="soundVolume" min="0" max="100" step="5" value="${s.soundVolume ?? 80}" /></label>
    <div class="sound-list">${soundRows}</div>
    <p class="hint">${tr('«Archivo propio» usa el que elijas con Archivo… (wav, mp3 u ogg). Los sonidos los pone esta app, no WhatsApp.',
      '“My own file” plays the one you choose with File… (wav, mp3 or ogg). These sounds are the app’s, not WhatsApp’s.')}</p>
    <button type="button" class="link" data-open-sounds>${tr('Abrir la carpeta de sonidos', 'Open the sounds folder')}</button>`

  const alerts = `
    ${check('toasts', tr('Mostrar avisos emergentes al recibir mensajes', 'Show pop-up alerts for new messages'), s.toasts)}
    ${check('shake', tr('Sacudir la ventana con los zumbidos', 'Shake the window on Zumbido'), s.shake)}`

  const fonts = (Object.keys(CHAT_FONTS) as ChatFont[]).map((k) => option(k, t([CHAT_FONTS[k].label, CHAT_FONTS[k].labelEn]), s.chatFont === k)).join('')
  const swatch = (value: string, label: string, style: string): string =>
    `<label class="swatch" title="${esc(label)}"><input type="radio" name="chatBackground" value="${value}"${s.chatBackground === value ? ' checked' : ''} />
      <span class="tile" style="${style}"></span><small>${esc(label)}</small></label>`
  const swatches = [
    swatch('none', tr('Ninguno', 'None'), ''),
    ...Object.entries(BACKGROUND_PATTERNS).map(([k, p]) => swatch(k, t([p.label, p.labelEn]), `background-image:${p.image};background-size:${p.tileSize ?? p.size}`)),
    swatch('custom', tr('Imagen propia', 'My picture'), '')
  ].join('')
  const chats = `
    <label>${tr('Fuente de tus mensajes', 'Font for your messages')}<select name="chatFont">${fonts}</select></label>
    ${check('winks', tr('Mostrar los emojis sueltos como guiños animados', 'Play single emojis as animated winks'), s.winks)}
    <fieldset class="backgrounds"><legend>${tr('Fondo de la conversación', 'Conversation background')}</legend>
      <div class="swatches">${swatches}</div>
      <button type="button" class="btn small" data-pick-bg>${tr('Elegir imagen…', 'Choose picture…')}</button>
    </fieldset>`

  const general = `
    <label>Skin<select name="skin">${option('msn', 'MSN Messenger 7.5', s.skin === 'msn')}${option('icq', 'ICQ 2000b', s.skin === 'icq')}${option('off', 'WhatsApp original', s.skin === 'off')}</select></label>
    ${check('msnDark', tr('MSN en modo oscuro', 'Dark MSN'), s.msnDark)}
    ${check('icqDark', tr('ICQ en modo oscuro', 'Dark ICQ'), s.icqDark)}
    ${check('alwaysOnTop', tr('Siempre visible', 'Always on top'), s.alwaysOnTop)}
    ${check('closeToTray', tr('Al cerrar, seguir en la bandeja', 'Keep running in the tray when closed'), s.closeToTray)}`

  const pages: Record<OptionsTab, string> = { personal, sounds, alerts, chats, general }
  return `
  <form class="dialog options" method="dialog">
    <div class="titlebar"><span class="ttext">${icq ? 'Preferences' : 'Opciones'}</span>
      <div class="tbtns"><button type="button" data-close class="close"><i class="g-close"></i></button></div></div>
    <div class="options-body">
      <nav class="options-tabs" role="tablist">${OPTIONS_TABS.map((id) =>
        `<button type="button" role="tab" data-tab="${id}" aria-selected="${id === tab}">${t(TAB_LABEL[id])}</button>`).join('')}</nav>
      <div class="options-pages">${OPTIONS_TABS.map((id) =>
        `<section class="dialog-body" data-page="${id}"${id === tab ? '' : ' hidden'}><h3>${t(TAB_LABEL[id])}</h3>${pages[id]}</section>`).join('')}</div>
    </div>
    <div class="actions"><button type="submit" class="btn">${tr('Aceptar', 'OK')}</button>
      <button type="button" data-close class="btn">${tr('Cancelar', 'Cancel')}</button></div>
  </form>`
}

export function aboutDialog(s: Settings): string {
  const icq = s.skin === 'icq'
  return `
  <div class="dialog about">
    <div class="titlebar"><span class="ttext">${icq ? 'About ICQ' : 'Acerca de Messenger'}</span>
      <div class="tbtns"><button type="button" data-close class="close"><i class="g-close"></i></button></div></div>
    <div class="dialog-body">
      <div class="about-logo">${icq ? icqFlower('logo', 64) : msnLogo(64)}</div>
      <h2>Retro Messenger para WhatsApp</h2>
      <p>${icq ? 'ICQ 2000b-style' : 'Estilo MSN Messenger 7.5'} sobre WhatsApp Web.</p>
      <p class="hint">Proyecto de fan, gratis y de código abierto. Todo es estético: WhatsApp funciona igual que siempre.
      No está afiliado a WhatsApp, Meta, Microsoft ni ICQ. Los íconos están dibujados a mano; los sonidos son los
      originales de MSN e ICQ, de sus dueños, incluidos solo por nostalgia. La letra es la Tahoma libre de Wine (LGPL).</p>
      <div class="actions"><button type="button" data-close class="btn">${icq ? 'OK' : 'Aceptar'}</button></div>
    </div>
  </div>`
}
