import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  screen,
  shell,
  Tray,
  WebContentsView,
  type MenuItemConstructorOptions
} from 'electron'
import type { DialogRequest, MenuId, Rect, Settings, SkinId, SkinMenuItem, SoundId, WaState } from '@shared/types'
import { CHAT_FONTS, SOUND_IDS, ICQ_STATUSES, MSN_STATUSES, icqStatusLabel, msnStatusLabel, type ChatFont } from '@shared/types'
import { langOf, translator } from '@shared/i18n'
import { WINKS } from '@shared/winks'
import winksCss from '@wa/css/winks.css?raw'
import backgroundsCss from '@wa/css/backgrounds.css?raw'
import baseCss from '@wa/css/base.css?raw'
import chromeCss from '@wa/css/chrome.css?raw'
import msnCss from '@wa/css/msn.css?raw'
import msnDarkCss from '@wa/css/msn-dark.css?raw'
import msnPhotosCss from '@wa/css/msn-photos.css?raw'
import msn75Css from '@wa/css/msn-75.css?raw'
import icqDarkCss from '@wa/css/icq-dark.css?raw'
import icqCss from '@wa/css/icq.css?raw'
import { iconCssVars } from '@shared/icons'
import { backgroundsDir, ensureSoundsDir, soundsDir, store } from './store'
import { showToast } from './toast'

const WHATSAPP_URL = 'https://web.whatsapp.com/'
/** WhatsApp only serves browsers it knows, so the view introduces itself as plain Chrome on this OS. */
const UA_PLATFORM: Record<string, string> = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64'
}
const CHROME_UA = `Mozilla/5.0 (${UA_PLATFORM[process.platform] ?? UA_PLATFORM.linux}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`

/** Original MSN/ICQ sounds shipped with the app (extraResources in the installer). */
const bundledSoundsDir = (): string =>
  app.isPackaged ? join(process.resourcesPath, 'sounds') : join(app.getAppPath(), 'resources', 'sounds')
const bundledFontsDir = (): string =>
  app.isPackaged ? join(process.resourcesPath, 'fonts') : join(app.getAppPath(), 'resources', 'fonts')

/**
 * Wine's free Tahoma, embedded in the CSS injected into WhatsApp (its page cannot load
 * local files). Without it Linux renders every skin in Liberation Sans. A real Tahoma wins.
 */
let fontFaces: string | undefined
function fontCss(): string {
  if (fontFaces !== undefined) return fontFaces
  const face = (file: string, weight: number, local: string): string => {
    const path = join(bundledFontsDir(), file)
    if (!existsSync(path)) return ''
    const data = readFileSync(path).toString('base64')
    return `@font-face{font-family:'Tahoma';font-weight:${weight};src:${local},url(data:font/ttf;base64,${data}) format('truetype');}`
  }
  fontFaces = face('tahoma.ttf', 400, "local('Tahoma')") + face('tahomabd.ttf', 700, "local('Tahoma Bold'),local('Tahoma-Bold')")
  return fontFaces
}

/** App icon for the tray until the shell sends its skin-specific one (Linux hides empty trays). */
const appIcon = (): string => (app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(app.getAppPath(), 'build', 'icon.png'))

let win: BrowserWindow | undefined
/** Set when the user really quits; otherwise closing the window only hides it. */
let quitting = false
const quit = (): void => {
  quitting = true
  app.quit()
}
let wa: WebContentsView | undefined
let tray: Tray | undefined
let waState: WaState = 'loading'
let waVisible = true
let contentRect: Rect = { x: 0, y: 0, width: 0, height: 0 }

const settings = (): Settings => store.get()

const sendShell = (channel: string, ...args: unknown[]): void => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args)
}
const sendWa = (channel: string, ...args: unknown[]): void => {
  if (wa && !wa.webContents.isDestroyed()) wa.webContents.send(channel, ...args)
}

function updateSettings(patch: Partial<Settings>): void {
  const next = store.update(patch)
  applyTheme(next)
  applyZoom()
  sendShell('settings', next)
  sendWa('wa:settings', next)
  if (win) {
    win.setAlwaysOnTop(next.alwaysOnTop)
    win.setTitle(windowTitle(next.skin))
    win.setBackgroundColor(background(next))
  }
  refreshTray()
}

/** The retro skins are drawn over WhatsApp's light theme; the original skin follows Windows. */
const isDark = ({ skin, msnDark, icqDark }: Settings): boolean => (skin === 'msn' && msnDark) || (skin === 'icq' && icqDark)
const applyTheme = (s: Settings): void => {
  nativeTheme.themeSource = s.skin === 'off' ? 'system' : isDark(s) ? 'dark' : 'light'
}

/** One size for every skin: 115 %, legible on a 1080p screen. */
const ZOOM: Record<SkinId, number> = { msn: 1.15, icq: 1.15, off: 1.15 }
const applyZoom = (): void => wa?.webContents.setZoomFactor(ZOOM[settings().skin])

