/**
 * Conversation backgrounds. The patterns are translucent blue over the skin's own colour,
 * so the same one works in the light and the dark variants. Shared by the Opciones
 * swatches and the WhatsApp view, so both show the very same drawing.
 */
import type { ChatBackground } from './types'

type Pattern = Exclude<ChatBackground, 'none' | 'custom'>

export const BACKGROUND_PATTERNS: Record<Pattern, { label: string; labelEn: string; image: string; size: string; tileSize?: string }> = {
  cielo: {
    label: 'Cielo',
    labelEn: 'Sky',
    image: 'linear-gradient(180deg, rgba(80, 145, 230, 0.32), rgba(80, 145, 230, 0) 75%)',
    size: 'auto'
  },
  puntos: {
    label: 'Puntos',
    labelEn: 'Dots',
    image: 'radial-gradient(rgba(90, 140, 220, 0.34) 1.6px, transparent 1.8px)',
    size: '14px 14px'
  },
  rayas: {
    label: 'Rayas',
    labelEn: 'Stripes',
    image: 'repeating-linear-gradient(135deg, rgba(90, 140, 220, 0.13) 0 10px, transparent 10px 20px)',
    size: 'auto'
  },
  cuadros: {
    label: 'Cuadros',
    labelEn: 'Grid',
    image: 'linear-gradient(rgba(90, 140, 220, 0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(90, 140, 220, 0.16) 1px, transparent 1px)',
    size: '18px 18px'
  },
  burbujas: {
    label: 'Burbujas',
    labelEn: 'Bubbles',
    image:
      'radial-gradient(circle at 20% 30%, rgba(120, 170, 240, 0.12) 0 22px, transparent 23px), ' +
      'radial-gradient(circle at 72% 58%, rgba(120, 170, 240, 0.08) 0 34px, transparent 35px), ' +
      'radial-gradient(circle at 42% 86%, rgba(120, 170, 240, 0.1) 0 13px, transparent 14px)',
    size: '220px 220px',
    /* The Opciones swatch is small: a tighter tile shows a few bubbles in it. */
    tileSize: '80px 80px'
  }
}

export const isPattern = (value: string | undefined): value is Pattern => !!value && Object.hasOwn(BACKGROUND_PATTERNS, value)
