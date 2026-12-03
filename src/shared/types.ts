import type { Lang } from './i18n'

export type SkinId = 'msn' | 'icq' | 'off'

export type MsnStatus = 'online' | 'busy' | 'brb' | 'away' | 'phone' | 'lunch' | 'offline'
export type IcqStatus = 'online' | 'ffc' | 'away' | 'na' | 'occupied' | 'dnd' | 'invisible'

export type SoundId = 'message' | 'nudge' | 'online'
export const SOUND_IDS: readonly SoundId[] = ['message', 'nudge', 'online']

/** Where each sound comes from: the current skin's, a fixed pack, a file of yours, or none. */
export type SoundSource = 'skin' | 'msn' | 'icq' | 'custom' | 'none'

/** Backgrounds for the conversation, drawn by the skin: none of them reach WhatsApp. */
export const CHAT_BACKGROUNDS = ['none', 'cielo', 'puntos', 'rayas', 'cuadros', 'burbujas', 'custom'] as const
export type ChatBackground = (typeof CHAT_BACKGROUNDS)[number]

/** Fonts for your own text. Like the rest, a local decoration: WhatsApp cannot carry a font.
 *  Each one names a free look-alike so the choice is visible on Linux too. */
export const CHAT_FONTS = {
  default: { label: 'Predeterminada', labelEn: 'Default', family: '' },
  tahoma: { label: 'Tahoma', labelEn: 'Tahoma', family: 'Tahoma' },
  arial: { label: 'Arial', labelEn: 'Arial', family: "Arial, 'Liberation Sans'" },
  verdana: { label: 'Verdana', labelEn: 'Verdana', family: "Verdana, 'DejaVu Sans'" },
  comic: { label: 'Comic Sans MS', labelEn: 'Comic Sans MS', family: "'Comic Sans MS', 'Comic Neue', 'Comic Relief', cursive" },
  times: { label: 'Times New Roman', labelEn: 'Times New Roman', family: "'Times New Roman', 'Liberation Serif', serif" },
  courier: { label: 'Courier New', labelEn: 'Courier New', family: "'Courier New', 'Liberation Mono', monospace" }
} as const
export type ChatFont = keyof typeof CHAT_FONTS

/** Everything here is local decoration: none of it reaches WhatsApp. */
export interface Settings {
  skin: SkinId
  nick: string
  personalMessage: string
  msnStatus: MsnStatus
  icqStatus: IcqStatus
  uin: string
  sounds: boolean
  shake: boolean
  toasts: boolean
  alwaysOnTop: boolean
  /** Play single-emoji messages as big winks over the conversation. */
  winks: boolean
  chatFont: ChatFont
  /** Dark variant of the MSN skin (local addition). */
  msnDark: boolean
  /** Dark variant of the ICQ skin (local addition). */
  icqDark: boolean
  /** Closing the window keeps Messenger running in the tray, as MSN did. */
  closeToTray: boolean
  /** 0–100, for the app's own sounds. */
  soundVolume: number
  soundChoice: Record<SoundId, SoundSource>
  chatBackground: ChatBackground
  /** Changes whenever a new picture is chosen, so the view reloads it. */
  chatBackgroundStamp: number
  /** WhatsApp's language, as last seen by the WhatsApp view: the app follows it. */
  lang: Lang
}

/** What the WhatsApp page looks like right now. */
export type WaState = 'loading' | 'login' | 'ready'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export type MenuId = 'file' | 'contacts' | 'actions' | 'tools' | 'help' | 'status' | 'icq-main' | 'icq-services' | 'skin' | 'font' | 'winks'

/** A menu item sent to the WhatsApp view, which draws the menu in the skin's style. */
export interface SkinMenuItem {
  id: number
  label: string
  kind: 'normal' | 'checkbox' | 'radio' | 'separator'
  checked: boolean
  enabled: boolean
  accelerator?: string
  submenu?: SkinMenuItem[]
}

export interface ToastData {
  skin: SkinId
  lang: Lang
  kind: 'message' | 'online' | 'nudge'
  name: string
  text: string
}

export type OptionsTab = 'personal' | 'sounds' | 'alerts' | 'chats' | 'general'
export type DialogRequest = 'about' | 'options' | `options:${OptionsTab}`

export interface ShellApi {
  getSettings(): Promise<Settings>
  setSettings(patch: Partial<Settings>): void
  layout(rect: Rect): void
  windowControl(action: 'minimize' | 'maximize' | 'close'): void
  openMenu(menu: MenuId, x: number, y: number): void
  setWaVisible(visible: boolean): void
  setIcon(dataUrl: string): void
  /** The desktop tiles windows itself (no minimize/maximize in the frame). */
  tiling: boolean
  /** A sound file as a data: URL; null when there is none (the synthesized one plays). */
  soundFile(source: 'msn' | 'icq' | 'custom', sound: SoundId): Promise<string | null>
  /** Opens a file picker and keeps a copy, pending until commitPicks, as your own sound; false when cancelled. */
  pickSound(sound: SoundId): Promise<boolean>
  /** Opens a file picker and keeps a copy as the conversation background; false when cancelled. */
  pickBackground(): Promise<boolean>
  /** Aceptar in Opciones: the picked sound and background files replace the ones in use. */
  commitPicks(): Promise<void>
  /** Cancelar in Opciones: the picked files are thrown away. */
  discardPicks(): void
  openSoundsFolder(): void
  sendNudge(): void
  onSettings(cb: (settings: Settings) => void): void
  onWaState(cb: (state: WaState) => void): void
  onPlay(cb: (sound: SoundId) => void): void
  onShake(cb: () => void): void
  onMaximized(cb: (maximized: boolean) => void): void
  onDialog(cb: (dialog: DialogRequest) => void): void
  onWaSnapshot(cb: (snapshot: { url: string; rect: Rect }) => void): void
}

const MSN_STATUS: Record<MsnStatus, [string, string]> = {
  online: ['Conectado', 'Online'],
  busy: ['Ocupado', 'Busy'],
  brb: ['Vuelvo enseguida', 'Be Right Back'],
  away: ['Ausente', 'Away'],
  phone: ['Al teléfono', 'On The Phone'],
  lunch: ['Salí a comer', 'Out To Lunch'],
  offline: ['Desconectado', 'Appear Offline']
}

const ICQ_STATUS: Record<IcqStatus, [string, string]> = {
  online: ['Conectado', 'Online'],
  ffc: ['Libre para conversar', 'Free For Chat'],
  away: ['Ausente', 'Away'],
  na: ['No disponible (ausencia larga)', 'N/A (Extended Away)'],
  occupied: ['Ocupado (mensajes urgentes)', 'Occupied (Urgent Msgs)'],
  dnd: ['No molestar', 'DND (Do not Disturb)'],
  invisible: ['Privado (invisible)', 'Privacy (Invisible)']
}

export const MSN_STATUSES = Object.keys(MSN_STATUS) as MsnStatus[]
export const ICQ_STATUSES = Object.keys(ICQ_STATUS) as IcqStatus[]
export const msnStatusLabel = (status: MsnStatus, lang: Lang): string => MSN_STATUS[status][lang === 'es' ? 0 : 1]
export const icqStatusLabel = (status: IcqStatus, lang: Lang): string => ICQ_STATUS[status][lang === 'es' ? 0 : 1]

/** The text a nudge is sent as. Other copies of the app look for it, so it never changes with the language. */
export const NUDGE_TEXT = 'ZUMBIDO'
