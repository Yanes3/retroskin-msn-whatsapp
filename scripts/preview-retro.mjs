/**
 * Local visual harness: the real skin CSS, chrome templates and WhatsApp preload over a
 * fictional WhatsApp-like DOM. It never connects to WhatsApp. Listens on 127.0.0.1 only.
 *
 *   npm run preview:retro   →   http://127.0.0.1:4173
 */
import http from 'node:http'
import fs from 'node:fs/promises'
import path from 'node:path'
import ts from 'typescript'

const root = path.resolve(import.meta.dirname, '..')
const PORT = 4173

const settings = {
  skin: 'msn',
  nick: 'Licha',
  personalMessage: 'Tecnología desde la trinchera',
  msnStatus: 'online',
  icqStatus: 'online',
  uin: '123456789',
  sounds: false,
  shake: false,
  toasts: false,
  alwaysOnTop: false,
  winks: true,
  chatFont: 'default',
  msnDark: false,
  icqDark: false,
  closeToTray: true,
  soundVolume: 80,
  soundChoice: { message: 'skin', nudge: 'skin', online: 'skin' },
  chatBackground: 'none',
  chatBackgroundStamp: 0,
  lang: 'en'
}

/* ------------------------------------------------- stand-in for 'electron' */

// The preload imports ipcRenderer; inside the iframe it talks to the outer page instead.
const mockElectron = `
const handlers = new Map()
let settings = ${JSON.stringify(settings)}
const emit = () => handlers.get('wa:settings')?.({}, settings)

// The preview page is a single world: run the function right here.
export const contextBridge = {
  executeInMainWorld: ({ func, args = [] }) => func(...args),
  exposeInMainWorld: (key, value) => { window[key] = value }
}

export const ipcRenderer = {
  on: (name, fn) => handlers.set(name, fn),
  invoke: async () => null,
  send: (name, value) => {
    parent.postMessage({ kind: 'event', name, value }, location.origin)
    if (name === 'wa:hello') queueMicrotask(emit)
    // As the main process does: WhatsApp's language becomes the app's.
    if (name === 'wa:lang') {
      settings = { ...settings, lang: /^es\\b/i.test(value) ? 'es' : 'en' }
      queueMicrotask(emit)
    }
    if (name === 'wa:profile-edit') {
      settings = { ...settings, ...value }
      queueMicrotask(emit)
    }
  }
}

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin) return
  if (e.data.skin) {
    settings = { ...settings, skin: e.data.skin }
    emit()
  }
  if (e.data.action === 'menu') handlers.get('wa:show-menu')?.({}, e.data.menu)
  if (e.data.action === 'dark') {
    settings = { ...settings, msnDark: e.data.dark, icqDark: e.data.dark }
    emit()
  }
  if (e.data.action === 'chat') {
    const main = document.getElementById('main')
    main.hidden = !main.hidden
  }
  if (e.data.action === 'bg') {
    settings = { ...settings, chatBackground: e.data.bg }
    emit()
  }
  if (e.data.action === 'font') {
    settings = { ...settings, chatFont: settings.chatFont === 'default' ? 'comic' : 'default' }
    emit()
  }
  if (e.data.action === 'wink') {
    // A fresh single-emoji message, as WhatsApp would add it: the preload should play it big.
    const now = new Date()
    const time = now.getHours() + ':' + String(now.getMinutes()).padStart(2, '0')
    const list = document.querySelector('[data-testid="conversation-background"]')
    list.insertAdjacentHTML('beforeend', '<div role="row"><div data-id="wink-' + Date.now() + '"><span data-testid="tail-' + e.data.dir + '"></span><div><div data-testid="msg-container"><div data-pre-plain-text="[' + time + ', 11/10/2026] Ana García: "><span data-testid="selectable-text"><img class="emoji" alt="' + e.data.emoji + '" width="20" height="20"></span><span data-testid="msg-meta">' + time + '</span></div></div></div></div></div>')
    list.scrollTop = list.scrollHeight
  }
  if (e.data.action === 'reply') {
    // WhatsApp's "replying to" panel hangs from the top of the composer.
    const footer = document.querySelector('#main footer')
    const open = footer.querySelector('.demo-reply')
    if (open) open.remove()
    else footer.insertAdjacentHTML('afterbegin', '<div class="demo-reply" style="position:absolute;left:8px;right:8px;bottom:100%;height:64px;background:#1f2c34;border-radius:12px 12px 0 0;color:#e9edef;padding:8px 12px;box-sizing:border-box"><div style="border-left:4px solid #e6815e;padding-left:8px;height:100%"><b style="color:#e6815e">Ana García</b><div>Y la flor de ICQ con ocho pétalos.</div></div></div>')
  }
  if (e.data.action === 'composer') {
    document.querySelector('#main footer').style.height = e.data.large ? '140px' : '68px'
  }
})
`