const BACKGROUND: Record<SkinId, string> = { msn: '#dbe8f8', icq: '#c0c0c0', off: '#111b21' }
const DARK_BACKGROUND: Record<SkinId, string> = { msn: '#0f1522', icq: '#2b2b2b', off: '#111b21' }
const background = (s: Settings): string => (isDark(s) ? DARK_BACKGROUND : BACKGROUND)[s.skin]
const windowTitle = (skin: SkinId): string => (skin === 'msn' ? 'MSN Messenger' : skin === 'icq' ? 'ICQ' : 'WhatsApp')

/* ----------------------------------------------------------- the WhatsApp view */

/** Offset of the WhatsApp view while it shakes inside the window. */
let viewShake: [number, number] = [0, 0]

function placeView(): void {
  if (!wa) return
  const show = waVisible && waState !== 'loading'
  wa.setVisible(show)
  wa.setBounds({
    x: Math.round(contentRect.x + viewShake[0]),
    y: Math.round(contentRect.y + viewShake[1]),
    width: Math.max(0, Math.round(contentRect.width)),
    height: Math.max(0, Math.round(contentRect.height))
  })
}

function createWhatsAppView(window: BrowserWindow): WebContentsView {
  const view = new WebContentsView({
    webPreferences: {
      partition: 'persist:whatsapp',
      preload: join(__dirname, '../preload/whatsapp.js'),
      contextIsolation: true,
      sandbox: false,
      spellcheck: true
    }
  })
  view.setBackgroundColor('#00000000')
  const contents = view.webContents
  contents.setUserAgent(CHROME_UA)
  contents.session.setUserAgent(CHROME_UA)

  const injectCss = (): void => {
    void contents.insertCSS(`${fontCss()}\n${iconCssVars()}\n${baseCss}\n${chromeCss}\n${msnCss}\n${msnDarkCss}\n${msnPhotosCss}\n${msn75Css}\n${icqCss}\n${icqDarkCss}\n${winksCss}\n${backgroundsCss}`)
    applyZoom()
  }
  contents.on('dom-ready', injectCss)
  contents.on('did-start-navigation', (_event, _url, _inPlace, isMainFrame) => {
    if (isMainFrame) setWaState('loading')
  })

  // Links from chats open in the real browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith('https://web.whatsapp.com')) {
      event.preventDefault()
      void shell.openExternal(url)
    }
  })

  // Notifications and microphone/camera keep working like in Chrome.
  contents.session.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(['notifications', 'media', 'clipboard-sanitized-write', 'clipboard-read', 'fullscreen'].includes(permission))
  })

  window.contentView.addChildView(view)
  void contents.loadURL(WHATSAPP_URL)
  return view
}

function setWaState(next: WaState): void {
  if (next === waState) return
  waState = next
  sendShell('wa-state', next)
  placeView()
}

/* --------------------------------------------------------------- shaking */

const SHAKE_PATTERN: [number, number][] = [
  [-10, 0], [10, -6], [-8, 8], [8, -8], [-10, 6], [10, 0], [-6, -8], [6, 8],
  [-10, 0], [10, -6], [-8, 8], [8, -4], [-6, 6], [6, 0], [-4, -4], [2, 2], [0, 0]
]
let shaking = false
let lastShake = 0

/**
 * A tiling compositor (Hyprland/Omarchy, Sway, i3, niri…) places and sizes windows itself
 * and has no minimize: there the frame shows only the close button. Floating desktops such
 * as GNOME or KDE keep minimize and maximize.
 */
function tilingDesktop(): boolean {
  if (process.platform !== 'linux') return false
  const env = process.env
  if (env.HYPRLAND_INSTANCE_SIGNATURE || env.SWAYSOCK || env.I3SOCK || env.NIRI_SOCKET) return true
  return /hyprland|sway|i3|niri|river|bspwm|qtile|dwm|awesome|xmonad|herbstluft/i.test(`${env.XDG_CURRENT_DESKTOP ?? ''}:${env.XDG_SESSION_DESKTOP ?? ''}`)
}

/**
 * Shake inside the window: the frame shakes with CSS and the WhatsApp view, which is a
 * separate layer, is moved with it. Used when the window itself cannot move: maximized,
 * fullscreen, or on Linux, where tiling compositors such as Hyprland ignore setPosition.
 */
function shakeInside(): void {
  sendShell('shake')
  shaking = true
  let i = 0
  const timer = setInterval(() => {
    if (!win || win.isDestroyed() || i >= SHAKE_PATTERN.length) {
      clearInterval(timer)
      viewShake = [0, 0]
      placeView()
      shaking = false
      return
    }
    const [dx, dy] = SHAKE_PATTERN[i++]
    viewShake = [Math.round(dx * 0.8), Math.round(dy * 0.8)]
    placeView()
  }, 32)
}

