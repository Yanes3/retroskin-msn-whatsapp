/**
 * Runs inside web.whatsapp.com (isolated world). It never reads or sends anything
 * on its own: it only tags existing nodes with data-wm-* attributes for the skin CSS,
 * draws a small overlay (toolbar, pictures, status line) and, when the user asks,
 * types *ZUMBIDO* in the composer and presses send.
 */
import { contextBridge, ipcRenderer } from 'electron'
import { BACKGROUND_PATTERNS, isPattern } from '@shared/backgrounds'
import { CHAT_FONTS, NUDGE_TEXT, type Settings, type SkinId, type SkinMenuItem, type WaState } from '@shared/types'
import { WINKS, winkFor, type Wink } from '@shared/winks'
import { filesIcon, icqFlower, micIcon, msnLogo, nudgeIcon, samplePicture, smileyIcon, svgUrl, voiceIcon, webcamIcon, winkIcon } from '@shared/icons'
import { sidebarProfile, sidebarFooter, sidebarTools } from '@shared/sidebar'
import { buttonWithIcon, first, hasIcon, ICON, ONLINE_RE, PRE_PLAIN_RE, SEL, TYPING_RE } from '@wa/selectors'

let settings: Settings | undefined
let state: WaState | undefined
const html = (): HTMLElement => document.documentElement
const skin = (): SkinId => settings?.skin ?? 'off'
/** The app speaks WhatsApp's language (see reportLang): Spanish text first, then English. */
const tr = (es: string, en: string): string => (settings?.lang === 'es' ? es : en)

const NUDGE_COOLDOWN_MS = 10_000

/*
 * With a retro skin the app announces each message itself (sound + MSN/ICQ alert), so
 * WhatsApp's own desktop notification would be a second one for the same message. In
 * the page's world, before its scripts run, its notifications become silent no-ops while
 * <html data-skin> is set; the permission stays granted so WhatsApp shows no
 * "turn on notifications" banner. The original skin keeps WhatsApp's notifications.
 */
contextBridge.executeInMainWorld({
  func: () => {
    const muted = (): boolean => !!document.documentElement?.dataset.skin
    const Native = window.Notification
    if (Native) {
      window.Notification = new Proxy(Native, {
        construct(target, args: [string, NotificationOptions?], newTarget) {
          if (!muted()) return Reflect.construct(target, args, newTarget)
          const [title, options] = args
          return Object.assign(new EventTarget(), {
            title,
            body: options?.body ?? '',
            tag: options?.tag ?? '',
            data: options?.data ?? null,
            icon: options?.icon ?? '',
            onclick: null,
            onclose: null,
            onerror: null,
            onshow: null,
            close: () => undefined
          })
        }
      })
    }
    const registration = window.ServiceWorkerRegistration?.prototype
    const show = registration?.showNotification
    if (registration && show) {
      registration.showNotification = function (this: ServiceWorkerRegistration, ...args: Parameters<typeof show>) {
        return muted() ? Promise.resolve() : show.apply(this, args)
      }
    }
  }
})

ipcRenderer.on('wa:settings', (_event, next: Settings) => {
  const rebuild = next.skin !== settings?.skin || next.lang !== settings?.lang
  settings = next
  applySkin()
  if (rebuild) buildOverlay()
  syncSidebar()
  tick()
})
ipcRenderer.on('wa:send-nudge', () => void sendNudge())
ipcRenderer.on('wa:send-wink', (_event, id: string) => void sendWink(id))
ipcRenderer.on('wa:focus-search', () => focusSearch())
ipcRenderer.on('wa:show-menu', (_event, menu: { items: SkinMenuItem[]; x: number; y: number }) => showMenu(menu.items, menu.x, menu.y))

function applySkin(): void {
  const root = html()
  if (!root) return
  const value = skin() === 'off' ? undefined : skin()
  if (root.dataset.skin !== value) {
    if (value) root.dataset.skin = value
    else delete root.dataset.skin
  }
  // The skin's CSS words ("dice:", "Para:") follow the language too.
  const lang = settings?.lang ?? 'en'
  if (root.dataset.wmLang !== lang) root.dataset.wmLang = lang
  const dark = (value === 'msn' && settings?.msnDark) || (value === 'icq' && settings?.icqDark) ? '1' : undefined
  if (root.dataset.wmDark !== dark) {
    if (dark) root.dataset.wmDark = dark
    else delete root.dataset.wmDark
  }
  // The chosen font is local decoration: without one, no font rule of ours applies at all.
  const font = settings?.chatFont
  const family = value && font && font !== 'default' && Object.hasOwn(CHAT_FONTS, font) ? CHAT_FONTS[font].family : ''
  if (family) {
    if (root.dataset.wmFont !== font) root.dataset.wmFont = font
    if (root.style.getPropertyValue('--wm-chat-font') !== family) root.style.setProperty('--wm-chat-font', family)
  } else if (root.dataset.wmFont) {
    delete root.dataset.wmFont
    root.style.removeProperty('--wm-chat-font')
  }
  applyBackground(root, value ? settings?.chatBackground : undefined)
}

/* The conversation background chosen in Opciones (see backgrounds.css). */
let customBackground: { stamp: number; url: string | null } | undefined
let loadingBackground = false

function applyBackground(root: HTMLElement, choice: string | undefined): void {
  let image = ''
  let size = 'auto'
  if (isPattern(choice)) {
    ;({ image, size } = BACKGROUND_PATTERNS[choice])
  } else if (choice === 'custom') {
    const stamp = settings?.chatBackgroundStamp ?? 0
    if (customBackground?.stamp === stamp) {
      if (customBackground.url) image = `url("${customBackground.url}")`
    } else if (!loadingBackground) {
      loadingBackground = true
      // A failed read must not block every later load: it counts as "no picture".
      void ipcRenderer.invoke('wa:background')
        .catch(() => null)
        .then((url: string | null) => {
          customBackground = { stamp, url }
          loadingBackground = false
          applySkin()
        })
    }
  }
  const bg = image ? (choice as string) : undefined
  if (root.dataset.wmBg !== bg) {
    if (bg) root.dataset.wmBg = bg
    else delete root.dataset.wmBg
  }
  if (root.style.getPropertyValue('--wm-chat-bg') !== image) {
    if (image) root.style.setProperty('--wm-chat-bg', image)
    else root.style.removeProperty('--wm-chat-bg')
  }
  if (root.style.getPropertyValue('--wm-chat-bg-size') !== size) root.style.setProperty('--wm-chat-bg-size', size)
}

const setData = (el: HTMLElement, key: string, value: string): void => {
  if (el.dataset[key] !== value) el.dataset[key] = value
}

/* ------------------------------------------------------------------ menus */

/*
 * Menus in the skin's style (XP for MSN, Windows 98 for ICQ). The main process sends the
 * items; a pick sends back only the item's id, and the action runs there.
 */
let menuStack: HTMLElement[] = []
/** Menus opened by the overlay itself (negative ids): their actions run here, not in main. */
const localActions = new Map<number, () => void>()

function closeMenus(): void {
  menuStack.forEach((m) => m.remove())
  menuStack = []
}

function menuPanel(items: SkinMenuItem[], x: number, y: number, depth: number): HTMLElement {
  const panel = document.createElement('div')
  panel.className = 'wm-menu'
  panel.setAttribute('role', 'menu')
  panel.dataset.skin = skin()
  for (const item of items) {
    if (item.kind === 'separator') {
      panel.appendChild(Object.assign(document.createElement('div'), { className: 'wm-menu-sep' }))
      continue
    }
    const row = document.createElement('div')
    row.className = 'wm-menu-item'
    row.setAttribute('role', item.kind === 'normal' ? 'menuitem' : item.kind === 'radio' ? 'menuitemradio' : 'menuitemcheckbox')
    row.tabIndex = -1
    if (!item.enabled) row.setAttribute('aria-disabled', 'true')
    if (item.kind !== 'normal') row.setAttribute('aria-checked', String(item.checked))
    const mark = document.createElement('span')
    mark.className = 'wm-menu-mark'
    mark.textContent = item.checked ? (item.kind === 'radio' ? '●' : '✓') : ''
    const label = document.createElement('span')
    label.className = 'wm-menu-label'
    label.textContent = item.label
    const extra = document.createElement('span')
    extra.className = 'wm-menu-extra'
    extra.textContent = item.submenu ? '▸' : item.accelerator?.replace('CmdOrCtrl', 'Ctrl') ?? ''
    row.append(mark, label, extra)
    const openSub = (): void => {
      menuStack.slice(depth + 1).forEach((m) => m.remove())
      menuStack = menuStack.slice(0, depth + 1)
      if (!item.submenu || !item.enabled) return
      const r = row.getBoundingClientRect()
      const sub = menuPanel(item.submenu, r.right - 3, r.top - 3, depth + 1)
      // Not enough room on the right: open to the left.
      if (r.right + sub.offsetWidth > innerWidth) sub.style.left = `${Math.max(0, r.left - sub.offsetWidth + 3)}px`
    }
    row.addEventListener('mouseenter', () => {
      panel.querySelectorAll('.wm-menu-item.wm-hot').forEach((el) => el.classList.remove('wm-hot'))
      row.classList.add('wm-hot')
      openSub()
    })
    row.addEventListener('click', () => {
      if (!item.enabled) return
      if (item.submenu) return openSub()
      closeMenus()
      const local = localActions.get(item.id)
      if (local) return local()
      ipcRenderer.send('wa:menu-pick', item.id)
    })
    panel.appendChild(row)
  }
  panel.addEventListener('mousedown', (event) => event.preventDefault())
  ;(overlay ?? document.body).appendChild(panel)
  menuStack.push(panel)
  // Keep it inside the view.
  panel.style.left = `${Math.max(0, Math.min(x, innerWidth - panel.offsetWidth - 2))}px`
  panel.style.top = `${Math.max(0, Math.min(y, innerHeight - panel.offsetHeight - 2))}px`
  return panel
}

function showMenu(items: SkinMenuItem[], x: number, y: number): void {
  closeMenus()
  if (!items.some((item) => item.id < 0)) localActions.clear()
  if (!items.length) return
  const panel = menuPanel(items, x, y, 0)
  panel.querySelector<HTMLElement>('.wm-menu-item:not([aria-disabled])')?.classList.add('wm-hot')
}

