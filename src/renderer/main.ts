import './styles/fonts.css'
import './styles/shell.css'
import './styles/msn.css'
import './styles/msn-dark.css'
import './styles/icq.css'
import './styles/icq-dark.css'
import { SOUND_IDS, type DialogRequest, type OptionsTab, type Settings, type SoundSource, type WaState } from '@shared/types'
import { icqFlower, msnBuddy, svgUrl } from '@shared/icons'
import { aboutDialog, icqChrome, msnChrome, offChrome, OPTIONS_TABS, optionsDialog } from './skins'
import { clearSoundCache, playSound } from './sounds'

const api = window.messenger
const root = document.getElementById('root') as HTMLElement
const modal = document.getElementById('modal') as HTMLElement

let settings: Settings
let waState: WaState = 'loading'
let maximized = false
let contentObserver: ResizeObserver | undefined

function render(): void {
  const s = settings
  document.body.dataset.skin = s.skin
  if ((s.skin === 'msn' && s.msnDark) || (s.skin === 'icq' && s.icqDark)) document.body.dataset.dark = '1'
  else delete document.body.dataset.dark
  root.innerHTML = s.skin === 'msn' ? msnChrome(s, maximized) : s.skin === 'icq' ? icqChrome(s, maximized) : offChrome(s, maximized)
  document.title = s.skin === 'msn' ? 'MSN Messenger' : s.skin === 'icq' ? 'ICQ' : 'WhatsApp'
  applyWaState()
  watchContent()
  void updateIcon()
}

function applyWaState(): void {
  root.dataset.wa = waState
}

/** Tell the main process where WhatsApp goes. */
function watchContent(): void {
  contentObserver?.disconnect()
  const content = document.getElementById('content')
  if (!content) return
  const report = (): void => {
    const r = content.getBoundingClientRect()
    api.layout({ x: r.left, y: r.top, width: r.width, height: r.height })
  }
  contentObserver = new ResizeObserver(report)
  contentObserver.observe(content)
  report()
}

/** Window and tray icon, drawn from the skin's SVG. */
async function updateIcon(): Promise<void> {
  const s = settings
  const markup = s.skin === 'icq' ? icqFlower(s.icqStatus, 64) : msnBuddy(s.skin === 'msn' ? s.msnStatus : 'online', 64)
  const img = new Image()
  img.src = svgUrl(markup)
  await img.decode().catch(() => undefined)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  canvas.getContext('2d')?.drawImage(img, 0, 0, 64, 64)
  api.setIcon(canvas.toDataURL('image/png'))
}

/* ---------------------------------------------------------------- events */

root.addEventListener('click', (event) => {
  const target = event.target as HTMLElement
  const win = target.closest<HTMLElement>('[data-win]')
  if (win) return api.windowControl(win.dataset.win as 'minimize' | 'maximize' | 'close')
  const menu = target.closest<HTMLElement>('[data-menu]')
  if (menu) {
    const r = menu.getBoundingClientRect()
    return api.openMenu(menu.dataset.menu as never, r.left, r.bottom)
  }
})

root.addEventListener('dblclick', (event) => {
  if ((event.target as HTMLElement).closest('.titlebar') && !(event.target as HTMLElement).closest('button')) {
    api.windowControl('maximize')
  }
})

/* ---------------------------------------------------------------- dialogs */