/* ------------------------------------------------------------ outer page */

const outerScript = `
import { msnChrome, icqChrome, offChrome, optionsDialog } from '/src/renderer/skins.ts'

const settings = ${JSON.stringify(settings)}
const chrome = { msn: msnChrome, icq: icqChrome, off: offChrome }
const stage = document.getElementById('stage')
// ?w=652&h=670 sizes the stage, to try the skin at a given window size.
const query = new URLSearchParams(location.search)
if (query.get('w')) Object.assign(stage.style, { width: query.get('w') + 'px', maxWidth: 'none' })
if (query.get('h')) stage.style.height = query.get('h') + 'px'
// ?lang=es plays a WhatsApp in Spanish (its <html lang>); English otherwise.
settings.lang = query.get('lang') === 'es' ? 'es' : 'en'
let frame

function render() {
  document.body.dataset.skin = settings.skin
  if ((settings.skin === 'msn' && settings.msnDark) || (settings.skin === 'icq' && settings.icqDark)) document.body.dataset.dark = '1'
  else delete document.body.dataset.dark
  document.getElementById('root').innerHTML = chrome[settings.skin](settings, false)
  if (!frame) {
    frame = document.createElement('iframe')
    frame.src = '/wa?lang=' + settings.lang
    frame.title = 'WhatsApp simulado'
  }
  if (!frame.isConnected) stage.append(frame)
  layout()
}

/** Same job as the main process: put WhatsApp exactly over #content. */
function layout() {
  const s = stage.getBoundingClientRect()
  const r = document.getElementById('content').getBoundingClientRect()
  Object.assign(frame.style, {
    inset: 'auto',
    left: r.left - s.left + 'px',
    top: r.top - s.top + 'px',
    width: r.width + 'px',
    height: r.height + 'px'
  })
}

render()
new ResizeObserver(layout).observe(stage)

const post = (data) => frame.contentWindow.postMessage(data, location.origin)
document.querySelectorAll('#controls [data-skin]').forEach((button) => {
  button.onclick = () => {
    settings.skin = button.dataset.skin
    render()
    post({ skin: settings.skin })
  }
})
let compact = false
let large = false
document.getElementById('compact').onclick = () => {
  compact = !compact
  stage.style.width = compact ? '720px' : (query.get('w') ?? '1040') + 'px'
}
document.getElementById('dark').onclick = () => {
  settings.msnDark = !settings.msnDark
  settings.icqDark = settings.msnDark
  render()
  post({ action: 'dark', dark: settings.msnDark })
}
// Menu bar: a sample menu drawn in the frame, as the main process would send it.
document.getElementById('root').addEventListener('click', (event) => {
  const button = event.target.closest('[data-menu]')
  if (!button) return
  const r = button.getBoundingClientRect(), c = document.getElementById('content').getBoundingClientRect()
  const items = [
    { id: 1, label: 'Cambiar de skin', kind: 'normal', checked: false, enabled: true, submenu: [
      { id: 2, label: 'MSN Messenger 7.5', kind: 'radio', checked: !settings.msnDark, enabled: true },
      { id: 3, label: 'MSN Messenger 7.5 (oscuro)', kind: 'radio', checked: settings.msnDark, enabled: true } ] },
    { id: 4, label: 'Enviar un zumbido', kind: 'normal', checked: false, enabled: true, accelerator: 'Ctrl+G' },
    { id: 5, label: '', kind: 'separator', checked: false, enabled: true },
    { id: 6, label: 'Sonidos', kind: 'checkbox', checked: true, enabled: true },
    { id: 7, label: 'Invitar', kind: 'normal', checked: false, enabled: false },
    { id: 8, label: 'Salir', kind: 'normal', checked: false, enabled: true }
  ]
  post({ action: 'menu', menu: { items, x: (r.left - c.left) / 0.9, y: 0 } })
})
document.getElementById('chat').onclick = () => post({ action: 'chat' })
document.getElementById('font').onclick = () => post({ action: 'font' })
document.getElementById('wink-in').onclick = () => post({ action: 'wink', dir: 'in', emoji: '💋' })
document.getElementById('wink-out').onclick = () => post({ action: 'wink', dir: 'out', emoji: '❤️' })
const backgrounds = ['none', 'cielo', 'puntos', 'rayas', 'cuadros', 'burbujas']
let bg = 0
document.getElementById('reply').onclick = () => post({ action: 'reply' })
document.getElementById('bg').onclick = () => {
  bg = (bg + 1) % backgrounds.length
  document.getElementById('bg').textContent = 'Fondo: ' + backgrounds[bg]
  post({ action: 'bg', bg: backgrounds[bg] })
}
// Opciones, drawn by the same template as the app (tabs only; saving is the app's job).
const modal = document.getElementById('modal')
document.getElementById('options').onclick = () => {
  modal.innerHTML = optionsDialog({ ...settings, soundVolume: 80, soundChoice: { message: 'skin', nudge: 'msn', online: 'none' }, chatBackground: backgrounds[bg] }, 'personal')
  modal.hidden = false
  frame.style.visibility = 'hidden'
  modal.onclick = (event) => {
    const tab = event.target.closest('[data-tab]')
    if (tab) {
      modal.querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b === tab)))
      modal.querySelectorAll('[data-page]').forEach((p) => (p.hidden = p.dataset.page !== tab.dataset.tab))
    }
    if (event.target.closest('[data-close]')) {
      modal.hidden = true
      frame.style.visibility = ''
    }
  }
}
document.getElementById('composer').onclick = () => {
  large = !large
  post({ action: 'composer', large })
}

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data.kind !== 'event') return
  const log = document.getElementById('events')
  log.textContent += '\\n' + e.data.name + ' ' + JSON.stringify(e.data.value ?? null)
  log.scrollTop = log.scrollHeight
})
`