window.addEventListener('mousedown', (event) => {
  if (menuStack.length && !(event.target as Element | null)?.closest?.('.wm-menu')) closeMenus()
}, true)
window.addEventListener('blur', closeMenus)
window.addEventListener('resize', closeMenus)
window.addEventListener('keydown', (event) => {
  if (!menuStack.length) return
  const panel = menuStack[menuStack.length - 1]
  const rows = [...panel.querySelectorAll<HTMLElement>('.wm-menu-item:not([aria-disabled])')]
  const hot = panel.querySelector<HTMLElement>('.wm-menu-item.wm-hot')
  const index = hot ? rows.indexOf(hot) : -1
  const move = (to: number): void => {
    hot?.classList.remove('wm-hot')
    rows[(to + rows.length) % rows.length]?.classList.add('wm-hot')
  }
  event.preventDefault()
  event.stopImmediatePropagation()
  if (event.key === 'ArrowDown') move(index + 1)
  else if (event.key === 'ArrowUp') move(index - 1)
  else if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowRight') {
    if (hot && (event.key !== 'ArrowRight' || hot.querySelector('.wm-menu-extra')?.textContent === '▸')) {
      hot.click()
      menuStack[menuStack.length - 1]?.querySelector('.wm-menu-item:not([aria-disabled])')?.classList.add('wm-hot')
    }
  } else if (event.key === 'Escape' || event.key === 'ArrowLeft') {
    if (menuStack.length > 1 || event.key === 'Escape') menuStack.pop()?.remove()
  }
}, true)

/* ----------------------------------------------------------------- overlay */

let overlay: HTMLElement | undefined
let sidebarFingerprint = ''
let layoutObserver: ResizeObserver | undefined
let observedLayout: Element[] = []
const part = <T extends HTMLElement = HTMLElement>(id: string): T | null =>
  overlay?.querySelector<T>(`#${id}`) ?? null

/**
 * WhatsApp keeps its panes, drawers, menus, media viewer and dialogs as layers of one
 * container. The overlay is mounted there too, so those layers cover it natively
 * instead of the skin guessing when to hide. Before login that container does not exist.
 */
const overlayHost = (): HTMLElement =>
  document.querySelector<HTMLElement>(SEL.mainScreen)?.parentElement ?? document.body

function buildOverlay(): void {
  if (!document.body) return
  overlay?.remove()
  overlay = document.createElement('div')
  overlay.id = 'wm-root'
  sidebarFingerprint = ''
  const s = skin()
  if (s === 'off') {
    overlay.innerHTML = `<div id="wm-bar" class="wm-off"><button id="wm-nudge" title="${tr('Enviar un zumbido', 'Send a nudge')} (Ctrl+G)">${nudgeIcon(16)}</button></div>`
  } else if (s === 'msn') {
    overlay.innerHTML = `
      <div id="wm-login"><span class="wm-logo">${msnLogo(48)}</span>
        <div><b>${tr('Iniciar sesión', 'Sign in')}</b><span>${tr('Escanea el código con WhatsApp en tu teléfono para iniciar sesión en Messenger.', 'Scan the code with WhatsApp on your phone to sign in to Messenger.')}</span></div></div>
      <div id="wm-status"></div>
      <nav id="wm-convo-tools" aria-label="${tr('Herramientas de la conversación', 'Conversation tools')}">
        <button data-wm-tool="files" title="${tr('Enviar archivos, fotos o documentos', 'Send files, photos or documents')}">${filesIcon(24)}<span>${tr('Enviar archivos', 'Send Files')}</span></button>
        <button data-wm-tool="voice" title="${tr('Llamada de voz', 'Voice call')}">${voiceIcon(24)}<span>${tr('Voz', 'Voice')}</span></button>
        <button data-wm-tool="webcam" title="${tr('Videollamada', 'Video call')}">${webcamIcon(24)}<span>${tr('Cámara web', 'Webcam')}</span></button>
      </nav>
      <div id="wm-bar">
        <button id="wm-font" data-wm-menu="font" title="${tr('Cambiar la fuente', 'Change the font')}"><b>A</b> ${tr('Fuente', 'Font')}</button>
        <button id="wm-emoji" title="${tr('Emoticonos', 'Emoticons')}">${smileyIcon(16)}<span class="wm-caret">▾</span></button>
        <button id="wm-nudge" title="${tr('Enviar un zumbido', 'Send a nudge')} (Ctrl+G)">${nudgeIcon(16)} ${tr('Zumbido', 'Nudge')}</button>
        <button id="wm-winks" data-wm-menu="winks" title="${tr('Enviar un guiño', 'Send a wink')}">${winkIcon(16)} ${tr('Guiños', 'Winks')}</button>
        <button id="wm-voice-note" title="${tr('Grabar un mensaje de voz', 'Record a voice message')}">${micIcon(16)} ${tr('Audio', 'Audio')}</button>
      </div>
      <button id="wm-send" class="wm-msn-send" title="${tr('Enviar', 'Send')} (Enter)">${tr('Enviar', 'Send')}</button>
      <img id="wm-pic-contact" alt="" /><img id="wm-pic-own" alt="" />`
  } else {
    overlay.innerHTML = `
      <div id="wm-login"><span class="wm-logo">${icqFlower('logo', 44)}</span>
        <div><b>${tr('Inicio de sesión de ICQ', 'ICQ Login')}</b><span>${tr('Escanea el código con WhatsApp en tu teléfono para vincular WhatsApp. Tus datos de ICQ se quedan en este equipo.', 'Scan the code with WhatsApp on your phone to link WhatsApp. Your ICQ details stay local.')}</span></div></div>
      <div id="wm-bar">
        <span id="wm-status"></span>
        <button id="wm-send" title="${tr('Enviar', 'Send')} (Enter)">${tr('Enviar', 'Send')}</button>
      </div>`
  }
  if (s !== 'off') overlay.insertAdjacentHTML('afterbegin', `<section id="wm-profile"></section><footer id="wm-side-footer"></footer><div id="wm-chat-title"></div>${s === 'msn' ? `<div id="wm-side-title">${msnLogo(14)}<span>${tr('Contactos', 'Contacts')}</span></div>` : ''}${s === 'icq' && settings ? `<nav id="wm-side-tools" aria-label="ICQuick">${sidebarTools(settings)}</nav>` : ''}`)
  overlayHost().appendChild(overlay)
  bindSidebar()
  syncSidebar()
  // Toolbar buttons must not steal focus from WhatsApp's composer.
  overlay.addEventListener('mousedown', (event) => {
    if ((event.target as HTMLElement).closest('button')) event.preventDefault()
  })
  part('wm-nudge')?.addEventListener('click', () => void sendNudge())
  part('wm-emoji')?.addEventListener('click', () => {
    const emoji = document.querySelector<HTMLElement>(`${SEL.footer} [data-wm-footer-btn="emoji"]`) ?? buttonWithIcon(document.querySelector(SEL.footer), ICON.emoji)
    if (emoji) press(emoji)
  })
  part('wm-send')?.addEventListener('click', () => pressSend())
  part('wm-voice-note')?.addEventListener('click', () => recordVoiceNote())
  part('wm-convo-tools')?.addEventListener('click', (event) => {
    const tool = (event.target as HTMLElement).closest<HTMLElement>('[data-wm-tool]')
    if (tool) runTool(tool.dataset.wmTool ?? '', tool)
  })
  lastPics = { contact: '', own: '' }
}

let noticeUntil = 0
let noticeText = ''
function notice(text: string): void {
  noticeText = text
  noticeUntil = Date.now() + 4000
  tick()
}


function syncSidebar(): void {
  if (!settings || skin() === 'off') return
  const profile = part('wm-profile')
  const footer = part('wm-side-footer')
  const fingerprint = JSON.stringify(settings)
  if (fingerprint === sidebarFingerprint || profile?.contains(document.activeElement)) return
  if (profile) profile.innerHTML = sidebarProfile(settings)
  if (footer) footer.innerHTML = sidebarFooter(settings)
  sidebarFingerprint = fingerprint
  syncProfilePicture()
}

/** WhatsApp's picture URLs expire: one that failed is not retried, the sample picture stays instead. */
let failedPicture = ''
function syncProfilePicture(): void {
  const img = part<HTMLImageElement>('wm-profile-pic')
  if (!img) return
  const own = ownPicture()
  const src = own && own !== failedPicture ? own : svgUrl(samplePicture(96))
  if (img.getAttribute('src') === src) return
  img.onerror = () => {
    img.onerror = null
    failedPicture = own
    img.src = svgUrl(samplePicture(96))
  }
  img.src = src
}