function shake(): void {
  if (!win || !settings().shake || shaking) return
  if (Date.now() - lastShake < 2500) return
  lastShake = Date.now()
  if (win.isMinimized()) win.restore()
  if (process.platform === 'linux' || win.isMaximized() || win.isFullScreen()) return shakeInside()
  shaking = true
  const [x, y] = win.getPosition()
  let i = 0
  const timer = setInterval(() => {
    if (!win || win.isDestroyed()) return clearInterval(timer)
    const [dx, dy] = SHAKE_PATTERN[i++]
    win.setPosition(x + dx, y + dy)
    if (i >= SHAKE_PATTERN.length) {
      clearInterval(timer)
      win.setPosition(x, y)
      shaking = false
    }
  }, 32)
}

/* ------------------------------------------------------------- events from WA */

function play(sound: SoundId): void {
  if (settings().sounds) sendShell('play', sound)
}


/** Only local profile fields and a fixed set of menu actions cross this bridge. */
function registerSidebarEvents(): void {
  ipcMain.on('wa:profile-edit', (event, patch: Record<string, unknown>) => {
    if (event.sender !== wa?.webContents || !patch || typeof patch !== 'object') return
    const clean: Partial<Settings> = {}
    if (typeof patch.nick === 'string') {
      const nick = patch.nick.replace(/\s+/g, ' ').trim().slice(0, 80)
      if (nick) clean.nick = nick
    }
    if (typeof patch.personalMessage === 'string') clean.personalMessage = patch.personalMessage.replace(/\s+/g, ' ').trim().slice(0, 120)
    if (typeof patch.uin === 'string') {
      const uin = patch.uin.replace(/\D/g, '').slice(0, 12)
      if (uin) clean.uin = uin
    }
    if (Object.keys(clean).length) updateSettings(clean)
  })
  ipcMain.on('wa:menu', (event, request: { menu: MenuId; x: number; y: number }) => {
    if (event.sender !== wa?.webContents || !request) return
    if (!['status', 'tools', 'icq-main', 'icq-services', 'font', 'winks'].includes(request.menu)) return
    if (!Number.isFinite(request.x) || !Number.isFinite(request.y)) return
    const zoom = wa!.webContents.getZoomFactor()
    popup(request.menu, contentRect.x + request.x * zoom, contentRect.y + request.y * zoom)
  })
  ipcMain.on('wa:menu-pick', (event, id: number) => {
    if (event.sender !== wa?.webContents || !Number.isInteger(id)) return
    const action = menuActions.get(id)
    menuActions = new Map()
    action?.()
  })
  ipcMain.on('wa:open-options', (event, tab?: string) => {
    if (event.sender !== wa?.webContents) return
    const request: DialogRequest = tab === 'chats' ? 'options:chats' : 'options'
    sendShell('dialog', request)
  })
  ipcMain.handle('wa:background', (event) => (event.sender === wa?.webContents ? fileAsDataUrl(backgroundsDir(), 'chat', IMAGE_TYPES) : null))
  // Ctrl+Shift+D in the view: page structure only (see diagnose() in the preload).
  ipcMain.on('wa:diag', (event, report: unknown) => {
    if (event.sender !== wa?.webContents) return
    try {
      writeFileSync(join(app.getPath('userData'), 'diag.json'), JSON.stringify(report, null, 2))
    } catch {
      // Nothing to report back: the preload already said it was saved.
    }
  })
}

/**
 * The open chat and the chat list can both report the same new message (WhatsApp also
 * bumps the open chat's unread count while the window has no focus), and their texts
 * do not always match (group prefixes, emoji). One alert per chat every few seconds: the
 * key is the chat's title, since the open chat names the author (in a group, or a contact
 * whose push-name differs from the saved name) while the list names the chat.
 */
const recentAlerts = new Map<string, number>()
function firstAlert(key: string): boolean {
  const now = Date.now()
  for (const [k, at] of recentAlerts) if (now - at > 3000) recentAlerts.delete(k)
  if (recentAlerts.has(key)) return false
  recentAlerts.set(key, now)
  return true
}

/** Only the WhatsApp view may raise these events. */
const fromWa = (event: Electron.IpcMainEvent): boolean => !!wa && event.sender === wa.webContents

