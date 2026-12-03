/** The window chrome around WhatsApp for each skin. Plain template strings. */
import {
  CHAT_FONTS,
  ICQ_STATUSES,
  MSN_STATUSES,
  SOUND_IDS,
  icqStatusLabel,
  msnStatusLabel,
  type ChatFont,
  type OptionsTab,
  type Settings,
  type SoundId,
  type SoundSource
} from '@shared/types'
import { BACKGROUND_PATTERNS } from '@shared/backgrounds'
import { icqFlower, msnBuddy, msnLogo } from '@shared/icons'
import { translator, type Lang } from '@shared/i18n'

const esc = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

/*
 * Tiling compositors on Linux (Hyprland, Omarchy) have no minimize, and they place and
 * size windows themselves: there only the close button means anything. GNOME, KDE and
 * other floating desktops keep all three (main decides, see tilingDesktop).
 */
const tiling = window.messenger?.tiling ?? navigator.userAgent.includes('Linux')

const winButtons = (maximized: boolean, lang: Lang): string => {
  const tr = translator(lang)
  return `
  <div class="tbtns">${
    tiling
      ? ''
      : `
    <button data-win="minimize" title="${tr('Minimizar', 'Minimize')}"><i class="g-min"></i></button>
    <button data-win="maximize" title="${maximized ? tr('Restaurar', 'Restore') : tr('Maximizar', 'Maximize')}"><i class="${maximized ? 'g-restore' : 'g-max'}"></i></button>`
  }
    <button data-win="close" class="close" title="${tr('Cerrar', 'Close')}"><i class="g-close"></i></button>
  </div>`
}

/* ------------------------------------------------------------------ MSN 7.5 */

export function msnChrome(s: Settings, maximized: boolean): string {
  const tr = translator(s.lang)
  return `
  <div class="window">
    <div class="titlebar">
      <span class="ticon">${msnBuddy(s.msnStatus, 16)}</span>
      <span class="ttext">MSN Messenger</span>
      ${winButtons(maximized, s.lang)}
    </div>
    <nav class="menubar">
      <button data-menu="file">${tr('Archivo', 'File')}</button>
      <button data-menu="contacts">${tr('Contactos', 'Contacts')}</button>
      <button data-menu="actions">${tr('Acciones', 'Actions')}</button>
      <button data-menu="tools">${tr('Herramientas', 'Tools')}</button>
      <button data-menu="help">${tr('Ayuda', 'Help')}</button>
    </nav>
    <main id="content"><div class="loading"><div class="spin">${msnLogo(72)}</div><p>${tr('Iniciando sesión...', 'Signing in...')}</p></div></main>
  </div>`
}

/* ----------------------------------------------------------------- ICQ 2000b */

export function icqChrome(s: Settings, maximized: boolean): string {
  const tr = translator(s.lang)
  return `
  <div class="window">
    <div class="titlebar">
      <span class="ticon">${icqFlower(s.icqStatus, 16)}</span>
      <span class="ttext">${esc(s.nick)}</span>
      ${winButtons(maximized, s.lang)}
    </div>
    <nav class="icq-menubar"><button class="btn98" data-menu="icq-main">${tr('Principal', 'Main')}</button><button class="btn98" data-menu="icq-services">${tr('Servicios', 'Services')}</button><button class="btn98" data-menu="skin">Skin ▾</button></nav>
    <main id="content"><div class="loading"><div class="blink">${icqFlower('logo',64)}</div><p>${tr('Conectando...', 'Connecting...')}</p></div></main>
  </div>`
}

/* ------------------------------------------------------- WhatsApp original */

export function offChrome(s: Settings, maximized: boolean): string {
  return `
  <div class="window">
    <div class="titlebar">
      <span class="ttext">WhatsApp</span>
      <button class="skinbtn" data-menu="skin">Skin ▾</button>
      ${winButtons(maximized, s.lang)}
    </div>
    <main id="content"><div class="loading"><p>${translator(s.lang)('Cargando WhatsApp…', 'Loading WhatsApp…')}</p></div></main>
  </div>`
}

/* ---------------------------------------------------------------- dialogs */