function bindSidebar(): void {
  overlay?.addEventListener('click', (event) => {
    const target = event.target as HTMLElement
    if (target.closest('[data-wm-action="search"]')) return focusSearch()
    if (target.closest('[data-wm-action="options"]')) return ipcRenderer.send('wa:open-options', 'chats')
    const button = target.closest<HTMLElement>('[data-wm-menu]')
    if (!button) return
    const r = button.getBoundingClientRect()
    ipcRenderer.send('wa:menu', {
      menu: button.dataset.wmMenu, x: r.left,
      y: button.closest('#wm-side-footer') ? r.top : r.bottom
    })
  })
  overlay?.addEventListener('focusout', (event) => {
    const field = (event.target as HTMLElement).closest<HTMLElement>('[data-wm-edit]')
    if (!field || !settings) return
    const key = field.dataset.wmEdit as 'nick' | 'personalMessage' | 'uin'
    let value = (field.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (key === 'uin') value = value.replace(/\D/g, '').slice(0, 12) || settings.uin
    if (key === 'nick') value = value.slice(0, 80) || settings.nick
    if (key === 'personalMessage') value = value.slice(0, 120)
    field.textContent = value
    if (value !== settings[key]) ipcRenderer.send('wa:profile-edit', { [key]: value })
  })
}

/** Below this page width (CSS pixels, after the app's zoom) the list shows only pictures. */
const NARROW_AT = 900
/** "Buscar un contacto" in a small window opens the list up until a chat is chosen. */
let listOpen = false
// ...or until a chat row or the conversation is clicked, or Escape is pressed.
function closeList(event: Event): void {
  if (!listOpen) return
  const target = event.target as Element | null
  const escape = event.type === 'keydown' && (event as KeyboardEvent).key === 'Escape'
  if (!escape && !target?.closest?.('#main, #pane-side [role="row"]')) return
  listOpen = false
  setTimeout(placeOverlay, 0)
}
// On click, not mousedown: the list must not shrink from under the pointer mid-click.
window.addEventListener('click', closeList, true)
window.addEventListener('keydown', closeList, true)

function placeOverlay(): void {
  if (!overlay) return
  const main = document.querySelector<HTMLElement>(SEL.main)
  const footer = document.querySelector<HTMLElement>(SEL.footer)
  const side = document.querySelector<HTMLElement>(SEL.side)
  const layoutNodes = [side, main, footer, document.querySelector(SEL.header)].filter((el): el is HTMLElement => el instanceof HTMLElement)
  if (layoutObserver && (layoutNodes.length !== observedLayout.length || layoutNodes.some((node, i) => node !== observedLayout[i]))) {
    layoutObserver.disconnect()
    layoutNodes.forEach(node => layoutObserver?.observe(node))
    observedLayout = layoutNodes
  }
  // Small window: the contact list shrinks to a column of pictures so the conversation
  // keeps its room. The list's column is the box under #side that sits beside #main.
  // Only with a chat open (otherwise there is nothing to make room for), and not while the
  // list is opened up to search.
  const chatOpen = !!main && main.getBoundingClientRect().width > 0
  const narrow = state === 'ready' && skin() === 'msn' && chatOpen && !listOpen && window.innerWidth < NARROW_AT
  setData(html(), 'wmNarrow', narrow ? '1' : '0')
  if (side && main) {
    let column: HTMLElement = side
    while (column.parentElement && !column.parentElement.contains(main)) column = column.parentElement
    if (!column.dataset.wmSideCol) {
      document.querySelector('[data-wm-side-col]')?.removeAttribute('data-wm-side-col')
      setData(column, 'wmSideCol', '1')
    }
  }
  // WhatsApp's side drawers stay in the page while closed, drawing a border as a long grey
  // line across the conversation. A drawer with nothing to show is marked, and the skin
  // drops its lines.
  for (const drawer of document.querySelectorAll<HTMLElement>('[data-testid^="drawer-"]')) {
    const shown = [...drawer.querySelectorAll('button, input, img, video, canvas, [role], [contenteditable], span[dir]')].some((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    setData(drawer, 'wmEmpty', shown ? '0' : '1')
  }
  const sideRect = side?.getBoundingClientRect()
  const sideVisible = state === 'ready' && skin() !== 'off' && !!sideRect && sideRect.width > 0 && sideRect.height > 0
  overlay.classList.toggle('wm-sidebar', sideVisible)
  if (side) {
    if (sideVisible) setData(side, 'wmSidebar', '1')
    else delete side.dataset.wmSidebar
  }
  const mainRect = main?.getBoundingClientRect()
  const footerRect = footer?.getBoundingClientRect()
  const visible = state === 'ready' && !!mainRect && !!footerRect && mainRect.width > 0 && mainRect.height > 0 && footerRect.height > 0
  overlay.classList.toggle('wm-chat', visible)
  // Selecting messages empties the footer and lays WhatsApp's forward/delete bar across the
  // whole pane, under the own picture: the picture steps aside while that bar is up.
  overlay.classList.toggle('wm-selecting', visible && !footer?.firstElementChild && !composer())
  overlay.classList.toggle('wm-nocompose', visible && !composer())
  if (main) setData(main, 'wmChatFrame', visible && skin() !== 'off' ? '1' : '0')
  const vars: Record<string, number> = {}
  if (sideVisible && sideRect) Object.assign(vars, {
    'side-top': sideRect.top, 'side-left': sideRect.left,
    'side-width': sideRect.width, 'side-bottom': sideRect.bottom
  })
  if (visible && main && footer) {
    const m = mainRect!
    const f = footerRect!
    const header = document.querySelector<HTMLElement>(SEL.header)
    setData(html(), 'wmCompact', m.width < 520 ? '1' : '0')
    Object.assign(vars, {
      'main-top': m.top, 'main-left': m.left, 'main-width': m.width, 'main-bottom': m.bottom,
      'footer-top': f.top, 'footer-left': f.left, 'footer-width': f.width, 'footer-height': f.height,
      'header-bottom': header ? header.getBoundingClientRect().bottom : m.top
    })
    // The visible text box (the one the skin frames), so Enviar lines up with it.
    const box =
      document.querySelector<HTMLElement>(`${SEL.footer} [data-testid="compose-box"] > span > div > div > div`) ??
      document.querySelector<HTMLElement>(`${SEL.footer} [data-testid="compose-box"]`) ??
      composer()
    const b = box?.getBoundingClientRect()
    if (b && b.height > 0) Object.assign(vars, { 'compose-top': b.top, 'compose-height': b.height })
    if (skin() !== 'off') liftFooterPanels(footer, f.top)
    const title = part('wm-chat-title')
    const name = headerInfo().name
    const caption = skin() === 'icq' ? `${tr('Sesión de mensajes', 'Message Session')} - ${name}` : `${name} - ${tr('Conversación', 'Conversation')}`
    if (title && title.textContent !== caption) title.textContent = caption
  }
  for (const [name, value] of Object.entries(vars)) {
    const css = `${Math.round(value)}px`
    if (overlay.style.getPropertyValue(`--wm-${name}`) !== css) overlay.style.setProperty(`--wm-${name}`, css)
  }
}

/*
 * WhatsApp hangs some panels from the top of the composer: the "replying to" preview, the
 * link preview. They float over the space the skin keeps for its toolbar and status line,
 * so those bars covered them. Each such panel is tagged and the CSS lifts it above the bars.
 */
function liftFooterPanels(footer: HTMLElement, top: number): void {
  const candidates = [
    ...footer.querySelectorAll<HTMLElement>('*'),
    ...[...(footer.parentElement?.children ?? [])].filter((el): el is HTMLElement => el !== footer && el instanceof HTMLElement)
  ]
  for (const el of candidates) {
    if (el.dataset.wmLift || el.parentElement?.closest('[data-wm-lift]')) continue
    const r = el.getBoundingClientRect()
    if (r.height < 20 || r.width < 120 || r.bottom > top + 1 || r.bottom < top - 120) continue
    const position = getComputedStyle(el).position
    if (position === 'absolute' || position === 'fixed') setData(el, 'wmLift', '1')
  }
}

/* ------------------------------------------------------- open conversation */

function headerInfo(): { name: string; subtitle: string } {
  const header = document.querySelector<HTMLElement>(SEL.header)
  if (!header) return { name: '', subtitle: '' }
  const title = header.querySelector<HTMLElement>(SEL.chatTitle)
  const name = (title?.textContent ?? '').trim()
  const info = header.querySelector<HTMLElement>(SEL.chatInfo) ?? header
  const subtitle =
    [...info.querySelectorAll<HTMLElement>('span')]
      .filter((s) => s.childElementCount === 0 && !title?.contains(s))
      .map((s) => (s.textContent ?? '').trim())
      .find((t) => ONLINE_RE.test(t) || TYPING_RE.test(t)) ?? ''
  return { name, subtitle }
}

let currentChat = ''
let chatOpenedAt = 0
/** Chats known to be groups (see markMessages). */
const groupChats = new Set<string>()
let wasOnline = false
const seenIds = new Set<string>()
let lastIncoming: { date: string; time: string } | undefined

function parseClock(time: string): number | undefined {
  const m = /(\d{1,2}):(\d{2})\s*([ap])?/i.exec(time)
  if (!m) return undefined
  let hours = Number(m[1]) % 24
  if (m[3]) hours = (hours % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)
  return hours * 60 + Number(m[2])
}

/** Messages that arrive while the chat is open (as opposed to history being loaded). */
function isFresh(time: string): boolean {
  const minutes = parseClock(time)
  if (minutes === undefined) return true
  const now = new Date()
  const diff = Math.abs(now.getHours() * 60 + now.getMinutes() - minutes)
  return Math.min(diff, 1440 - diff) <= 3
}

/*
 * The time from a message's footer, for messages without data-pre-plain-text (files,
 * stickers…). That footer also holds the ticks, whose SVG <title> ("wds-ic-read") is text
 * too and ended up glued to the time: "23:02wds-ic-read". Only the time itself is kept.
 */
const TIME_RE = /\d{1,2}:\d{2}(?:\s*[ap]\.?\s*m\.?)?/i
function metaTime(meta: Element | null): string {
  if (!meta) return ''
  const text = [...meta.querySelectorAll('span, div')]
    .filter((el) => !el.closest('svg'))
    .map((el) => el.textContent ?? '')
    .find((t) => TIME_RE.test(t)) ?? meta.textContent ?? ''
  return text.match(TIME_RE)?.[0].replace(/\s+/g, ' ').trim() ?? ''
}

function markMessages(chatName: string): void {
  const rows = [...document.querySelectorAll<HTMLElement>(SEL.rows)]
  // In groups WhatsApp prints the author inside the bubble; the skin reuses it. A reply's
  // quote carries an author too, even in a one-to-one chat, and rows come and go while
  // scrolling: counting those flipped the layout back and forth. Quotes don't count, and
  // a chat seen once as a group stays one.
  const group =
    groupChats.has(chatName) ||
    [...document.querySelectorAll(`${SEL.main} ${SEL.author}`)].some((a) => !a.closest(SEL.quotedMessage))
  if (group) groupChats.add(chatName)
  const main = document.querySelector<HTMLElement>(SEL.main)
  if (main) setData(main, 'wmGroup', group ? '1' : '0')
  const seeding = Date.now() - chatOpenedAt < 2000
  let previous = ''
  let previousDir: 'in' | 'out' | undefined
  lastIncoming = undefined
  rows.forEach((row, index) => {
    const bubble = row.querySelector<HTMLElement>(SEL.bubble)
    if (!bubble) {
      // Date separators and system notices break the "X dice:" grouping.
      setData(row, 'wmSystem', '1')
      // WhatsApp recycles rows: one that held a message must not keep its marks.
      for (const marked of [row, ...row.querySelectorAll<HTMLElement>('[data-wm-msg]')]) {
        for (const key of ['wmMsg', 'wmSender', 'wmTime', 'wmFirst', 'wmNudge']) delete marked.dataset[key]
      }
      previous = ''
      previousDir = undefined
      return
    }
    // ...and one first seen before its bubble loaded must not stay greyed out as a notice.
    if (row.dataset.wmSystem) delete row.dataset.wmSystem
    const wrapper = row.querySelector<HTMLElement>(SEL.messageWrapper) ?? row
    const pre = bubble.querySelector(SEL.prePlainText)?.getAttribute('data-pre-plain-text') ?? ''
    const parsed = PRE_PLAIN_RE.exec(pre)

    // WhatsApp draws a tail on the first bubble of each run; the rest follow it.
    const tail = row.querySelector(SEL.tail)?.getAttribute('data-testid')
    let dir: 'in' | 'out' | undefined = tail === 'tail-out' ? 'out' : tail === 'tail-in' ? 'in' : previousDir
    if (!dir) {
      const label = (bubble.querySelector('span[aria-label]')?.getAttribute('aria-label') ?? '').replace(/:\s*$/, '').trim()
      dir = parsed && label === parsed[3].trim() ? 'in' : 'out'
    }
    const out = dir === 'out'
    const sender = out ? settings?.nick || tr('Yo', 'Me') : parsed?.[3]?.trim() || (tail ? chatName : previous) || chatName
    const time = parsed?.[1]?.trim() || metaTime(row.querySelector(SEL.messageMeta))

    setData(wrapper, 'wmMsg', dir)
    setData(wrapper, 'wmSender', sender)
    setData(wrapper, 'wmTime', time)
    setData(wrapper, 'wmFirst', tail || sender !== previous ? '1' : '0')
    previous = sender
    previousDir = dir
    if (!out && parsed) lastIncoming = { date: parsed[2].trim(), time }

    const text = bubble.querySelector<HTMLElement>(SEL.messageText)
    const nudge = !!text && (text.textContent ?? '').trim() === NUDGE_TEXT && !!text.querySelector('strong, b')
    setData(wrapper, 'wmNudge', nudge ? '1' : '0')

    const id = wrapper.getAttribute('data-id') ?? `${chatName}#${index}#${pre}`
    if (seenIds.has(id)) return
    seenIds.add(id)
    // Your own new message: follow it down, like Messenger did (local fix).
    if (out && !seeding && index >= rows.length - 3) stickBottomUntil = Date.now() + 1500
    if (seeding || index < rows.length - 3 || !isFresh(time)) return
    const wink = nudge ? undefined : winkFor(plainText(text ?? bubble))
    if (wink) playWink(wink)
    if (out || mutedChats.has(chatName)) return
    if (nudge) ipcRenderer.send('wa:nudge-received', { name: sender, chat: chatName, picture: contactPicture() })
    else if (!document.hasFocus()) {
      // The chat list names what arrived (voice note, sticker...) once it catches up.
      const raw = (text?.textContent ?? '').trim()
      const picture = contactPicture()
      setTimeout(() => {
        const fromList = listSummary(chatName).replace(new RegExp(`^${escapeRe(sender)}:\\s*`), '')
        const own = summarize(bubble, raw)
        const preview = own === newMessage() && fromList ? fromList : own
        ipcRenderer.send('wa:incoming', { name: sender, chat: chatName, preview, openChat: true, picture })
      }, 400)
    }
  })
}

function statusLine(name: string, subtitle: string): string {
  if (Date.now() < noticeUntil) return noticeText
  const s = skin()
  if (TYPING_RE.test(subtitle)) return s === 'icq' ? tr(`${name} está escribiendo...`, `${name} is typing...`) : tr(`${name} está escribiendo un mensaje...`, `${name} is typing a message...`)
  if (s === 'icq') return ''
  if (lastIncoming) return tr(`Último mensaje recibido el ${lastIncoming.date} a las ${lastIncoming.time}.`, `Last message received on ${lastIncoming.date} at ${lastIncoming.time}.`)
  return ''
}

/*
 * Keep the conversation pinned to the last message (local fix). WhatsApp scrolls to
 * the bottom when a chat opens, then the skin adds "X dice:" lines and the list grows,
 * leaving the newest messages below the fold. Chats opened with unread messages are
 * left alone: WhatsApp places those at the first unread one on purpose.
 */
const MESSAGES_PANEL = '#main [data-testid="conversation-panel-messages"]'
/** The scrolling box of the open chat: by its testid, else the scrollable box around the messages. */
function messagesPanel(): HTMLElement | null {
  const byId = document.querySelector<HTMLElement>(MESSAGES_PANEL)
  if (byId) return byId
  let el = document.querySelector<HTMLElement>('#main [data-id]')?.parentElement ?? null
  while (el && el.id !== 'main') {
    if (el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
    el = el.parentElement
  }
  return null
}
let stickBottomUntil = 0
const bottomGap = (panel: HTMLElement): number => panel.scrollHeight - panel.clientHeight - panel.scrollTop
for (const type of ['wheel', 'keydown', 'mousedown', 'touchstart'] as const) {
  window.addEventListener(type, (event) => {
    // A deliberate scroll by the user ends the pinning.
    if (type !== 'keydown' || ['PageUp', 'ArrowUp', 'Home'].includes((event as KeyboardEvent).key)) stickBottomUntil = 0
  }, true)
}

/*
 * WhatsApp's "jump to the newest messages" button (the round arrow, with the unread count
 * when new ones arrived) did nothing under the skin. A click on it now also takes the
 * chat to the bottom here, even if one of the overlay's pieces is the one hit. Message
 * bubbles have their own arrow (the context menu), so only buttons outside them count.
 */
const JUMP_DOWN = /scroll|bajar|abajo|desplaz|down|unread|no le[ií]d/i
function isJumpDown(button: Element): boolean {
  if (button.closest('[data-id], [role="row"], header, footer, #wm-root')) return false
  const marks = [button.getAttribute('aria-label') ?? '', ...[...button.querySelectorAll('[data-icon], svg title')].map((n) => n.getAttribute('data-icon') ?? n.textContent ?? '')]
  return marks.some((m) => JUMP_DOWN.test(m))
}
window.addEventListener('click', (event) => {
  if (!document.querySelector('#main')) return
  const hit = document.elementsFromPoint(event.clientX, event.clientY)
    .map((el) => el.closest('#main button, #main [role="button"]'))
    .find((b): b is Element => !!b && isJumpDown(b))
  if (!hit) return
  const toBottom = (): void => {
    const panel = messagesPanel()
    if (panel) panel.scrollTop = panel.scrollHeight
  }
  stickBottomUntil = Date.now() + 1500
  // WhatsApp may load the newest page first: follow it down as it arrives.
  for (const delay of [60, 250, 600, 1200]) setTimeout(() => Date.now() < stickBottomUntil && toBottom(), delay)
}, true)

function updateConversation(): void {
  const { name, subtitle } = headerInfo()
  if (name !== currentChat) {
    currentChat = name
    listOpen = false
    chatOpenedAt = Date.now()
    seenIds.clear()
    wasOnline = ONLINE_RE.test(subtitle)
    stickBottomUntil = name && !unreadByChat.get(name) ? Date.now() + 2500 : 0
  }
  const status = part('wm-status')
  if (!name) {
    if (status && status.textContent && Date.now() >= noticeUntil) status.textContent = ''
    return
  }
  const panel = messagesPanel()
  const wasAtBottom = panel ? bottomGap(panel) < 4 : false
  markMessages(name)
  if (panel && bottomGap(panel) >= 4 && (wasAtBottom || Date.now() < stickBottomUntil)) panel.scrollTop = panel.scrollHeight

  const online = ONLINE_RE.test(subtitle) || TYPING_RE.test(subtitle)
  if (online && !wasOnline && Date.now() - chatOpenedAt > 2500) ipcRenderer.send('wa:online', { name })
  wasOnline = online

  const line = statusLine(name, subtitle)
  if (status && status.textContent !== line) status.textContent = line
  if (skin() === 'msn') updatePictures()
}

let lastPics = { contact: '', own: '' }
function updatePictures(): void {
  const contact = contactPicture() || svgUrl(samplePicture(96))
  const own = ownPicture() || svgUrl(samplePicture(96))
  const contactImg = part<HTMLImageElement>('wm-pic-contact')
  const ownImg = part<HTMLImageElement>('wm-pic-own')
  if (contactImg && lastPics.contact !== contact) contactImg.src = lastPics.contact = contact
  if (ownImg && lastPics.own !== own) ownImg.src = lastPics.own = own
}

const ownPicture = (): string => first<HTMLImageElement>(SEL.ownPicture)?.src ?? ''

/** The open chat's picture: an <img>, or an <image> inside an SVG mask. Emoji placeholders are skipped. */
function contactPicture(): string {
  const avatar = document.querySelector(SEL.headerAvatar)
  if (!avatar) return ''
  const img = [...avatar.querySelectorAll<HTMLImageElement>('img')].find((i) => !i.classList.contains('emoji') && /^https?:|^blob:/.test(i.src))
  if (img) return img.src
  const image = avatar.querySelector<SVGImageElement>('image')
  return image?.href.baseVal || image?.getAttribute('xlink:href') || ''
}

/*
 * MSN 7.5's conversation toolbar. Each button presses WhatsApp's own control (hidden in
 * the header or the composer); Messenger features WhatsApp lacks stay greyed out.
 */
const headerButton = (kind: 'voice' | 'video'): HTMLElement | null =>
  document.querySelector<HTMLElement>(`${SEL.header} [data-wm-header-btn="${kind}"]`) ??
  (kind === 'video' ? null : document.querySelector<HTMLElement>(`${SEL.header} [data-wm-header-btn="call"]`))

/**
 * A full press, like a real click: WhatsApp opens some menus on pointer events, not on
 * the click alone, and anchors them to the button, which therefore must keep its place.
 */
function press(el: HTMLElement): void {
  const r = el.getBoundingClientRect()
  const at = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 }
  el.dispatchEvent(new PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true, buttons: 1 }))
  el.dispatchEvent(new MouseEvent('mousedown', { ...at, buttons: 1 }))
  el.dispatchEvent(new PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }))
  el.dispatchEvent(new MouseEvent('mouseup', at))
  el.click()
}

