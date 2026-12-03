/**
 * The app speaks the language WhatsApp is in: Spanish when WhatsApp is in Spanish,
 * English otherwise. The WhatsApp view reads it from WhatsApp's own <html lang> and
 * keeps it in the settings, so the window frame, menus and alerts follow it too.
 */
export type Lang = 'en' | 'es'

/** "es", "es-419", "es-ES"… → 'es'; anything else → 'en'. */
export const langOf = (code: string | null | undefined): Lang => (/^es\b/i.test(code?.trim() ?? '') ? 'es' : 'en')

/** A picker for one language: tr('Hola', 'Hello'). Spanish first, as in the labels. */
export const translator =
  (lang: Lang) =>
  (es: string, en: string): string =>
    lang === 'es' ? es : en