function registerWaEvents(): void {
  registerSidebarEvents()
  ipcMain.on('wa:hello', (event) => {
    if (event.sender === wa?.webContents) event.sender.send('wa:settings', settings())
  })
  ipcMain.on('wa:state', (event, state: WaState) => {
    if (fromWa(event) && ['loading', 'login', 'ready'].includes(state)) setWaState(state)
  })
  // WhatsApp's language (its <html lang>): the whole app follows it.
  ipcMain.on('wa:lang', (event, code: unknown) => {
    if (!fromWa(event) || typeof code !== 'string') return
    const lang = langOf(code)
    if (lang !== settings().lang) updateSettings({ lang })
  })

  ipcMain.on('wa:nudge-sent', (event) => {
    if (!fromWa(event)) return
    play('nudge')
    shake()
  })
  /*
   * Blink the taskbar entry, except on Linux: Wayland compositors such as Hyprland
   * (focus_on_activate) treat that request as "activate me" and pull focus and the
   * cursor to the app. The sound and the toast already announce the message.
   */
  const flash = (): void => {
    if (process.platform !== 'linux' && win && !win.isFocused()) win.flashFrame(true)
  }
  ipcMain.on('wa:nudge-received', (event, { name, chat, picture }: { name: string; chat?: string; picture?: string }) => {
    if (!fromWa(event) || !firstAlert(`nudge:${chat || name}`)) return
    play('nudge')
    shake()
    flash()
    toast('nudge', name, '', picture)
  })
  ipcMain.on('wa:incoming', (event, { name, chat, preview, openChat, picture }: { name: string; chat?: string; preview: string; openChat: boolean; picture?: string }) => {
    if (!fromWa(event)) return
    const focused = !!win?.isFocused()
    if (openChat && focused) return
    if (!firstAlert(`message:${chat || name}`)) return
    play('message')
    if (!focused) {
      flash()
      toast('message', name, preview, picture)
    }
  })
  ipcMain.on('wa:online', (event, { name }: { name: string }) => {
    if (!fromWa(event)) return
    play('online')
    if (!win?.isFocused()) toast('online', name, '')
  })
}

/*
 * Some desktops (GNOME without an AppIndicator extension) show no tray at all, so a window
 * closed to the tray would seem gone while it keeps running. The first time, say where it is.
 */
function showTrayHint(): void {
  if (store.trayHintShown() || !Notification.isSupported()) return
  store.markTrayHintShown()
  const tr = translator(settings().lang)
  new Notification({
    title: tr('Retro Messenger sigue abierto', 'Retro Messenger is still running'),
    body: tr(
      'Vuelve a abrirlo desde el icono de la bandeja o desde el lanzador. Para cerrarlo del todo, desactiva «Al cerrar, seguir en la bandeja» en Opciones.',
      'Open it again from the tray icon or the launcher. To quit it for good, turn off “Keep running in the tray when closed” in Options.'
    ),
    silent: true
  }).show()
}

function toast(kind: 'message' | 'online' | 'nudge', name: string, text: string, picture?: string): void {
  const { skin, toasts, lang } = settings()
  if (!toasts || skin === 'off' || !name) return
  const open = (): void => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }
  if (process.platform === 'linux') void systemNotification(kind, name, text, open, picture)
  else showToast({ skin, lang, kind, name, text }, open)
}

/*
 * Linux (local change): the MSN pop-up is a window of its own, and tiling compositors
 * such as Hyprland ignore where it asks to go, so it lands in the middle of the screen.
 * There the desktop's own notifications are used instead: they appear in the corner,
 * follow the desktop theme and never take focus.
 */
const liveNotifications = new Set<Notification>()
const MAX_LIVE_NOTIFICATIONS = 20
/** The contact's WhatsApp photo, fetched with WhatsApp's own session; the app icon otherwise. */
async function notificationIcon(picture?: string): Promise<Electron.NativeImage | string> {
  if (picture && /^https:\/\/[^/]*\.whatsapp\.net\//.test(picture) && wa) {
    try {
      const res = await wa.webContents.session.fetch(picture)
      if (res.ok) {
        const image = nativeImage.createFromBuffer(Buffer.from(await res.arrayBuffer()))
        if (!image.isEmpty()) return image.resize({ width: 96, height: 96, quality: 'best' })
      }
    } catch {
      // Fall back to the app icon.
    }
  }
  return appIcon()
}

async function systemNotification(kind: 'message' | 'online' | 'nudge', name: string, text: string, open: () => void, picture?: string): Promise<void> {
  if (!Notification.isSupported()) return
  const tr = translator(settings().lang)
  const title = kind === 'message' ? tr(`${name} dice:`, `${name} says:`) : name
  const body = kind === 'message' ? text : kind === 'nudge' ? tr('Te envió un zumbido.', 'Sent you a nudge.') : tr('Acaba de iniciar sesión.', 'Has just signed in.')
  const n = new Notification({ title, body, icon: await notificationIcon(picture), silent: true })
  liveNotifications.add(n)
  // Kept so a click still works, but many daemons never report a timed-out one as closed:
  // only the newest few stay referenced (older ones are long gone from the screen anyway).
  for (const old of liveNotifications) {
    if (liveNotifications.size <= MAX_LIVE_NOTIFICATIONS) break
    liveNotifications.delete(old)
  }
  const forget = (): void => void liveNotifications.delete(n)
  n.on('click', () => (open(), forget()))
  n.on('close', forget)
  n.show()
}