/** WhatsApp's attach (+) button: tagged by markFooter, or the first plain button of the footer. */
function attachButton(): HTMLElement | null {
  const footer = document.querySelector<HTMLElement>(SEL.footer)
  if (!footer) return null
  return (
    footer.querySelector<HTMLElement>('[data-wm-footer-btn="attach"]') ??
    [...footer.querySelectorAll<HTMLElement>('button, [role="button"]')].find(
      (b) => !b.dataset.wmFooterBtn && !b.closest('[contenteditable]') && b.getBoundingClientRect().width > 0
    ) ??
    null
  )
}

/*
 * Enviar archivos, as in Messenger: a short menu, then straight to the file chooser.
 * WhatsApp only offers its own attach menu at the bottom of the chat; it is opened out
 * of sight and the file field of the chosen kind is pressed. The click on the menu
 * still counts as the user's, which the browser asks for before a file chooser opens.
 */
function filesMenu(anchor: HTMLElement): void {
  const r = anchor.getBoundingClientRect()
  localActions.clear()
  localActions.set(-1, () => void chooseFiles('document'))
  localActions.set(-2, () => void chooseFiles('media'))
  showMenu(
    [
      { id: -1, label: tr('Enviar un archivo…', 'Send a file…'), kind: 'normal', checked: false, enabled: true },
      { id: -2, label: tr('Enviar fotos o videos…', 'Send photos or videos…'), kind: 'normal', checked: false, enabled: true }
    ],
    r.left,
    r.bottom
  )
}

