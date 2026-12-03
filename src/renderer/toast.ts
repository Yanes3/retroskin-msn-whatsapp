import './styles/fonts.css'
import './styles/toast.css'
import { icqFlower, msnLogo } from '@shared/icons'
import { langOf, translator } from '@shared/i18n'

const params = new URLSearchParams(location.search)
const skin = params.get('skin') === 'icq' ? 'icq' : 'msn'
const kind = params.get('kind') ?? 'message'
const name = params.get('name') ?? ''
const text = params.get('text') ?? ''
const tr = translator(langOf(params.get('lang')))

const box = document.getElementById('toast') as HTMLElement
document.body.dataset.skin = skin

const strong = document.createElement('b')
strong.textContent = name
const line = document.createElement('span')

if (skin === 'msn') {
  const title = kind === 'online' ? tr('acaba de iniciar sesión.', 'has just signed in.') : kind === 'nudge' ? tr('te envió un zumbido.', 'sent you a nudge.') : tr('dice:', 'says:')
  line.textContent = kind === 'message' ? text : ''
  box.innerHTML = `<div class="bar"><span>${msnLogo(14)}</span>MSN Messenger<i>×</i></div><div class="body"><span class="logo">${msnLogo(40)}</span><p></p></div><div class="foot">${tr('Opciones', 'Options')}</div>`
  const p = box.querySelector('p') as HTMLElement
  p.append(strong, document.createTextNode(` ${title}`), document.createElement('br'), line)
} else {
  const title = kind === 'online' ? tr('está conectado', 'is Online') : kind === 'nudge' ? tr('¡te envió un zumbido!', 'sent you a Nudge!') : tr('Mensaje entrante', 'Incoming Message')
  line.textContent = kind === 'message' ? text : ''
  box.innerHTML = `<div class="bar">${icqFlower('logo', 14)}<span>ICQ</span><i>×</i></div><div class="body"><span class="logo">${icqFlower(kind === 'online' ? 'online' : 'logo', 36)}</span><p></p></div>`
  const p = box.querySelector('p') as HTMLElement
  const header = document.createElement('em')
  header.textContent = title
  p.append(header, document.createElement('br'), strong, document.createElement('br'), line)
}

// A click on the toast opens the conversation (the main process watches for #open).
document.addEventListener('click', () => {
  location.hash = 'open'
})