/* ------------------------------------------------------------------ menus */

function skinItems(): MenuItemConstructorOptions[] {
  const current = settings().skin
  const { msnDark: dark, icqDark, lang } = settings()
  const darkLabel = translator(lang)('oscuro', 'dark')
  return [
    { label: 'MSN Messenger 7.5', type: 'radio', checked: current === 'msn' && !dark, click: () => updateSettings({ skin: 'msn', msnDark: false }) },
    { label: `MSN Messenger 7.5 (${darkLabel})`, type: 'radio', checked: current === 'msn' && dark, click: () => updateSettings({ skin: 'msn', msnDark: true }) },
    { label: 'ICQ 2000b', type: 'radio', checked: current === 'icq' && !icqDark, click: () => updateSettings({ skin: 'icq', icqDark: false }) },
    { label: `ICQ 2000b (${darkLabel})`, type: 'radio', checked: current === 'icq' && icqDark, click: () => updateSettings({ skin: 'icq', icqDark: true }) },
    { label: 'WhatsApp original', type: 'radio', checked: current === 'off', click: () => updateSettings({ skin: 'off' }) }
  ]
}

function toggleItems(): MenuItemConstructorOptions[] {
  const s = settings()
  const spanish = s.lang === 'es'
  return [
    { label: spanish ? 'Sonidos' : 'Sounds', type: 'checkbox', checked: s.sounds, click: () => updateSettings({ sounds: !s.sounds }) },
    { label: spanish ? 'Sacudir la ventana con los zumbidos' : 'Shake the window on nudges', type: 'checkbox', checked: s.shake, click: () => updateSettings({ shake: !s.shake }) },
    { label: spanish ? 'Avisos emergentes' : 'Pop-up alerts', type: 'checkbox', checked: s.toasts, click: () => updateSettings({ toasts: !s.toasts }) },
    { label: spanish ? 'Guiños animados' : 'Animated winks', type: 'checkbox', checked: s.winks, click: () => updateSettings({ winks: !s.winks }) },
    { label: spanish ? 'Siempre visible' : 'Always on top', type: 'checkbox', checked: s.alwaysOnTop, click: () => updateSettings({ alwaysOnTop: !s.alwaysOnTop }) },
    { label: spanish ? 'Al cerrar, seguir en la bandeja' : 'Keep running in the tray when closed', type: 'checkbox', checked: s.closeToTray, click: () => updateSettings({ closeToTray: !s.closeToTray }) }
  ]
}

/** Picking a wink types its emoji in the open conversation and sends it, like the nudge does. */
const winkItems = (): MenuItemConstructorOptions[] =>
  WINKS.map((wink) => ({
    label: `${wink.emoji}  ${settings().lang === 'es' ? wink.label : wink.labelEn}`,
    click: () => sendWa('wa:send-wink', wink.id)
  }))

function fontItems(): MenuItemConstructorOptions[] {
  const { chatFont: current, lang } = settings()
  return (Object.keys(CHAT_FONTS) as ChatFont[]).map((font) => ({
    label: lang === 'es' ? CHAT_FONTS[font].label : CHAT_FONTS[font].labelEn,
    type: 'radio',
    checked: current === font,
    click: () => updateSettings({ chatFont: font })
  }))
}

const openSounds = (): void => void shell.openPath(ensureSoundsDir())
const reloadWa = (): void => wa?.webContents.reload()

