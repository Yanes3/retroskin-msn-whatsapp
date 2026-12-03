/**
 * Local chrome attached to the contact pane, outside React's managed DOM.
 * Resources are our own drawings; labels and layouts reference MSN 7.5 / ICQ 2000b.
 */
import { icqStatusLabel, msnStatusLabel, type Settings } from './types'
import { translator } from './i18n'
import { icqFlower, msnLogo, noteIcon, searchIcon, settingsIcon, smileyIcon } from './icons'

const esc = (value: string): string => value.replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)

export function sidebarProfile(s: Settings): string {
  const tr = translator(s.lang)
  if (s.skin === 'msn') return `
    <div class="wm-profile-picture"><img id="wm-profile-pic" alt="${tr('Tu imagen para mostrar', 'Your display picture')}" /></div>
    <div class="wm-profile-info">
      <div class="wm-profile-line">
        <span data-wm-edit="nick" contenteditable="plaintext-only" role="textbox" aria-multiline="false" spellcheck="false" aria-label="${tr('Nombre para mostrar', 'Display name')}">${esc(s.nick)}</span>
        <button data-wm-menu="status" title="${tr('Estado local', 'Local status')}">(${msnStatusLabel(s.msnStatus, s.lang)}) ▾</button>
      </div>
      <div class="wm-personal-message" data-wm-edit="personalMessage" contenteditable="plaintext-only" role="textbox" aria-multiline="false"
        spellcheck="false" aria-label="${tr('Mensaje personal', 'Personal message')}" data-placeholder="&lt;${tr('Escribe un mensaje personal', 'Type a personal message')}&gt;">${esc(s.personalMessage)}</div>
      <div class="wm-profile-links">${msnLogo(14)} <span>MSN Messenger</span>
        <button data-wm-menu="tools" title="${tr('Opciones de Messenger', 'Messenger options')}">${settingsIcon(14)}</button></div>
    </div>`
  return `
    <div class="wm-icq-brand">${icqFlower('logo', 16)}<b>ICQ<span>2000b</span></b>
      <button data-wm-menu="icq-main" title="${tr('Mis datos / Preferencias', 'My Details / Preferences')}">${settingsIcon(14)}</button></div>
    <div class="wm-icq-details">
      <span data-wm-edit="nick" contenteditable="plaintext-only" role="textbox" aria-multiline="false" spellcheck="false" aria-label="${tr('Apodo', 'Nickname')}">${esc(s.nick)}</span>
      <span class="wm-uin">ICQ# <span data-wm-edit="uin" contenteditable="plaintext-only" role="textbox" aria-multiline="false" spellcheck="false" aria-label="${tr('Número ICQ local', 'Local ICQ number')}">${esc(s.uin)}</span></span>
    </div>`
}

export function sidebarFooter(s: Settings): string {
  const tr = translator(s.lang)
  if (s.skin === 'msn') return `
    <div class="wm-add-contact"><button data-wm-action="search" title="${tr('Buscar un contacto', 'Search for a contact')}">${searchIcon(14)} ${tr('Buscar un contacto', 'Search for a contact')}</button></div>
    <div class="wm-ad" data-wm-action="options" role="button" title="${tr('Personaliza tu Messenger', 'Customize your Messenger')}"><span>${smileyIcon(22)}</span>
      <div><b>${tr('Personaliza tu Messenger', 'Customize your Messenger')}</b><small>${tr('Emoticonos · fondos · conversaciones', 'Emoticons · backgrounds · conversations')}</small></div></div>`
  return `
    <div class="wm-system-notice">${noteIcon(14)}<span>${tr('Aviso del sistema', 'System Notice')}</span><button data-wm-menu="icq-services" title="${tr('Servicios', 'Services')}">▾</button></div>
    <div class="wm-icq-bottom">
      <button data-wm-menu="icq-main" class="wm-icq-main" title="${tr('Menú principal', 'Main menu')}">ICQ</button>
      <button data-wm-menu="status" class="wm-icq-status" title="${tr('Estado local', 'Local status')}">${icqFlower(s.icqStatus, 16)}<span>${icqStatusLabel(s.icqStatus, s.lang).split(' (')[0]}</span> ▾</button>
    </div>`
}

export function sidebarTools(s: Settings): string {
  const tr = translator(s.lang)
  return `
    <button data-wm-action="search" title="${tr('Buscar usuarios', 'Find users')}">${searchIcon(16)}</button>
    <button data-wm-menu="icq-services" title="${tr('Servicios', 'Services')}">${noteIcon(16)}</button>
    <button data-wm-menu="icq-main" title="${tr('Preferencias', 'Preferences')}">${settingsIcon(16)}</button>`
}