function openDialog(request: DialogRequest): void {
  const [kind, page] = request.split(':') as ['options' | 'about', OptionsTab | undefined]
  const tab = page && OPTIONS_TABS.includes(page) ? page : 'personal'
  modal.innerHTML = kind === 'options' ? optionsDialog(settings, tab) : aboutDialog(settings)
  modal.hidden = false
  api.setWaVisible(false)
  let accepted = false
  const close = (): void => {
    // Files picked with Archivo… / Elegir imagen… only count when Aceptar was pressed.
    if (!accepted) {
      api.discardPicks()
      clearSoundCache()
    }
    modal.hidden = true
    modal.innerHTML = ''
    modal.style.background = ''
    api.setWaVisible(true)
  }
  modal.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close))
  const form = modal.querySelector('form')
  if (!form) {
    modal.querySelector<HTMLElement>('[data-close]')?.focus()
    return
  }
  let backgroundStamp = settings.chatBackgroundStamp ?? 0
  const field = <T extends HTMLElement = HTMLInputElement>(name: string): T | null => form.querySelector<T>(`[name="${name}"]`)
  const showTab = (id: string): void => {
    form.querySelectorAll<HTMLElement>('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === id)))
    form.querySelectorAll<HTMLElement>('[data-page]').forEach((p) => (p.hidden = p.dataset.page !== id))
    form.querySelector<HTMLElement>(`[data-page="${id}"] :is(input, select)`)?.focus()
  }

  form.addEventListener('click', async (event) => {
    const target = event.target as HTMLElement
    const tabButton = target.closest<HTMLElement>('[data-tab]')
    if (tabButton?.dataset.tab) return showTab(tabButton.dataset.tab)
    if (target.closest('[data-open-sounds]')) return api.openSoundsFolder()
    const test = target.closest<HTMLElement>('[data-test-sound]')?.dataset.testSound
    if (test) {
      const sound = SOUND_IDS.find((id) => id === test)
      if (!sound) return
      const choice = (field<HTMLSelectElement>(`sound-${sound}`)?.value ?? 'skin') as SoundSource
      return void playSound(settings, sound, { choice, volume: Number(field('soundVolume')?.value ?? 80) })
    }
    const pick = target.closest<HTMLElement>('[data-pick-sound]')?.dataset.pickSound
    if (pick) {
      const sound = SOUND_IDS.find((id) => id === pick)
      if (!sound || !(await api.pickSound(sound))) return
      clearSoundCache()
      const select = field<HTMLSelectElement>(`sound-${sound}`)
      if (select) select.value = 'custom'
      return
    }
    if (target.closest('[data-pick-bg]')) {
      if (!(await api.pickBackground())) return
      backgroundStamp = Date.now()
      const custom = form.querySelector<HTMLInputElement>('[name="chatBackground"][value="custom"]')
      if (custom) custom.checked = true
    }
  })

  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    accepted = true
    await api.commitPicks()
    const data = new FormData(form)
    const text = (name: string): string => String(data.get(name) ?? '').trim()
    const on = (name: string): boolean => data.has(name)
    const patch: Partial<Settings> = {}
    if (text('nick')) patch.nick = text('nick')
    if (data.has('personalMessage')) patch.personalMessage = text('personalMessage')
    const uin = text('uin').replace(/\D/g, '')
    if (uin) patch.uin = uin.slice(0, 12)
    if (data.has('status')) {
      if (settings.skin === 'icq') patch.icqStatus = text('status') as Settings['icqStatus']
      else patch.msnStatus = text('status') as Settings['msnStatus']
    }
    patch.sounds = on('sounds')
    patch.soundVolume = Math.min(100, Math.max(0, Number(text('soundVolume')) || 0))
    patch.soundChoice = { ...settings.soundChoice }
    for (const id of SOUND_IDS) patch.soundChoice[id] = (text(`sound-${id}`) || 'skin') as SoundSource
    patch.toasts = on('toasts')
    patch.shake = on('shake')
    patch.chatFont = text('chatFont') as Settings['chatFont']
    patch.winks = on('winks')
    patch.chatBackground = (text('chatBackground') || 'none') as Settings['chatBackground']
    patch.chatBackgroundStamp = backgroundStamp
    patch.skin = text('skin') as Settings['skin']
    patch.msnDark = on('msnDark')
    patch.icqDark = on('icqDark')
    patch.alwaysOnTop = on('alwaysOnTop')
    patch.closeToTray = on('closeToTray')
    api.setSettings(patch)
    close()
  })
  showTab(tab)
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !modal.hidden) modal.querySelector<HTMLElement>('[data-close]')?.click()
  if (event.ctrlKey && event.key.toLowerCase() === 'g') api.sendNudge()
})

/* -------------------------------------------------------------- main bus */

api.onSettings((next) => {
  settings = next
  clearSoundCache()
  render()
})
api.onWaState((state) => {
  waState = state
  applyWaState()
})
api.onPlay((sound) => void playSound(settings, sound))
api.onShake(() => {
  root.classList.remove('shake')
  void root.offsetWidth
  root.classList.add('shake')
  setTimeout(() => root.classList.remove('shake'), 900)
})
api.onMaximized((value) => {
  maximized = value
  render()
})
api.onDialog(openDialog)
/** The conversation stays visible (dimmed) behind a dialog instead of an empty window. */
api.onWaSnapshot(({ url, rect }) => {
  if (modal.hidden || !/^data:image\/png;base64,/.test(url)) return
  const dim = 'linear-gradient(rgba(0, 0, 0, 0.25), rgba(0, 0, 0, 0.25))'
  modal.style.background = `${dim}, url("${url}") ${Math.round(rect.x)}px ${Math.round(rect.y)}px / ${Math.round(rect.width)}px ${Math.round(rect.height)}px no-repeat`
})

void api.getSettings().then((s) => {
  settings = s
  render()
})