function buildMenu(id: MenuId): MenuItemConstructorOptions[] {
  const s = settings()
  const tr = translator(s.lang)
  switch (id) {
    case 'file':
      return [
        { label: tr('Cambiar de skin', 'Change skin'), submenu: skinItems() },
        { label: tr('Recargar WhatsApp', 'Reload WhatsApp'), click: reloadWa },
        { type: 'separator' },
        { label: tr('Cerrar', 'Close'), click: () => win?.close() },
        { label: tr('Salir', 'Exit'), click: quit }
      ]
    case 'contacts':
      return [{ label: tr('Buscar un contacto…', 'Search for a contact…'), accelerator: 'Ctrl+F', click: () => sendWa('wa:focus-search') }]
    case 'actions':
      return [
        { label: tr('Enviar un zumbido', 'Send a nudge'), accelerator: 'Ctrl+G', click: () => sendWa('wa:send-nudge') },
        { label: tr('Enviar un guiño', 'Send a wink'), submenu: winkItems() }
      ]
    case 'font':
      return fontItems()
    case 'winks':
      return winkItems()
    case 'tools':
      return [
        { label: 'Skin', submenu: skinItems() },
        { type: 'separator' },
        ...toggleItems(),
        { type: 'separator' },
        { label: tr('Carpeta de sonidos…', 'Sounds folder…'), click: openSounds },
        { label: tr('Opciones…', 'Options…'), click: () => sendShell('dialog', 'options') }
      ]
    case 'help':
      return [{ label: tr('Acerca de Messenger', 'About Messenger'), click: () => sendShell('dialog', 'about') }]
    case 'status':
      return MSN_STATUSES.map((status) => ({
        label: msnStatusLabel(status, s.lang),
        type: 'radio',
        checked: s.msnStatus === status,
        click: () => updateSettings({ msnStatus: status })
      }))
    case 'icq-main':
      return [
        { label: tr('Cambiar de skin', 'Change Skin'), submenu: skinItems() },
        { label: tr('Preferencias', 'Preferences'), submenu: [...toggleItems(), { type: 'separator' }, { label: tr('Carpeta de sonidos…', 'Sounds folder…'), click: openSounds }] },
        { label: tr('Mis datos (apodo / ICQ#)…', 'My Details (Nick / ICQ#)…'), click: () => sendShell('dialog', 'options') },
        { type: 'separator' },
        { label: tr('Recargar', 'Reload'), click: reloadWa },
        { label: tr('Acerca de ICQ…', 'About ICQ…'), click: () => sendShell('dialog', 'about') },
        { type: 'separator' },
        { label: tr('Salir', 'Shut Down'), click: quit }
      ]
    case 'icq-services':
      return [
        { label: tr('Buscar usuarios', 'Find/Add Users'), accelerator: 'Ctrl+F', click: () => sendWa('wa:focus-search') },
        { label: tr('Enviar zumbido', 'Send Nudge!'), accelerator: 'Ctrl+G', click: () => sendWa('wa:send-nudge') },
        { label: tr('Enviar guiño', 'Send Wink'), submenu: winkItems() },
        { label: tr('Mi fuente', 'My Font'), submenu: fontItems() }
      ]
    case 'skin':
      return skinItems()
  }
  return []
}

/** ICQ's status menu, shown from the status button and the tray. */
function icqStatusItems(): MenuItemConstructorOptions[] {
  const s = settings()
  return ICQ_STATUSES.map((status) => ({
    label: icqStatusLabel(status, s.lang),
    type: 'radio',
    checked: s.icqStatus === status,
    click: () => updateSettings({ icqStatus: status })
  }))
}

/*
 * Skin menus. Native menus follow the desktop theme (GTK on Linux), nothing like XP or
 * Windows 98. While WhatsApp is on screen the menu is drawn inside its view, which covers
 * the window below the menu bar, in the skin's own style; the click handlers stay here and
 * the view only sends back the id of the chosen item. Otherwise the native menu is used.
 */
let menuActions = new Map<number, () => void>()

function serializeMenu(template: MenuItemConstructorOptions[]): SkinMenuItem[] {
  return template.map((item) => {
    const id = menuActions.size + 1
    const click = item.click
    if (click) menuActions.set(id, () => (click as () => void)())
    else menuActions.set(id, () => undefined)
    const kind = item.type === 'separator' || item.type === 'checkbox' || item.type === 'radio' ? item.type : 'normal'
    return {
      id,
      label: String(item.label ?? ''),
      kind,
      checked: !!item.checked,
      enabled: item.enabled !== false,
      accelerator: typeof item.accelerator === 'string' ? item.accelerator : undefined,
      submenu: Array.isArray(item.submenu) ? serializeMenu(item.submenu as MenuItemConstructorOptions[]) : undefined
    }
  })
}

function popup(id: MenuId, x: number, y: number): void {
  if (!win) return
  const template = id === 'status' && settings().skin === 'icq' ? icqStatusItems() : buildMenu(id)
  // The menu bar sits a couple of pixels above WhatsApp's view (the frame's border), so
  // its menus are asked for just above it: they still open at the top of the view. The
  // native menu is a GTK one on Linux, unstyled and unreliable on Wayland compositors.
  const inView =
    wa && waVisible && waState === 'ready' && settings().skin !== 'off' &&
    x >= contentRect.x && x < contentRect.x + contentRect.width && y >= contentRect.y - 8 && y < contentRect.y + contentRect.height
  if (inView && wa) {
    menuActions = new Map()
    const zoom = wa.webContents.getZoomFactor()
    sendWa('wa:show-menu', {
      items: serializeMenu(template),
      x: (x - contentRect.x) / zoom,
      y: Math.max(0, (y - contentRect.y) / zoom)
    })
    wa.webContents.focus()
    return
  }
  Menu.buildFromTemplate(template).popup({ window: win, x: Math.round(x), y: Math.round(y) })
}

/* ------------------------------------------------------------------- tray */

let trayImage: Electron.NativeImage | undefined