const MEDIA_ACCEPT = /image|video/i
const ATTACH_ITEM: Record<'document' | 'media', RegExp> = {
  document: /documento|document/i,
  media: /fotos|photos|im[aá]genes|images|media/i
}

function fileInput(kind: 'document' | 'media'): HTMLInputElement | null {
  const inputs = [...document.querySelectorAll<HTMLInputElement>('input[type="file"]')]
  return (
    inputs.find((i) => (kind === 'media' ? MEDIA_ACCEPT.test(i.accept) : !MEDIA_ACCEPT.test(i.accept) || i.accept.includes('*'))) ?? null
  )
}

/** WhatsApp's attach menu item of that kind, if the menu is open. */
function attachItem(kind: 'document' | 'media'): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>('[role="application"] li, [role="menu"] [role="menuitem"], ul li')].find(
      (el) =>
        !el.closest('#pane-side, [role="row"]') &&
        ATTACH_ITEM[kind].test(el.getAttribute('aria-label') ?? el.textContent ?? '') &&
        el.getBoundingClientRect().width > 0
    ) ?? null
  )
}
const attachMenuOpen = (): boolean => !!(attachItem('document') ?? attachItem('media'))

/*
 * After the file chooser: WhatsApp's attach menu may still be open behind it (always when
 * the choice was cancelled). It is closed before it is shown again, so it does not pop up
 * on its own. Only the menu: once files are picked WhatsApp shows its send preview
 * instead, and that one is left alone.
 */
async function closeAttachMenu(): Promise<void> {
  // Once per file chooser: a later timer must not close a menu the user opened.
  if (!html().dataset.wmAttaching) return
  await wait(300)
  for (let i = 0; i < 3 && attachMenuOpen(); i++) {
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }))
    await wait(120)
    if (attachMenuOpen()) {
      const attach = attachButton()
      if (attach) press(attach)
      await wait(150)
    }
  }
  delete html().dataset.wmAttaching
}

async function chooseFiles(kind: 'document' | 'media'): Promise<void> {
  const attach = attachButton()
  if (!attach) return notice(tr('Abre una conversación para enviar archivos.', 'Open a conversation to send files.'))
  // WhatsApp's menu is opened out of sight. It is not closed before the chooser returns:
  // the file field lives inside it.
  html().dataset.wmAttaching = '1'
  press(attach)
  for (let i = 0; i < 20; i++) {
    await wait(50)
    const input = fileInput(kind)
    const item = input ? null : attachItem(kind)
    if (!input && !item) continue
    window.addEventListener('focus', () => void closeAttachMenu(), { once: true })
    setTimeout(() => void closeAttachMenu(), 120_000)
    if (input) input.click()
    else if (item) press(item)
    return
  }
  // Neither the field nor the item turned up: WhatsApp's own menu stays on screen.
  delete html().dataset.wmAttaching
  notice(tr('Elige el tipo de archivo en el menú de WhatsApp.', 'Choose the kind of file in WhatsApp’s menu.'))
}

function runTool(tool: string, button?: HTMLElement): void {
  if (tool === 'files') {
    if (!attachButton()) return notice(tr('Abre una conversación para enviar archivos.', 'Open a conversation to send files.'))
    return filesMenu(button ?? part('wm-convo-tools') ?? document.body)
  }
  if (tool === 'voice' || tool === 'webcam') {
    // The webcam never falls back to a voice-call button: that would start a call the user
    // did not ask for. A generic "Call" button (WhatsApp's menu with voice and video) is fine.
    const button = tool === 'voice'
      ? headerButton('voice')
      : headerButton('video') ?? document.querySelector<HTMLElement>(`${SEL.header} [data-wm-header-btn="call"]`)
    if (button) return press(button)
    return notice(
      tool === 'voice'
        ? tr('WhatsApp no permite llamar desde esta conversación.', 'WhatsApp can’t call from this conversation.')
        : tr('WhatsApp no permite videollamadas desde esta conversación.', 'WhatsApp can’t make video calls from this conversation.')
    )
  }
  notice(tr('Esta función de Messenger no existe en WhatsApp.', 'This Messenger feature doesn’t exist in WhatsApp.'))
}

/** Tag the header's call buttons: the toolbar uses them, the skin hides the originals. */
function markHeader(): void {
  const header = document.querySelector<HTMLElement>(SEL.header)
  if (!header) return
  let voice = false
  let video = false
  for (const button of header.querySelectorAll<HTMLElement>('button, [role="button"]')) {
    const label = `${button.getAttribute('aria-label') ?? ''} ${button.getAttribute('title') ?? ''} ${[...button.querySelectorAll('svg title')].map((t) => t.textContent).join(' ')} ${button.querySelector('[data-icon]')?.getAttribute('data-icon') ?? ''}`
    const kind = ICON.video.test(label) ? 'video' : ICON.call.test(label) ? (ICON.voiceCall.test(label) ? 'voice' : 'call') : ''
    if (kind) {
      setData(button, 'wmHeaderBtn', kind)
      if (kind === 'video') video = true
      else voice = true
    } else if (button.dataset.wmHeaderBtn) delete button.dataset.wmHeaderBtn
  }
  const tools = part('wm-convo-tools')
  tools?.querySelector('[data-wm-tool="voice"]')?.setAttribute('aria-disabled', String(!voice && !video))
  tools?.querySelector('[data-wm-tool="webcam"]')?.setAttribute('aria-disabled', String(!video && !voice))
}

/*
 * The composer's own buttons (emoji, attach, send arrow, microphone) duplicate the MSN
 * toolbar and its Enviar button. While there is a text box they are tagged and hidden;
 * recording a voice note or selecting messages swaps the box out and they come back.
 * Hidden buttons are still clicked by the toolbar, so every function keeps working.
 */
const FOOTER_BUTTONS: [string, RegExp][] = [
  ['send', ICON.send],
  ['attach', ICON.attach],
  ['emoji', ICON.emoji],
  ['voice', ICON.voice]
]
function markFooter(): void {
  const footer = document.querySelector<HTMLElement>(SEL.footer)
  if (!footer) return
  setData(footer, 'wmComposing', composer() ? '1' : '0')
  for (const button of footer.querySelectorAll<HTMLElement>('button, [role="button"]')) {
    if (button.closest('[contenteditable]')) continue
    const label = `${button.getAttribute('aria-label') ?? ''} ${[...button.querySelectorAll('svg title')].map((t) => t.textContent).join(' ')} ${button.querySelector('[data-icon]')?.getAttribute('data-icon') ?? ''}`
    const kind = FOOTER_BUTTONS.find(([, re]) => re.test(label))?.[0]
    if (kind) setData(button, 'wmFooterBtn', kind)
    else if (button.dataset.wmFooterBtn) delete button.dataset.wmFooterBtn
  }
}

/* --------------------------------------------------------------- chat list */

let unreadByChat = new Map<string, number>()
let listSeeded = false
/** Chats the user silenced in WhatsApp: their messages get no sound and no alert. */
let mutedChats = new Set<string>()
const isMutedRow = (row: Element): boolean => !!row.querySelector(SEL.mutedMark) || hasIcon(row, ICON.muted)

function badgeCount(badge: Element): number {
  const n = parseInt(badge.getAttribute('aria-label') ?? badge.textContent ?? '', 10)
  return Number.isFinite(n) ? n : 1
}

/** A chat row's photo URL, for the desktop notification (local addition). */
function rowPicture(avatar: HTMLElement | null | undefined): string {
  const img = avatar && [...avatar.querySelectorAll<HTMLImageElement>('img')].find((i) => !i.classList.contains('emoji') && /^https?:|^blob:/.test(i.src))
  return img?.src ?? ''
}