const outer = `<!doctype html>
<html>
<meta charset="utf-8">
<title>Revisión retro — datos ficticios</title>
<link rel="stylesheet" href="/fonts.css">
<link rel="stylesheet" href="/src/renderer/styles/shell.css">
<link rel="stylesheet" href="/src/renderer/styles/msn.css">
<link rel="stylesheet" href="/src/renderer/styles/icq.css">
<link rel="stylesheet" href="/src/renderer/styles/msn-dark.css">
<link rel="stylesheet" href="/src/renderer/styles/icq-dark.css">
<style>
  body { background: #596575; overflow: auto; padding: 16px; height: auto; }
  #controls { color: white; margin-bottom: 12px; display: flex; align-items: center; gap: 8px; }
  #controls button { color: #111; background: #eee; }
  #stage { position: relative; width: 1040px; height: 690px; max-width: 100%; box-shadow: 0 6px 30px #0006; }
  iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
  #events { color: #fff; white-space: pre-wrap; max-height: 100px; overflow: auto; font: 11px monospace; }
</style>
<div id="controls">
  <b>Vista de prueba · datos ficticios</b>
  <button data-skin="msn">MSN</button>
  <button data-skin="icq">ICQ</button>
  <button data-skin="off">Original</button>
  <button id="dark">Oscuro</button>
  <button id="compact">Ancho compacto</button>
  <button id="chat">Abrir/cerrar chat</button>
  <button id="composer">Editor multilínea</button>
  <button id="font">Fuente Comic/Predeterminada</button>
  <button id="reply">Responder</button>
  <button id="wink-in">Recibir 💋</button>
  <button id="wink-out">Enviar ❤️</button>
  <button id="bg">Fondo: none</button>
  <button id="options">Opciones</button>
</div>
<div id="stage"><div id="root" data-wa="ready"></div><div id="modal" hidden></div></div>
<pre id="events">Eventos de prueba</pre>
<script type="module">${outerScript}</script>
</html>`