function refreshTray(): void {
  if (!tray) return
  const s = settings()
  tray.setToolTip(s.skin === 'icq' ? `ICQ# ${s.uin} - ${s.nick}` : s.skin === 'msn' ? `MSN Messenger - ${s.nick}` : 'WhatsApp')
  if (trayImage) tray.setImage(trayImage)
  const tr = translator(s.lang)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: tr('Abrir', 'Open'), click: () => (win?.show(), win?.focus()) },
      { label: tr('Enviar un zumbido', 'Send a nudge'), click: () => sendWa('wa:send-nudge') },
      { label: tr('Estado', 'Status'), submenu: s.skin === 'icq' ? icqStatusItems() : buildMenu('status') },
      { label: 'Skin', submenu: skinItems() },
      { type: 'separator' },
      { label: tr('Salir', 'Exit'), click: quit }
    ])
  )
}

/* ----------------------------------------------------------------- window */

function createWindow(): void {
  const s = settings()
  applyTheme(s)
  const { bounds, maximized } = store.windowState()
  const visible = bounds && screen.getAllDisplays().some((d) => {
    const a = d.workArea
    return bounds.x < a.x + a.width && bounds.x + bounds.width > a.x && bounds.y < a.y + a.height && bounds.y + bounds.height > a.y
  })
  win = new BrowserWindow({
    ...(visible ? bounds : { width: 1040, height: 760 }),
    minWidth: 720,
    minHeight: 520,
    frame: false,
    show: false,
    backgroundColor: background(s),
    title: windowTitle(s.skin),
    alwaysOnTop: s.alwaysOnTop,
    webPreferences: {
      preload: join(__dirname, '../preload/shell.js'),
      additionalArguments: tilingDesktop() ? ['--wm-tiling'] : [],
      sandbox: false,
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required'
    }
  })
  if (maximized) win.maximize()
  win.once('ready-to-show', () => win?.show())
  win.on('maximize', () => sendShell('maximized', true))
  win.on('unmaximize', () => sendShell('maximized', false))
  win.on('focus', () => win?.flashFrame(false))
  win.on('close', (event) => {
    if (win) store.saveWindowState(win.getNormalBounds(), win.isMaximized())
    // Like MSN: the window goes away, Messenger keeps running (and alerting) in the tray.
    if (!quitting && tray && settings().closeToTray) {
      event.preventDefault()
      win?.hide()
      showTrayHint()
    }
  })
  win.on('closed', () => {
    win = undefined
    wa = undefined
  })
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  wa = createWhatsAppView(win)

  if (process.env.ELECTRON_RENDERER_URL) void win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void win.loadFile(join(__dirname, '../renderer/index.html'))

  tray = new Tray(nativeImage.createFromPath(appIcon()).resize({ width: 16, height: 16, quality: 'best' }))
  tray.on('click', () => (win?.isVisible() && win.isFocused() ? win.minimize() : (win?.show(), win?.focus())))
  refreshTray()
}

function registerShellEvents(): void {
  ipcMain.handle('shell:settings', () => settings())
  ipcMain.on('shell:settings:set', (_event, patch: Partial<Settings>) => updateSettings(patch))
  ipcMain.on('shell:layout', (_event, rect: Rect) => {
    contentRect = rect
    placeView()
  })
  // Each call gets a number: a slow snapshot must not undo a newer "show WhatsApp again"
  // (a dialog opened and closed quickly left WhatsApp hidden).
  let visibilityCall = 0
  ipcMain.on('shell:wa-visible', async (_event, visible: boolean) => {
    const call = ++visibilityCall
    // A dialog hides WhatsApp (the frame cannot draw over it): leave a picture of it behind.
    if (!visible && waVisible && wa && waState !== 'loading') {
      try {
        const image = await wa.webContents.capturePage()
        if (call !== visibilityCall) return
        sendShell('wa-snapshot', { url: image.toDataURL(), rect: contentRect })
      } catch {
        // No picture: the dialog shows over the plain background.
      }
    }
    if (call !== visibilityCall) return
    waVisible = visible
    placeView()
  })
  ipcMain.on('shell:window', (_event, action: 'minimize' | 'maximize' | 'close') => {
    if (!win) return
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') (win.isMaximized() ? win.unmaximize() : win.maximize())
    else win.close()
  })
  ipcMain.on('shell:menu', (_event, { menu, x, y }: { menu: MenuId; x: number; y: number }) => popup(menu, x, y))
  ipcMain.on('shell:icon', (_event, dataUrl: string) => {
    const image = nativeImage.createFromDataURL(dataUrl)
    if (image.isEmpty()) return
    trayImage = image.resize({ width: 16, height: 16, quality: 'best' })
    win?.setIcon(image)
    refreshTray()
  })
  ipcMain.on('shell:nudge', () => sendWa('wa:send-nudge'))
  ipcMain.handle('shell:sound-file', (_event, source: string, sound: SoundId) => {
    if (!SOUND_IDS.includes(sound)) return null
    // A sound picked in the open dialog is tried with Probar before it is accepted.
    if (source === 'custom') {
      const dir = join(soundsDir(), 'custom')
      return fileAsDataUrl(pendingDir(dir), sound, AUDIO_TYPES) ?? fileAsDataUrl(dir, sound, AUDIO_TYPES)
    }
    if (source !== 'msn' && source !== 'icq') return null
    // The user's own files win over the bundled originals; null falls back to the synthesized ones.
    for (const dir of [soundsDir(), bundledSoundsDir()]) {
      const file = fileAsDataUrl(join(dir, source), sound, AUDIO_TYPES)
      if (file) return file
    }
    return null
  })
  ipcMain.handle('shell:pick-sound', (_event, sound: SoundId) =>
    SOUND_IDS.includes(sound) ? pickInto(translator(settings().lang)('Elige un sonido', 'Choose a sound'), AUDIO_TYPES, join(soundsDir(), 'custom'), sound, 5) : false
  )
  ipcMain.handle('shell:pick-background', () => pickInto(translator(settings().lang)('Elige una imagen de fondo', 'Choose a background picture'), IMAGE_TYPES, backgroundsDir(), 'chat', 8))
  ipcMain.handle('shell:picks-commit', () => commitPicks())
  ipcMain.on('shell:picks-discard', discardPicks)
  ipcMain.on('shell:open-sounds', openSounds)
}