function watchChatList(): void {
  const next = new Map<string, number>()
  const muted = new Set<string>()
  const seen = new Set<string>()
  for (const row of document.querySelectorAll<HTMLElement>(SEL.listRows)) {
    const name = row.querySelector(SEL.listTitle)?.getAttribute('title') ?? ''
    const silenced = !!name && isMutedRow(row)
    seen.add(name)
    if (silenced) muted.add(name)
    const cell = row.querySelector<HTMLElement>(SEL.listCell)
    const avatar = cell?.firstElementChild?.firstElementChild as HTMLElement | null | undefined
    if (avatar) {
      setData(avatar, 'wmRole', 'avatar')
      setData(row, 'wmRow', hasIcon(avatar, ICON.group) ? 'group' : 'chat')
    }
    const badge = row.querySelector(SEL.unreadBadge)
    setData(row, 'wmUnread', badge ? '1' : '0')
    // With only pictures showing (small window), the name comes up on hover.
    const tip = html().dataset.wmNarrow === '1' ? name : ''
    if (row.title !== tip) row.title = tip
    if (!badge || !name) continue
    const count = badgeCount(badge)
    next.set(name, count)
    if (listSeeded && !silenced && count > (unreadByChat.get(name) ?? 0)) {
      const status = row.querySelector(SEL.listPreview)
      const preview = (status?.getAttribute('title') || status?.textContent || '').trim()
      const nudge = new RegExp(`(^|:\\s*)\\*?${NUDGE_TEXT}\\*?$`).test(preview)
      if (nudge) ipcRenderer.send('wa:nudge-received', { name, chat: name, picture: rowPicture(avatar) })
      else ipcRenderer.send('wa:incoming', { name, chat: name, preview: summarize(status?.parentElement ?? status, preview), openChat: name === currentChat, picture: rowPicture(avatar) })
    }
  }
  unreadByChat = next
  // The list is virtualized: a silenced chat scrolled out of view stays silenced.
  for (const name of mutedChats) if (!seen.has(name)) muted.add(name)
  mutedChats = muted
  listSeeded = true
}

/*
 * What a notification says: the text, or, for what has none, a short name of what it is
 * ("🎤 Mensaje de voz", "✨ Sticker", "📷 Foto" + caption). WhatsApp marks each kind with
 * an icon (data-icon or an svg title); the delivery ticks and clocks are not kinds.
 */
const newMessage = (): string => tr('Nuevo mensaje', 'New message')
/** [icon name, Spanish, English]; the first three keep the caption that comes with them. */
const MEDIA: [RegExp, string, string][] = [
  [/call/i, '📞 Llamada', '📞 Call'],
  [/ptt|audio|mic/i, '🎤 Mensaje de voz', '🎤 Voice message'],
  [/sticker/i, '✨ Sticker', '✨ Sticker'],
  [/gif/i, '🎞️ GIF', '🎞️ GIF'],
  [/video/i, '🎬 Video', '🎬 Video'],
  [/image|camera|photo/i, '📷 Foto', '📷 Photo'],
  [/document|\bdoc|file/i, '📄 Documento', '📄 Document'],
  [/location/i, '📍 Ubicación', '📍 Location'],
  [/vcard|contact/i, '👤 Contacto', '👤 Contact'],
  [/poll/i, '📊 Encuesta', '📊 Poll']
]
const KEEPS_CAPTION = new Set(['📷 Foto', '🎬 Video', '📄 Documento'])
const NOT_A_KIND_WORDS = /check|ack|time|clock|muted|chevron|down|tail|forward|unread|star|pinned|reply|context|menu/gi
const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function summarize(el: Element | null | undefined, raw: string): string {
  const marks = el
    ? [...el.querySelectorAll('[data-icon], [data-testid], svg title')]
        .filter((n) => !n.closest(SEL.quotedMessage))
        .map((n) => n.getAttribute('data-icon') ?? (n.tagName.toLowerCase() === 'title' ? n.textContent : n.getAttribute('data-testid')) ?? '')
        // Drop only the words that are not kinds: an unheard voice note's mic can carry
        // "unread" in its icon name, and dropping the whole mark lost the voice note.
        .map((m) => m.replace(NOT_A_KIND_WORDS, ''))
        .filter((m) => /[a-z]/i.test(m))
    : []
  const kind = MEDIA.find(([re]) => marks.some((m) => re.test(m)))
  const text = raw.replace(/\s+/g, ' ').trim()
  if (!kind) return text.slice(0, 120) || newMessage()
  const media = tr(kind[1], kind[2])
  // Groups put the author first ("Ana: …"); a voice note's preview is just its length.
  const author = /^([^:\d][^:]{0,39}):\s*/.exec(text)?.[0] ?? ''
  const rest = text.slice(author.length).replace(/^\d{1,2}:\d{2}$/, '').trim()
  const caption = KEEPS_CAPTION.has(kind[1]) && rest && !/^(photo|foto|video|vídeo|document|documento|gif|sticker)$/i.test(rest) ? ` ${rest}` : ''
  return `${author}${media}${caption}`.slice(0, 120)
}

/** The chat list's line for a chat, summarized. */
function listSummary(name: string): string {
  for (const row of document.querySelectorAll<HTMLElement>(SEL.listRows)) {
    if (row.querySelector(SEL.listTitle)?.getAttribute('title') !== name) continue
    const status = row.querySelector(SEL.listPreview)
    if (!status) return ''
    return summarize(status.parentElement ?? status, (status.getAttribute('title') || status.textContent || '').trim())
  }
  return ''
}

/* ------------------------------------------------------------------- winks */

/** Message text with emoji restored: WhatsApp draws them as images carrying the character. */
function plainText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? ''
  if (!(node instanceof HTMLElement)) return ''
  if (node.matches(SEL.messageMeta) || node.matches(SEL.author)) return ''
  if (node instanceof HTMLImageElement) return node.dataset.plainText ?? node.alt
  if (!node.childNodes.length) return node.dataset.plainText ?? ''
  return [...node.childNodes].map(plainText).join('')
}

/** A message that is just one of the wink emoji plays big over the conversation, like MSN 7's winks. */
function playWink(wink: Wink): void {
  if (!overlay || !settings?.winks || skin() === 'off') return
  part('wm-wink')?.remove()
  const stage = document.createElement('div')
  stage.id = 'wm-wink'
  stage.dataset.anim = wink.anim
  stage.setAttribute('aria-hidden', 'true')
  const glyph = document.createElement('span')
  glyph.textContent = wink.emoji
  stage.appendChild(glyph)
  overlay.appendChild(stage)
  setTimeout(() => stage.remove(), 3000)
}

let lastWink = 0
async function sendWink(id: string): Promise<void> {
  const wink = WINKS.find((w) => w.id === id)
  if (!wink) return
  const box = composer()
  if (!box) return notice(tr('Abre una conversación para enviar un guiño.', 'Open a conversation to send a wink.'))
  if (Date.now() - lastWink < 2000) return
  if ((box.textContent ?? '').trim() || box.querySelector('img')) {
    return notice(tr('Envía o borra lo que estás escribiendo antes del guiño.', 'Send or clear what you are typing first.'))
  }
  lastWink = Date.now()
  box.focus()
  document.execCommand('insertText', false, wink.emoji)
  await wait(150)
  pressSend()
}

/* ------------------------------------------------------------------- nudge */

let lastNudge = 0
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
const composer = (): HTMLElement | null => document.querySelector<HTMLElement>(SEL.composer)

/** Click WhatsApp's own send button (only shown while there is text). */
function pressSend(): void {
  const box = composer()
  if (!box) return
  if (document.activeElement !== box) box.focus()
  const footer = document.querySelector(SEL.footer)
  const send =
    buttonWithIcon(footer, ICON.send) ??
    footer?.querySelector<HTMLElement>('button[aria-label="Send"], button[aria-label="Enviar"], button[aria-label="Enviar mensaje"]') ??
    null
  if (send) send.click()
  else if ((box.textContent ?? '').trim()) {
    box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }))
  }
}

/**
 * Start a voice note with WhatsApp's own microphone, hidden behind the MSN toolbar.
 * WhatsApp only offers it while the text box is empty (the send arrow takes its place).
 */
function recordVoiceNote(): void {
  const box = composer()
  if (!box) return notice(tr('Abre una conversación para grabar un audio.', 'Open a conversation to record a voice message.'))
  const footer = document.querySelector(SEL.footer)
  const mic = footer?.querySelector<HTMLElement>('[data-wm-footer-btn="voice"]') ?? buttonWithIcon(footer ?? null, ICON.voice)
  if (mic) return press(mic)
  notice(
    (box.textContent ?? '').trim()
      ? tr('Envía o borra el texto para grabar un audio.', 'Send or clear the text to record a voice message.')
      : tr('WhatsApp no permite grabar audios en esta conversación.', 'WhatsApp can’t record voice messages in this conversation.')
  )
}

async function sendNudge(): Promise<void> {
  const box = composer()
  if (!box) return notice(tr('Abre una conversación para enviar un zumbido.', 'Open a conversation to send a nudge.'))
  if (Date.now() - lastNudge < NUDGE_COOLDOWN_MS) {
    return notice(tr('No puedes enviar zumbidos con tanta frecuencia.', 'You cannot send nudges so often.'))
  }
  if ((box.textContent ?? '').trim()) return notice(tr('Envía o borra lo que estás escribiendo antes del zumbido.', 'Send or clear what you are typing first.'))
  lastNudge = Date.now()
  box.focus()
  document.execCommand('insertText', false, `*${NUDGE_TEXT}*`)
  await wait(150)
  pressSend()
  notice(tr('Enviaste un zumbido.', 'You have sent a nudge.'))
  ipcRenderer.send('wa:nudge-sent')
}

function focusSearch(): void {
  if (html().dataset.wmNarrow === '1') {
    listOpen = true
    placeOverlay()
  }
  const box = first<HTMLElement>(SEL.searchBox)
  if (!box) return notice(tr('No encontré el buscador de WhatsApp.', 'WhatsApp’s search box was not found.'))
  box.scrollIntoView({ block: 'nearest' })
  press(box)
  box.focus()
}

const editField = (event: Event): HTMLElement | null =>
  (event.target as HTMLElement | null)?.closest?.<HTMLElement>('#wm-root [data-wm-edit]') ?? null

/**
 * Editing the local nick/personal message must not reach WhatsApp: its own listeners
 * would otherwise move focus to the composer, send, or run shortcuts like Ctrl+G.
 * Registered on window in the capture phase so it runs before any of them.
 */