/* ------------------------------------------------------- fake WhatsApp */

const contacts = [
  ['Ana García', 'Nos vemos mañana'],
  ['Martín Pérez', 'Probamos la nueva skin'],
  ['Grupo del colegio', 'Ana: reunión a las 18'],
  ['Soporte 24/7', 'Sin incidentes pendientes'],
  ['Sofía', 'Foto'],
  ['Diego', 'Gracias']
]

const many = [...contacts, ...Array.from({ length: 34 }, (_, i) => ['Contacto ' + (i + 7), 'Mensaje de prueba ' + (i + 7)])]
const rows = many
  .map(([name, preview], i) => {
    const avatar = i === 2 ? '<svg><title>group</title></svg>' : '<img alt="" src="/avatar.svg">'
    const unread = i === 1 ? '<span data-testid="icon-unread-count" aria-label="2">2</span>' : ''
    return `
      <div role="row" style="position:absolute;left:0;right:0;height:72px;transform:translateY(${i * 72}px)" data-i="${i}"><div data-testid="cell-frame-container">
        <div><div class="avatar">${avatar}</div></div>
        <div>
          <div data-testid="cell-frame-title"><span title="${name}">${name}</span></div>
          <div data-testid="cell-frame-secondary"><span data-testid="last-msg-status">${preview}</span></div>
        </div>
        ${unread}
      </div></div>`
  })
  .join('')

const messages = [
  ['in', 'Ana García', '¿Te acordás de las conversaciones de Messenger?'],
  ['out', 'Licha', 'Sí. Hasta el espacio para la foto era parte de su identidad.'],
  ['in', 'Ana García', 'Y la flor de ICQ con ocho pétalos.'],
  ['in', 'Ana García', 'Probemos también un mensaje más largo para revisar el ajuste de líneas y el espacio del editor.']
]
  .map(
    ([dir, name, text], i) => `
      <div role="row"><div data-id="demo-${i}">
        <span data-testid="tail-${dir}"></span>
        <div><div data-testid="msg-container">
          <div data-pre-plain-text="[18:05, 11/10/2026] ${name}: ">
            <span data-testid="selectable-text">${text}</span>
            <span data-testid="msg-meta">18:05 ✓✓</span>
          </div>
        </div></div>
      </div></div>`
  )
  .join('')