const AUDIO_TYPES: Record<string, string> = { wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg' }
const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

/** dir/name.<one of types> as a data: URL, or null when there is none. */
function fileAsDataUrl(dir: string, name: string, types: Record<string, string>): string | null {
  for (const [ext, mime] of Object.entries(types)) {
    const path = join(dir, `${name}.${ext}`)
    if (existsSync(path)) return `data:${mime};base64,${readFileSync(path).toString('base64')}`
  }
  return null
}

/** Lets the user pick a file and keeps a copy as dir/name.<ext>, replacing any earlier one. */
async function pickInto(title: string, types: Record<string, string>, dir: string, name: string, maxMb: number): Promise<boolean> {
  const options = { title, properties: ['openFile' as const], filters: [{ name: title, extensions: Object.keys(types) }] }
  const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
  const source = result.filePaths[0]
  if (result.canceled || !source) return false
  const ext = extname(source).slice(1).toLowerCase()
  if (!Object.hasOwn(types, ext)) return false
  if (statSync(source).size > maxMb * 1024 * 1024) {
    dialog.showErrorBox(title, translator(settings().lang)(`El archivo pesa más de ${maxMb} MB.`, `The file is larger than ${maxMb} MB.`))
    return false
  }
  // The pick waits in a "pending" folder until the dialog's Aceptar (commitPicks):
  // Cancelar throws it away and the file in use stays as it was. Copying from the file in
  // use is fine too, since nothing is deleted before the copy.
  const pending = pendingDir(dir)
  try {
    mkdirSync(pending, { recursive: true })
    const target = join(pending, `${name}.${ext}`)
    if (source === target) return true
    copyFileSync(source, `${target}.part`)
    for (const other of Object.keys(types)) rmSync(join(pending, `${name}.${other}`), { force: true })
    renameSync(`${target}.part`, target)
    return true
  } catch {
    dialog.showErrorBox(title, translator(settings().lang)('No se pudo copiar el archivo.', 'The file could not be copied.'))
    return false
  }
}

const pendingDir = (dir: string): string => join(dir, '.pendiente')
const pickDirs = (): string[] => [join(soundsDir(), 'custom'), backgroundsDir()]

/** Aceptar in Opciones: the picked files replace the ones in use. */
function commitPicks(): void {
  for (const dir of pickDirs()) {
    const pending = pendingDir(dir)
    if (!existsSync(pending)) continue
    try {
      for (const file of readdirSync(pending)) {
        if (file.endsWith('.part')) continue
        const name = file.slice(0, file.lastIndexOf('.'))
        const types = dir === backgroundsDir() ? IMAGE_TYPES : AUDIO_TYPES
        for (const ext of Object.keys(types)) rmSync(join(dir, `${name}.${ext}`), { force: true })
        renameSync(join(pending, file), join(dir, file))
      }
    } catch {
      // Whatever could not be moved stays as it was.
    }
    rmSync(pending, { recursive: true, force: true })
  }
}

/** Cancelar in Opciones: the picks are forgotten. */
const discardPicks = (): void => {
  for (const dir of pickDirs()) rmSync(pendingDir(dir), { recursive: true, force: true })
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  })
  if (process.platform === 'win32') app.setAppUserModelId('com.lisandro.retro-messenger')
  app.whenReady().then(() => {
    ensureSoundsDir()
    discardPicks()
    registerShellEvents()
    registerWaEvents()
    createWindow()
  })
  // macOS: clicking the Dock icon brings back a hidden or minimized window.
  app.on('activate', () => {
    if (win?.isMinimized()) win.restore()
    win?.show()
  })
  app.on('before-quit', () => {
    quitting = true
  })
  app.on('window-all-closed', () => app.quit())
}