function guardEditKeys(event: KeyboardEvent): void {
  const field = editField(event)
  if (!field) return
  event.stopImmediatePropagation()
  if (event.type !== 'keydown' || !settings) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'g') event.preventDefault()
  else if (event.key === 'Enter') {
    event.preventDefault()
    field.blur()
  } else if (event.key === 'Escape') {
    event.preventDefault()
    field.textContent = String(settings[field.dataset.wmEdit as keyof Settings] ?? '')
    field.blur()
  }
}
for (const type of ['keydown', 'keypress', 'keyup'] as const) window.addEventListener(type, guardEditKeys, true)
window.addEventListener(
  'paste',
  (event) => {
    if (!editField(event)) return
    // Single-line plain text only.
    event.stopImmediatePropagation()
    event.preventDefault()
    document.execCommand('insertText', false, (event.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' '))
  },
  true
)

window.addEventListener(
  'keydown',
  (event) => {
    if (event.ctrlKey && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'g') {
      event.preventDefault()
      event.stopPropagation()
      void sendNudge()
    }
  },
  true
)

/*
 * Sound stickers (local addition): on the phone a tap on the sticker plays it, but
 * WhatsApp Web only plays it from a small speaker button beside it. A click on a
 * sticker in a chat presses that button, so it behaves like the phone.
 */
window.addEventListener(
  'click',
  (event) => {
    const target = event.target as Element | null
    const sticker = target?.closest?.('#main [data-testid="sticker-container"]')
    if (!sticker) return
    const button = sticker
      .closest('[data-testid="msg-container"]')
      ?.querySelector<HTMLButtonElement>('[data-testid="sound-sticker-button"]')
    if (!button || button.contains(target)) return
    event.preventDefault()
    event.stopPropagation()
    button.click()
  },
  true
)

/*
 * The contact list's footer (Buscar un contacto, Personaliza tu Messenger) shares its
 * container with WhatsApp's own layers, and an invisible one (notices, toasts) can sit
 * over the bottom of the window and take the click. A click that lands there, on the
 * footer's area but outside WhatsApp's panes and dialogs, goes to the footer button
 * under the pointer instead.
 */
const WA_SURFACES = '#side, #main, [data-testid^="drawer-"], [role="dialog"], [role="application"], [data-animate-modal-popup], .wm-menu'
// Anything WhatsApp means to be clicked keeps its click, wherever it sits: the drawers
// (new group, new chat, settings...) cover the footer and have buttons right over it.
const WA_CLICKABLE = 'button, a, input, textarea, select, label, [contenteditable="true"], [tabindex], [role="button"], [role="checkbox"], [role="option"], [role="listitem"], [role="row"], [role="link"], [role="menuitem"], [role="tab"]'
window.addEventListener(
  'click',
  (event) => {
    const footer = part('wm-side-footer')
    const target = event.target as Element | null
    if (!footer || !overlay?.classList.contains('wm-sidebar') || !target || footer.contains(target)) return
    if (target.closest?.(WA_SURFACES) || target.closest?.(WA_CLICKABLE)) return
    const hit = [...footer.querySelectorAll<HTMLElement>('[data-wm-action], [data-wm-menu]')].find((el) => {
      const r = el.getBoundingClientRect()
      return event.clientX >= r.left && event.clientX < r.right && event.clientY >= r.top && event.clientY < r.bottom
    })
    if (!hit) return
    event.preventDefault()
    event.stopPropagation()
    hit.click()
  },
  true
)

/*
 * WhatsApp opens its menus (right click on a chat, the ⋮ and ▾ menus) where they were
 * asked for, and in a short window a long one runs past the bottom: the last options are
 * out of reach. Each menu is moved up until it fits, and one taller than the window
 * scrolls instead. Measured on the next frame, once WhatsApp has placed it.
 */
const MENU_MARGIN = 6
const MENU_ITEM = '[role="menuitem"], [data-animate-dropdown-item], [role="application"] li'
/** WhatsApp's open menus: whatever holds their items (not the skin's own menus). */
function openMenus(): HTMLElement[] {
  const menus = new Set<HTMLElement>()
  for (const item of document.querySelectorAll<HTMLElement>(MENU_ITEM)) {
    // The chat menu is drawn inside the list (#pane-side), but never inside a row.
    if (item.closest('.wm-menu, #wm-root, [role="row"]')) continue
    const menu = item.closest<HTMLElement>('[role="application"], [role="menu"]') ?? item.parentElement?.parentElement
    // A floating layer of its own, never a pane that happens to hold a list.
    if (!menu || menu === document.body || menu.querySelector('#side, #main, #pane-side, [role="row"]')) continue
    const floating = (el: Element | null): boolean => !!el && /absolute|fixed/.test(getComputedStyle(el).position)
    if (menu.matches('[role="menu"]') || floating(menu) || floating(menu.parentElement) || floating(menu.parentElement?.parentElement ?? null)) menus.add(menu)
  }
  return [...menus]
}
/*
 * The menu is moved with margin-top, which WhatsApp never sets: its own top/transform
 * (set and reset while it animates) are left alone, and the shift survives them.
 */