const waStyle = `
  * { box-sizing: border-box; }
  html, body, #app { margin: 0; height: 100%; font: 13px Arial, sans-serif; }
  /* Like WhatsApp: the page never scrolls; a window under 748px wide cuts the panes off. */
  html, body { overflow: hidden; }
  #app { background: #efeae2; }
  #app > div { display: flex; height: 100%; }
  #app > div > div { position: relative; flex: 1 1 auto; min-width: 0; height: 100%; }
  [data-testid="wa-web-main-screen"] { display: flex; height: 100%; }
  /* The pane container: rail, drawers, list column and conversation, side by side. */
  .wa-panes { display: flex; position: relative; flex: 1 1 auto; min-width: 748px; height: 100%; overflow: hidden; }
  /* Left icon rail (also a chatlist-header in WhatsApp). */
  .wa-rail { flex: 0 0 64px; width: 64px; height: 100%; position: relative; z-index: 200; display: flex; flex-direction: column; justify-content: space-between; align-items: center; padding: 10px 0; background: #f0f2f5; border-right: 1px solid #d1d7db; }
  .wa-rail > div { display: flex; flex-direction: column; align-items: center; gap: 8px; }
  .wa-rail button { color: #54656f; width: 40px; height: 40px; border-radius: 50%; border: 0; padding: 0; background: transparent; display: grid; place-items: center; }
  .wa-rail button[aria-pressed="true"] { background: #d9dbdf; }
  .wa-rail img { width: 32px; height: 32px; border-radius: 50%; }
  /* WhatsApp's drawers: empty, transparent to the pointer, over everything. */
  [data-testid="drawer-fullscreen"] { position: absolute; left: 64px; top: 0; right: 0; bottom: 0; pointer-events: none; overflow: hidden; }
  .wa-drawers { position: absolute; inset: 0; display: flex; pointer-events: none; overflow: hidden; }
  [data-testid="drawer-left"] { flex: 0 0 45%; position: relative; z-index: 300; pointer-events: none; border-right: 1px solid #d1d7db; }
  [data-testid="drawer-middle"] { flex: 1 1 auto; }
  /* The list column: heading, then #side. Real WhatsApp sizes it as a percentage. */
  .wa-listcol { flex: 0 0 30%; position: relative; z-index: 200; display: flex; flex-direction: column; min-width: 0; height: 100%; background: #fff; border-right: 1px solid #d1d7db; }
  .wa-listcol > header { height: 64px; flex: none; padding: 0 12px 0 16px; display: flex; align-items: center; justify-content: space-between; }
  .wa-listcol > header > div { display: flex; gap: 4px; }
  .wa-listcol > header button { color: #54656f; width: 40px; height: 40px; border: 0; border-radius: 50%; padding: 0; background: transparent; display: grid; place-items: center; }
  h2 { font-size: 22px; margin: 0; }
  button { font: inherit; padding: 4px 6px; border: 1px solid #bcc3ca; background: #eee; }
  #side { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; background: #fff; }
  [data-testid="chat-list-search-container"] { flex: none; padding: 8px; }
  [data-testid="chat-list-search-container"] > div { padding: 4px; background: #eee; }
  input { width: 100%; border: 0; background: transparent; font: 12px Arial; }
  [data-testid="chat_list_filters_row"] { flex: none; height: 42px; overflow: hidden; display: flex; align-items: center; gap: 8px; padding: 0 12px; white-space: nowrap; }
  [data-testid="chat_list_filters_row"] button { border: 0; border-radius: 16px; padding: 6px 12px; background: #f0f2f5; color: #54656f; }
  [data-testid="chat_list_filters_row"] button[aria-pressed="true"] { background: #d9fdd3; color: #008069; }
  #pane-side { flex: 1; min-height: 0; overflow: hidden auto; }
  .wa-archived { color: #54656f; width: 100%; height: 40px; display: flex; align-items: center; gap: 22px; padding: 0 24px; border: 0; background: transparent; text-align: left; }
  [data-testid="cell-frame-container"] { height: 72px; display: flex; align-items: center; padding: 6px 10px; gap: 8px; border-bottom: 1px solid #ddd; }
  .avatar { width: 36px; height: 36px; }
  .avatar img { width: 100%; height: 100%; }
  [data-testid="cell-frame-secondary"] { color: #777; margin-top: 4px; font-size: 11px; }
  [data-testid="icon-unread-count"] { border-radius: 8px; padding: 2px 5px; margin-left: auto; }
  .wa-maincol { flex: 1 1 auto; position: relative; overflow: hidden; min-width: 0; height: 100%; }
  #main { height: 100%; display: flex; flex-direction: column; }
  #main[hidden] { display: none; }
  #main header { height: 52px; flex: none; display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; background: #eee; }
  #main header > div { display: flex; gap: 10px; align-items: center; }
  [data-testid="conversation-info-header"] { display: flex; flex-direction: column; gap: 4px; }
  [data-testid="conversation-info-header"] > span { font-size: 10px; color: #888; }
  [data-testid="conversation-background"] { flex: 1; min-height: 0; overflow: auto; padding: 12px; }
  [data-testid="msg-container"] { background: #d9fdd3; border-radius: 8px; padding: 8px; margin-bottom: 10px; }
  [data-testid="selectable-text"] { display: block; line-height: 1.5; }
  [data-testid="msg-meta"] { font-size: 10px; float: right; }
  #main footer { height: 68px; flex: none; position: relative; display: flex; align-items: center; gap: 6px; padding: 8px; background: #eee; }
  [data-testid="conversation-compose-box-input"] { background: white; border: 1px solid #aaa; flex: 1; min-height: 42px; padding: 8px; max-height: 120px; overflow: auto; outline: none; }
`