const SOUND_LABEL: Record<SoundId, [string, string]> = {
  message: ['Mensaje nuevo', 'Incoming message'],
  nudge: ['Zumbido', 'Nudge'],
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
  const tr = translator(s.lang)
  const t = (pair: [string, string]): string => tr(pair[0], pair[1])

  const status = icq
    ? ICQ_STATUSES.map((k) => option(k, icqStatusLabel(k, s.lang), s.icqStatus === k)).join('')
    : MSN_STATUSES.map((k) => option(k, msnStatusLabel(k, s.lang), s.msnStatus === k)).join('')
  const personal = `
    <label>${tr('Nombre para mostrar', 'Nickname')}<input name="nick" value="${esc(s.nick)}" maxlength="80" /></label>
    ${icq ? `<label>ICQ#<input name="uin" value="${esc(s.uin)}" maxlength="12" inputmode="numeric" /></label>`
      : `<label>${tr('Mensaje personal', 'Personal message')}<input name="personalMessage" value="${esc(s.personalMessage)}" maxlength="120" /></label>`}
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
    ${check('shake', tr('Sacudir la ventana con los zumbidos', 'Shake the window on nudges'), s.shake)}`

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
    <label>Skin<select name="skin">${option('msn', 'MSN Messenger 7.5', s.skin === 'msn')}${option('icq', 'ICQ 2000b', s.skin === 'icq')}${option('off', tr('WhatsApp original', 'Original WhatsApp'), s.skin === 'off')}</select></label>
    <p class="hint">${tr('El idioma de la app sigue al de WhatsApp: si cambias el idioma en los ajustes de WhatsApp, la app cambia con él.',
      'The app’s language follows WhatsApp’s: change the language in WhatsApp’s settings and the app changes with it.')}</p>
    ${check('msnDark', tr('MSN en modo oscuro', 'Dark MSN'), s.msnDark)}
    ${check('icqDark', tr('ICQ en modo oscuro', 'Dark ICQ'), s.icqDark)}
    ${check('alwaysOnTop', tr('Siempre visible', 'Always on top'), s.alwaysOnTop)}
    ${check('closeToTray', tr('Al cerrar, seguir en la bandeja', 'Keep running in the tray when closed'), s.closeToTray)}`

  const pages: Record<OptionsTab, string> = { personal, sounds, alerts, chats, general }
  return `
  <form class="dialog options" method="dialog">
    <div class="titlebar"><span class="ttext">${icq ? tr('Preferencias', 'Preferences') : tr('Opciones', 'Options')}</span>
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
  const tr = translator(s.lang)
  return `
  <div class="dialog about">
    <div class="titlebar"><span class="ttext">${icq ? tr('Acerca de ICQ', 'About ICQ') : tr('Acerca de Messenger', 'About Messenger')}</span>
      <div class="tbtns"><button type="button" data-close class="close"><i class="g-close"></i></button></div></div>
    <div class="dialog-body">
      <div class="about-logo">${icq ? icqFlower('logo', 64) : msnLogo(64)}</div>
      <h2>${tr('Retro Messenger para WhatsApp', 'Retro Messenger for WhatsApp')}</h2>
      <p>${icq ? tr('Estilo ICQ 2000b', 'ICQ 2000b style') : tr('Estilo MSN Messenger 7.5', 'MSN Messenger 7.5 style')} ${tr('sobre WhatsApp Web.', 'on top of WhatsApp Web.')}</p>
      <p class="hint">${tr(
        `Proyecto de fan, gratis y de código abierto. Todo es estético: WhatsApp funciona igual que siempre.
      No está afiliado a WhatsApp, Meta, Microsoft ni ICQ. Los íconos están dibujados a mano; los sonidos son los
      originales de MSN e ICQ, de sus dueños, incluidos solo por nostalgia. La letra es la Tahoma libre de Wine (LGPL).`,
        `A free, open-source fan project. It is all looks: WhatsApp works just as it always does.
      It is not affiliated with WhatsApp, Meta, Microsoft or ICQ. The icons are hand-drawn; the sounds are the
      original MSN and ICQ ones, owned by their makers and included only for nostalgia. The font is Wine's free Tahoma (LGPL).`
      )}</p>
      <div class="actions"><button type="button" data-close class="btn">${tr('Aceptar', 'OK')}</button></div>
    </div>
  </div>`
}