function keepMenuOnScreen(menu: HTMLElement): void {
  if (!menu.isConnected || html().dataset.wmAttaching === '1') return
  // Inside the zoomed list (MSN) its own pixels are smaller than the window's: lengths set
  // on it are divided by that zoom, lengths measured on screen are not.
  const zoom = (menu as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1
  const room = window.innerHeight - 2 * MENU_MARGIN
  if (menu.scrollHeight * zoom > room + 1) {
    menu.style.setProperty('max-height', `${room / zoom}px`, 'important')
    menu.style.setProperty('overflow-y', 'auto', 'important')
  }
  const shift = (parseFloat(menu.style.marginTop) || 0) * zoom
  // offsetHeight ignores the opening animation's scale; the top edge is where it ends up.
  const top = menu.getBoundingClientRect().top - shift
  const bottom = top + Math.min(menu.offsetHeight * zoom, room)
  const wanted = bottom > window.innerHeight - MENU_MARGIN ? -Math.min(bottom - (window.innerHeight - MENU_MARGIN), top - MENU_MARGIN) : 0
  if (Math.abs(wanted - shift) < 1) return
  if (wanted) menu.style.setProperty('margin-top', `${wanted / zoom}px`, 'important')
  else menu.style.removeProperty('margin-top')
}
let menuCheck = false
function checkMenus(): void {
  if (menuCheck) return
  menuCheck = true
  requestAnimationFrame(() => {
    menuCheck = false
    openMenus().forEach(keepMenuOnScreen)
  })
}
window.addEventListener('DOMContentLoaded', () => {
  new MutationObserver(checkMenus).observe(document.body, { childList: true, subtree: true })
  window.addEventListener('resize', checkMenus)
  // The opening animation can still be settling on the first frame.
  window.addEventListener('contextmenu', () => [120, 300].forEach((ms) => setTimeout(checkMenus, ms)), true)
  window.addEventListener('click', () => [120, 300].forEach((ms) => setTimeout(checkMenus, ms)), true)
})

/*
 * Ctrl+Shift+D: a description of what sits under each skin button and which search
 * boxes WhatsApp has, written to diag.json in the app's folder. Only the page's
 * structure (tags, ids, data-testid, roles, aria labels of controls) is recorded,
 * never message text, names or pictures.
 */
function describe(el: Element): string {
  const attr = (name: string): string => (el.getAttribute(name) ? `[${name}="${el.getAttribute(name)?.slice(0, 40)}"]` : '')
  const style = getComputedStyle(el)
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${attr('data-testid')}${attr('role')}${attr('data-icon')} z=${style.zIndex} pe=${style.pointerEvents}`
}
function depth(el: Element, root: Element): number {
  let n = 0
  for (let p = el.parentElement; p && p !== root; p = p.parentElement) n++
  return n
}
function diagnose(): void {
  const probe = (el: Element | null): unknown => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    return { rect: [r.left, r.top, r.width, r.height].map(Math.round), stack: document.elementsFromPoint(x, y).slice(0, 6).map(describe) }
  }
  const buttons: Record<string, unknown> = {}
  overlay?.querySelectorAll<HTMLElement>('[data-wm-action], [data-wm-menu], [data-wm-tool], #wm-send').forEach((el) => {
    buttons[el.dataset.wmAction ?? el.dataset.wmMenu ?? el.dataset.wmTool ?? el.id] = probe(el)
  })
  const fields = [...document.querySelectorAll('#side input, #side [contenteditable="true"], #side [role="textbox"], #side [role="searchbox"]')].map(
    (el) => `${describe(el)} aria-label="${el.getAttribute('aria-label') ?? ''}" placeholder="${el.getAttribute('placeholder') ?? ''}"`
  )
  const footer = document.querySelector(SEL.footer)
  const footerButtons = footer
    ? [...footer.querySelectorAll('button, [role="button"]')].map((b) => `${describe(b)} wm=${(b as HTMLElement).dataset.wmFooterBtn ?? ''} label="${b.getAttribute('aria-label') ?? ''}"`)
    : []
  const fileInputs = [...document.querySelectorAll('input[type="file"]')].map((i) => `accept="${i.getAttribute('accept') ?? ''}" multiple=${(i as HTMLInputElement).multiple}`)
  const layers = [...overlayHost().children].map(describe)
  // Icon names on each visible chat row (no chat names or texts), to check how WhatsApp
  // marks silenced chats and unread badges.
  const rowIcons = [...document.querySelectorAll(SEL.listRows)].slice(0, 30).map((row) => ({
    muted: isMutedRow(row),
    unread: !!row.querySelector(SEL.unreadBadge),
    icons: [...row.querySelectorAll('[data-icon], [data-testid], svg title')]
      .map((n) => n.getAttribute('data-icon') ?? (n.tagName.toLowerCase() === 'title' ? `title:${n.textContent}` : `testid:${n.getAttribute('data-testid')}`))
      .filter((m) => !/cell-frame-title|last-msg-status/.test(m))
  }))
  // WhatsApp's "jump to newest messages" button: what it is and what sits on top of it.
  const DOWN = /down|scroll|bajar|abajo|desplaz|unread|no le[ií]d/i
  const scrollDown = [...document.querySelectorAll('#main button, #main [role="button"]')]
    .filter((b) => DOWN.test(b.getAttribute('aria-label') ?? '') || [...b.querySelectorAll('[data-icon], svg title')].some((n) => DOWN.test(n.getAttribute('data-icon') ?? n.textContent ?? '')))
    .map((b) => ({ el: describe(b), label: b.getAttribute('aria-label') ?? '', icons: [...b.querySelectorAll('[data-icon], svg title')].map((n) => n.getAttribute('data-icon') ?? `title:${n.textContent}`), at: probe(b) }))
  const panel = messagesPanel()
  const mainButtons = [...document.querySelectorAll('#main button, #main [role="button"]')]
    .filter((b) => !b.closest('[data-id], header, footer'))
    .map((b) => ({ el: describe(b), label: b.getAttribute('aria-label') ?? '', icons: [...b.querySelectorAll('[data-icon], svg title')].map((n) => n.getAttribute('data-icon') ?? `title:${n.textContent}`), at: probe(b) }))
  const scroll = panel ? { byTestId: !!document.querySelector(MESSAGES_PANEL), el: describe(panel), top: Math.round(panel.scrollTop), height: panel.scrollHeight, client: panel.clientHeight } : null
  // Where each visible message sits: the boxes from its row down to the bubble, with their
  // left edge and left padding/margin (no texts), to see who indents the messages.
  const mainLeft = document.querySelector(SEL.main)?.getBoundingClientRect().left ?? 0
  const messageBoxes = [...document.querySelectorAll<HTMLElement>(`${SEL.rows}:has(${SEL.bubble})`)].slice(-8).map((row) => {
    const bubble = row.querySelector(SEL.bubble)
    const chain: Element[] = []
    for (let el: Element | null = bubble; el && el !== row.parentElement; el = el.parentElement) chain.unshift(el)
    return chain.map((el) => {
      const s = getComputedStyle(el)
      return `${describe(el)} cls="${el.className && typeof el.className === 'string' ? el.className.slice(0, 60) : ''}" x=${Math.round(el.getBoundingClientRect().left - mainLeft)} pl=${s.paddingLeft} ml=${s.marginLeft} w=${Math.round(el.getBoundingClientRect().width)}`
    })
  })
  // The composer row: every box from the footer down to the text box and its buttons,
  // with position and spacing (no texts), to see what leaves room between them.
  const footerBoxes = footer
    ? [...footer.querySelectorAll('*')]
        .filter((el) => !el.closest('svg') && !el.closest('[contenteditable] *') && el.getBoundingClientRect().height > 0)
        .slice(0, 60)
        .map((el) => {
          const r = el.getBoundingClientRect()
          const s = getComputedStyle(el)
          return `${'  '.repeat(Math.min(12, depth(el, footer)))}${describe(el)} wm=${(el as HTMLElement).dataset.wmFooterBtn ?? ''} x=${Math.round(r.left - mainLeft)} w=${Math.round(r.width)} p=${s.padding} m=${s.margin} gap=${s.gap} vis=${s.visibility}`
        })
    : []
  // The page's big boxes (at least 40 px both ways), from #app down: how WhatsApp lays out
  // the list, the icon rail and the chat at this window size. No texts.
  const layout: string[] = []
  const app = document.getElementById('app')
  const walk = (el: Element, level: number): void => {
    if (level > 14 || layout.length > 220) return
    for (const child of el.children) {
      if (child.closest('svg') || child.closest('#pane-side [role="row"]') || child.closest('[data-id]')) continue
      const r = child.getBoundingClientRect()
      if (r.width < 40 || r.height < 40) continue
      const st = getComputedStyle(child)
      const marks = Object.entries((child as HTMLElement).dataset ?? {}).filter(([k]) => k.startsWith('wm')).map(([k, v]) => `${k}=${v}`).join(',')
      layout.push(`${'  '.repeat(level)}${describe(child)} [${[r.left, r.top, r.width, r.height].map(Math.round).join(',')}] ${st.display}${st.position !== 'static' ? ' ' + st.position : ''} flex=${st.flex} gtc=${st.display.includes('grid') ? st.gridTemplateColumns : ''} minw=${st.minWidth} ov=${st.overflow} ${marks}`)
      walk(child, level + 1)
    }
  }
  if (app) walk(app, 0)
  // Thin, tall boxes or borders (a stray line across the window): what draws them.
  const thinLines: string[] = []
  for (const el of document.querySelectorAll('#app *')) {
    if (thinLines.length > 30 || el.closest('svg')) continue
    const r = el.getBoundingClientRect()
    if (r.height < 200) continue
    const st = getComputedStyle(el)
    const edges = ['Left', 'Right'].filter((side) => parseFloat(st.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && st.getPropertyValue(`border-${side.toLowerCase()}-style`) !== 'none')
    if (r.width <= 3 || edges.length) thinLines.push(`${describe(el)} [${[r.left, r.top, r.width, r.height].map(Math.round).join(',')}] borders=${edges.join('+')} color=${st.borderRightColor} bg=${st.backgroundColor} ${Object.entries((el as HTMLElement).dataset ?? {}).filter(([k]) => k.startsWith('wm')).map(([k, v]) => `${k}=${v}`).join(',')}`)
  }
  const overlayParts = overlay ? [...overlay.querySelectorAll(':scope > *')].map((el) => {
    const r = el.getBoundingClientRect()
    return `${describe(el)} [${[r.left, r.top, r.width, r.height].map(Math.round).join(',')}] display=${getComputedStyle(el).display}`
  }) : []
  ipcRenderer.send('wa:diag', { at: new Date().toISOString(), state, skin: skin(), buttons, fields, footerButtons, fileInputs, layers, rowIcons, scrollDown, scroll, mainButtons, messageBoxes, footerBoxes, layout, overlayParts, thinLines, width: window.innerWidth, height: window.innerHeight, narrow: html().dataset.wmNarrow, lang: html().getAttribute('lang'), browserLang: navigator.language })
  notice(tr('Diagnóstico guardado.', 'Diagnostics saved.'))
}
window.addEventListener(
  'keydown',
  (event) => {
    if (event.ctrlKey && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'd') {
      event.preventDefault()
      event.stopPropagation()
      diagnose()
    }
  },
  true
)

/* ------------------------------------------------------------------- login */

/** On the QR screen, tag WhatsApp's own branding and the "download the app" card so the skin can hide them. */
function markLogin(): void {
  for (const selector of SEL.loginBranding) {
    document.querySelectorAll<HTMLElement>(selector).forEach((el) => setData(el, 'wmHide', '1'))
  }
  const qr = document.querySelector(SEL.qrBox)
  const download = document.querySelector(SEL.downloadCard)
  if (!qr || !download) return
  let card: HTMLElement | null = download as HTMLElement
  while (card?.parentElement && !card.parentElement.contains(qr)) card = card.parentElement
  if (card && !card.contains(qr)) setData(card, 'wmHide', '1')
  let box: HTMLElement | null = qr as HTMLElement
  while (box?.parentElement && !box.parentElement.contains(download)) box = box.parentElement
  if (box) setData(box, 'wmRole', 'login-card')
}

/* -------------------------------------------------------------------- loop */

function detectState(): WaState {
  if (document.querySelector(SEL.ready)) return 'ready'
  if (document.querySelector(SEL.login)) return 'login'
  return 'loading'
}

/*
 * WhatsApp's language, as its page declares it (<html lang>), or the browser's until it
 * does. The main process keeps it in the settings and the whole app follows it.
 */
let reportedLang = ''
function reportLang(): void {
  const code = html().getAttribute('lang') || navigator.language
  if (code === reportedLang) return
  reportedLang = code
  ipcRenderer.send('wa:lang', code)
}

function tick(): void {
  if (!document.body) return
  applySkin()
  if (!overlay || !overlay.isConnected) buildOverlay()
  const host = overlayHost()
  if (overlay && overlay.parentElement !== host && !overlay.contains(document.activeElement)) host.appendChild(overlay)
  const next = detectState()
  if (next !== state) {
    state = next
    html().dataset.wmState = next
    ipcRenderer.send('wa:state', next)
    if (next !== 'ready') listSeeded = false
  }
  if (state !== 'loading') reportLang()
  if (state === 'login') markLogin()
  if (state === 'ready') {
    syncSidebar()
    syncProfilePicture()
    updateConversation()
    markFooter()
    markHeader()
    watchChatList()
  }
  placeOverlay()
}

/*
 * Work only follows real changes, at most every 150 ms (typing, scrolling and WhatsApp's
 * own animations change the DOM many times a second). The slow interval is a safety net
 * for anything an observer misses; it used to run every 700 ms, idle or not.
 */
const MIN_TICK_GAP_MS = 150

/** True when a mutation added, inside the open chat, a message bubble the skin hasn't marked yet. */
function addsUnmarkedMessage(mutation: MutationRecord): boolean {
  if (!(mutation.target instanceof HTMLElement) || !mutation.target.closest(SEL.main)) return false
  for (const node of mutation.addedNodes) {
    if (!(node instanceof HTMLElement)) continue
    const bubble = node.matches(SEL.bubble) ? node : node.querySelector(SEL.bubble)
    if (bubble && !bubble.closest('[data-wm-msg]')) return true
  }
  return false
}
let scheduled = false
let lastTick = 0
const schedule = (): void => {
  if (scheduled) return
  scheduled = true
  const run = (): void => {
    scheduled = false
    lastTick = Date.now()
    tick()
  }
  // Plain timers, not requestAnimationFrame: the view is hidden while WhatsApp loads, and
  // a hidden view gets no animation frames, so the "ready" state would never be noticed.
  setTimeout(run, Math.max(0, MIN_TICK_GAP_MS - (Date.now() - lastTick)))
}

window.addEventListener('DOMContentLoaded', () => {
  layoutObserver = new ResizeObserver(schedule)
  ipcRenderer.send('wa:hello')
  tick()
  new MutationObserver((mutations) => {
    // A message just drawn by WhatsApp (yours, the moment you hit Enviar) must get the
    // skin's marks before the browser paints it, or it shows for a frame as a WhatsApp
    // bubble on the right. Observer callbacks run before paint; the throttled tick doesn't.
    if (state === 'ready' && currentChat && mutations.some(addsUnmarkedMessage)) updateConversation()
    schedule()
  }).observe(document.body, { childList: true, subtree: true })
  window.addEventListener('resize', schedule)
  setInterval(() => {
    if (Date.now() - lastTick > 1500) {
      lastTick = Date.now()
      tick()
    }
  }, 2000)
})