const wa = `<!doctype html>
<html>
<meta charset="utf-8">
<script>document.documentElement.lang = new URLSearchParams(location.search).get('lang') || 'en'</script>
<title>WhatsApp simulado</title>
<style>${waStyle}</style>
<link rel="stylesheet" href="/fonts.css">
<link rel="stylesheet" href="/src/wa/css/base.css">
<link rel="stylesheet" href="/src/wa/css/chrome.css">
<link rel="stylesheet" href="/src/wa/css/msn.css">
<link rel="stylesheet" href="/src/wa/css/icq.css">
<link rel="stylesheet" href="/src/wa/css/msn-dark.css">
<link rel="stylesheet" href="/src/wa/css/msn-photos.css">
<link rel="stylesheet" href="/src/wa/css/msn-75.css">
<link rel="stylesheet" href="/src/wa/css/icq-dark.css">
<link rel="stylesheet" href="/src/wa/css/winks.css">
<link rel="stylesheet" href="/src/wa/css/backgrounds.css">
<script type="module">
  import { iconCssVars } from '/src/shared/icons.ts'
  document.head.insertAdjacentHTML('beforeend', '<style>' + iconCssVars() + '</style>')
</script>
<script type="module" src="/src/preload/whatsapp.ts"></script>
<div id="app"><div><div>
  <div data-testid="wa-web-main-screen">
    <div class="wa-panes">
      <header data-testid="chatlist-header" class="wa-rail">
        <div data-testid="navbar-primary-section">
          <button data-navbar-item-index="0" aria-label="Chats" aria-pressed="true"><span data-icon="chats-refreshed"><svg width="20" height="20" viewBox="0 0 20 20"><title>chats-refreshed</title><rect x="3" y="4" width="14" height="11" rx="3" fill="currentColor"/></svg></span></button>
          <button data-navbar-item-index="1" aria-label="Llamadas" aria-pressed="false"><span data-icon="voice-call-refreshed"><svg width="20" height="20" viewBox="0 0 20 20"><title>voice-call-refreshed</title><circle cx="10" cy="10" r="6" fill="currentColor"/></svg></span></button>
          <button data-navbar-item-index="2" aria-label="Estados" aria-pressed="false"><span data-icon="status-refreshed"><svg width="20" height="20" viewBox="0 0 20 20"><title>status-refreshed</title><circle cx="10" cy="10" r="7" fill="none" stroke="currentColor" stroke-width="2"/></svg></span></button>
          <button data-navbar-item-index="3" aria-label="Canales" aria-pressed="false"><span data-icon="newsletter-outline"><svg width="20" height="20" viewBox="0 0 20 20"><title>newsletter-outline</title><rect x="4" y="4" width="12" height="12" fill="currentColor"/></svg></span></button>
          <button data-navbar-item-index="4" aria-label="Comunidades" aria-pressed="false"><span data-icon="community-refreshed-32"><svg width="20" height="20" viewBox="0 0 20 20"><title>community-refreshed-32</title><path d="M3 16a7 7 0 0 1 14 0Z" fill="currentColor"/></svg></span></button>
        </div>
        <div data-testid="navbar-footer-section">
          <button data-navbar-item-index="5" aria-label="Archivos multimedia"><span data-icon="media-refreshed"><svg width="20" height="20" viewBox="0 0 20 20"><title>media-refreshed</title><rect x="3" y="3" width="14" height="14" rx="2" fill="currentColor"/></svg></span></button>
          <button data-navbar-item-index="6" aria-label="Perfil"><img alt="" src="/avatar.svg"></button>
        </div>
      </header>
      <div data-testid="drawer-fullscreen"></div>
      <div class="wa-drawers">
        <div data-testid="drawer-left"></div>
        <div data-testid="drawer-middle"></div>
      </div>
      <div class="wa-listcol">
        <header data-testid="chatlist-header">
          <h2><span data-testid="wa-wordmark">Chats</span></h2>
          <div>
            <button aria-label="Nuevo chat" title="Nuevo chat"><span data-icon="new-chat-outline"><svg width="20" height="20" viewBox="0 0 20 20"><title>new-chat-outline</title><path d="M10 3v14M3 10h14" stroke="currentColor" stroke-width="2"/></svg></span></button>
            <button aria-label="Menú" title="Menú"><span data-icon="menu"><svg width="20" height="20" viewBox="0 0 20 20"><title>menu</title><circle cx="10" cy="4" r="2" fill="currentColor"/><circle cx="10" cy="10" r="2" fill="currentColor"/><circle cx="10" cy="16" r="2" fill="currentColor"/></svg></span></button>
          </div>
        </header>
        <div id="side">
          <div data-testid="chat-list-search-container">
            <div><input role="textbox" placeholder="Buscar o empezar un chat"></div>
          </div>
          <div data-testid="chat_list_filters_row" role="group" aria-label="Filtros de la lista de chats">
            <button aria-pressed="true">Todos</button>
            <button aria-pressed="false">No leídos 1</button>
            <button aria-pressed="false">Favoritos</button>
            <button aria-pressed="false" aria-label="Más filtros">▾</button>
          </div>
          <div id="pane-side">
            <button class="wa-archived" aria-label="Archivados"><span data-icon="archive-refreshed"><svg width="20" height="20" viewBox="0 0 20 20"><title>archive-refreshed</title><path d="M3 4h14v4H3zM4 9h12v8H4z" fill="currentColor"/></svg></span><span>Archivados</span></button>
            <div data-testid="chat-list" style="position:relative;height:${many.length * 72}px">${rows}</div>
          </div>
          <script>
            // Like WhatsApp: only the rows in view exist, placed by scrollTop / 72
            // (counted from the top of the list, under the "Archived" row).
            const pane = document.getElementById('pane-side')
            const list = pane.querySelector('[data-testid="chat-list"]')
            const all = [...pane.querySelectorAll('[role=row]')]
            const virt = () => {
              const top = pane.scrollTop - list.offsetTop
              const first = Math.floor(top / 72) - 2, last = Math.ceil((top + pane.clientHeight) / 72) + 2
              all.forEach((row, i) => { row.style.display = i >= first && i <= last ? '' : 'none' })
              window.__virt = { first, last, scrollTop: pane.scrollTop, clientHeight: pane.clientHeight }
            }
            pane.addEventListener('scroll', virt); new ResizeObserver(virt).observe(pane); virt()
          </script>
        </div>
      </div>
      <div class="wa-maincol">
        <div id="main" data-testid="conversation-panel-wrapper">
        <header data-testid="conversation-header">
          <div>
            <div role="button"><img src="/avatar.svg" width="32" alt="Ana"></div>
            <div data-testid="conversation-info-header">
              <b data-testid="conversation-info-header-chat-title">Ana García</b>
              <span>en línea</span>
            </div>
          </div>
          <div>
            <button aria-label="Videollamada"><svg width="14" height="14"><title>video-call</title><rect x="1" y="3" width="9" height="8" fill="#6c83a4"/></svg></button>
            <button aria-label="Llamada de voz"><svg width="14" height="14"><title>voice-call</title><circle cx="7" cy="7" r="5" fill="#6c83a4"/></svg></button>
            <button title="Opciones de conversación">⋮</button>
          </div>
        </header>
        <div data-testid="conversation-background">${messages}</div>
        <footer>
          <button aria-label="Adjuntar"><svg width="14" height="14"><title>plus-rounded</title><path d="M7 1v12M1 7h12" stroke="#6c83a4" stroke-width="2"/></svg></button>
          <button title="Emoticonos"><svg width="14" height="14"><title>smiley</title><circle cx="7" cy="7" r="6" fill="#f6bf33"/></svg></button>
          <div contenteditable="true" role="textbox" aria-label="Mensaje ficticio" data-testid="conversation-compose-box-input"></div>
          <button aria-label="Enviar mensaje" onclick="parent.postMessage({ kind: 'event', name: 'demo:send' }, location.origin)">
            <svg width="14" height="14"><title>send</title><path d="M0 0 L14 7 L0 14Z" fill="#6c83a4"/></svg>
          </button>
          <button aria-label="Mensaje de voz"><svg width="14" height="14"><title>ptt</title><rect x="5" y="1" width="4" height="9" rx="2" fill="#6c83a4"/></svg></button>
        </footer>
        </div>
      </div>
    </div>
  </div>
</div></div></div>
</html>`

const avatarSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#badde8"/>' +
  '<circle cx="48" cy="35" r="19" fill="#eacdb0"/><path d="M16 96V79Q16 57 48 57T80 79V96" fill="#5c8ca7"/></svg>'

/* ---------------------------------------------------------------- server */

/** Serves /src/** as the app sees it: TypeScript transpiled, path aliases and 'electron' rewritten. */
async function serveSource(route, res) {
  let file = path.resolve(root, '.' + route)
  if (!file.startsWith(root + path.sep)) throw new Error('Invalid path')
  if (!path.extname(file)) file += '.ts'
  let body = await fs.readFile(file, 'utf8')
  if (file.endsWith('.ts')) {
    body = ts.transpileModule(body, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
    }).outputText
    body = body
      .replace(/from ['"]@shared\/([^'"]+)['"]/g, 'from "/src/shared/$1.ts"')
      .replace(/from ['"]@wa\/([^'"]+)['"]/g, 'from "/src/wa/$1.ts"')
      .replace(/from ['"]electron['"]/g, 'from "/mock-electron.js"')
    res.setHeader('Content-Type', 'text/javascript')
  } else {
    res.setHeader('Content-Type', 'text/css')
  }
  res.end(body)
}

const pages = {
  '/': ['text/html; charset=utf-8', outer],
  '/wa': ['text/html; charset=utf-8', wa],
  '/mock-electron.js': ['text/javascript', mockElectron],
  '/avatar.svg': ['image/svg+xml', avatarSvg],
  '/fonts.css': ['text/css', "@font-face{font-family:'Tahoma';font-weight:400;src:url(/fonts/tahoma.ttf)}@font-face{font-family:'Tahoma';font-weight:700;src:url(/fonts/tahomabd.ttf)}"]
}

const server = http.createServer(async (req, res) => {
  try {
    const route = new URL(req.url, 'http://localhost').pathname
    res.setHeader('Cache-Control', 'no-store')
    if (pages[route]) {
      res.setHeader('Content-Type', pages[route][0])
      return res.end(pages[route][1])
    }
    if (/^\/fonts\/tahoma(bd)?\.ttf$/.test(route)) {
      res.setHeader('Content-Type', 'font/ttf')
      return res.end(await fs.readFile(path.join(root, 'resources', route)))
    }
    if (!route.startsWith('/src/')) {
      res.writeHead(404)
      return res.end()
    }
    await serveSource(route, res)
  } catch (error) {
    res.writeHead(error.code === 'ENOENT' ? 404 : 500)
    res.end(String(error))
  }
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`El puerto ${PORT} ya está en uso: probablemente la vista de prueba ya está abierta en http://127.0.0.1:${PORT}`)
    process.exit(1)
  }
  throw error
})

server.listen(PORT, '127.0.0.1', () => console.log(`Retro preview: http://127.0.0.1:${PORT} — datos ficticios`))
