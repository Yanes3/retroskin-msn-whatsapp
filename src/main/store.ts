import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { EOL, userInfo } from 'node:os'
import { join } from 'node:path'
import { app, type Rectangle } from 'electron'
import type { Settings } from '@shared/types'

const dir = (): string => {
  const path = app.getPath('userData')
  mkdirSync(path, { recursive: true })
  return path
}

function readJson<T>(file: string, fallback: T): T {
  const path = join(dir(), file)
  if (!existsSync(path)) return fallback
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

const writeJson = (file: string, value: unknown): void =>
  writeFileSync(join(dir(), file), JSON.stringify(value, null, 2))

function defaultNick(): string {
  try {
    return userInfo().username
  } catch {
    return 'Yo'
  }
}

/** A made-up 9-digit ICQ number, fixed on first run. */
const randomUin = (): string => String(100_000_000 + Math.floor(Math.random() * 899_999_999))

interface Stored extends Settings {
  bounds?: Rectangle
  maximized?: boolean
  /** The "still running in the tray" notice was shown once. */
  trayHintShown?: boolean
}

let cache: Stored | undefined

function load(): Stored {
  if (cache) return cache
  const stored = readJson<Partial<Stored>>('settings.json', {})
  cache = {
    skin: 'msn',
    nick: defaultNick(),
    personalMessage: '',
    msnStatus: 'online',
    icqStatus: 'online',
    uin: randomUin(),
    sounds: true,
    shake: true,
    toasts: true,
    alwaysOnTop: false,
    winks: true,
    chatFont: 'default',
    msnDark: false,
    icqDark: false,
    closeToTray: true,
    soundVolume: 80,
    chatBackground: 'none',
    chatBackgroundStamp: 0,
    // English until the WhatsApp view says which language WhatsApp is in.
    lang: 'en',
    ...stored,
    soundChoice: { message: 'skin', nudge: 'skin', online: 'skin', ...stored.soundChoice }
  }
  if (!stored.uin) writeJson('settings.json', cache)
  return cache
}

export const store = {
  get(): Settings {
    const { bounds: _bounds, maximized: _maximized, ...settings } = load()
    return settings
  },
  update(patch: Partial<Settings>): Settings {
    cache = { ...load(), ...patch }
    writeJson('settings.json', cache)
    return store.get()
  },
  trayHintShown: (): boolean => !!load().trayHintShown,
  markTrayHintShown(): void {
    cache = { ...load(), trayHintShown: true }
    writeJson('settings.json', cache)
  },
  windowState: (): Pick<Stored, 'bounds' | 'maximized'> => ({ bounds: load().bounds, maximized: load().maximized }),
  saveWindowState(bounds: Rectangle, maximized: boolean): void {
    cache = { ...load(), bounds, maximized }
    writeJson('settings.json', cache)
  }
}

/** The conversation background picked in Opciones (one picture, any of these types). */
export const backgroundsDir = (): string => join(dir(), 'backgrounds')

/** Where users can drop their own .wav/.mp3 to replace the bundled sounds. */
export const soundsDir = (): string => join(dir(), 'sounds')

export function ensureSoundsDir(): string {
  const root = soundsDir()
  for (const skin of ['msn', 'icq']) mkdirSync(join(root, skin), { recursive: true })
  const readme = join(root, 'LEEME.txt')
  if (!existsSync(readme)) {
    writeFileSync(
      readme,
      [
        'Put your own sounds here and the app plays them instead of the ones it comes with.',
        'Pon aquí tus propios sonidos y la app los usa en lugar de los originales que trae.',
        '',
        'msn/message.wav  -> new message / mensaje nuevo',
        'msn/nudge.wav    -> nudge / zumbido',
        'msn/online.wav   -> contact online / contacto en línea',
        'icq/message.wav  -> new message / mensaje nuevo ("Uh-oh!")',
        'icq/nudge.wav    -> nudge / zumbido',
        'icq/online.wav   -> contact online / contacto en línea',
        '',
        '.mp3 or .ogg files with the same name work too. / También sirven .mp3 u .ogg con el mismo nombre.'
      ].join(EOL)
    )
  }
  return root
}
