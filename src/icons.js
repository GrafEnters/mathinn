// Значки звуков. Тёмный контур не виден на клавише, зато отделяет значок от цветной плитки, когда он взлетает.

const DRAW = {
  horn: '<path fill="#ff6257" d="M9 19h11v22a3 3 0 0 1-3 3h-5a3 3 0 0 1-3-3z"/><path fill="#fbf8ff" d="M11 12h7v7h-7z"/><path fill="#ffd83d" d="M18 12 41 4v22l-23-8z"/>',
  drums: '<path fill="#fbf8ff" d="M7 25c0 14 1 16 17 16s17-2 17-16z"/><path fill="#ff6257" d="M7 32c4 4 30 4 34 0v5c-3 5-31 5-34 0z"/><ellipse fill="#fbf8ff" cx="24" cy="25" rx="17" ry="6"/><path fill="#ffd83d" d="m9 5 3-2 14 18-3 2zM39 5l-3-2-14 18 3 2z"/>',
  trombone: '<path fill="#7cc8ff" d="M15 32c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8zM32 32c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z"/><path fill="#fbf8ff" d="M13 30a9 9 0 0 1-1-18C14 5 27 1 32 10c8-1 13 4 13 10s-4 10-10 10z"/><path fill="none" d="M17 18h4M28 18h4M20 25q4-4 9 0"/>',
  cricket: '<path fill="#5fe0a6" d="M11 6h26a8 8 0 0 1 8 8v12a8 8 0 0 1-8 8H23l-11 9 1-9h-2a8 8 0 0 1-8-8V14a8 8 0 0 1 8-8z"/><g stroke="none" fill="#1d0c4a"><circle cx="14" cy="20" r="3.4"/><circle cx="24" cy="20" r="3.4"/><circle cx="34" cy="20" r="3.4"/></g>',
  clap: '<g fill="none" stroke-width="4"><path stroke="#ffd83d" d="M36 5l-2 5M43 10l-5 3M28 3v5"/></g><path fill="#c8a4ff" d="M4 25 15 14c3-3 7 1 4 4l-3 4 11-10c3-3 7 1 4 4l-8 8 10-8c3-2 6 2 3 5l-9 8 7-5c3-2 6 2 3 5L25 42c-6 5-14 4-18-1-5-5-6-11-3-16z"/><path fill="none" d="m16 22-3 3M23 24l-5 4M27 29l-5 4"/>',
  wrong: '<path fill="#ff6257" d="m12 5 12 12L36 5l7 7-12 12 12 12-7 7-12-12-12 12-7-7 12-12L5 12z"/>',
  laugh: '<path fill="#ff6257" d="M4 13C10 7 18 9 24 12c6-3 14-5 20 1 0 17-8 28-20 28S4 30 4 13z"/><path fill="#1d0c4a" stroke="none" d="M9 17h30c-1 12-7 19-15 19S10 29 9 17z"/><path fill="#fbf8ff" stroke="none" d="M9 17h30l-1 6H10z"/><path fill="#ff8cc3" stroke="none" d="M15 32c4-5 14-5 18 0-5 5-13 5-18 0z"/>',
  punch: '<path fill="#ff9d52" d="m24 2 5 11 11-6-4 12 10 5-11 4 5 12-12-4-4 10-5-11-11 5 4-12L2 23l11-4L8 7l12 5z"/><path fill="#fbf8ff" d="m24 15 3 5 6 0-4 5 2 6-7-3-6 3 2-6-5-4 6-1z"/>',
  note: '<path fill="#7cc8ff" d="M18 9 40 4v28a7 6 0 1 1-5-6V14l-12 3v20a7 6 0 1 1-5-6z"/>',
  bolt: '<path fill="#ffd83d" d="M28 3 9 27h11l-3 18 21-26H26z"/>',
  heart: '<path fill="#ff8cc3" d="M24 43C10 32 4 25 4 16 4 6 17 3 24 13 31 3 44 6 44 16c0 9-6 16-20 27z"/>',
  rocket: '<path fill="#ff6257" d="M15 27 6 36l10-1zM21 33l-1 10 9-9z"/><path fill="#fbf8ff" d="M14 29C16 14 28 5 43 5c0 15-9 27-24 29z"/><circle fill="#7cc8ff" cx="31" cy="17" r="4.5"/>'
}
const SPARE = ['note', 'bolt', 'heart', 'rocket']

// По сети ходит только название звука, значок своего звука у всех получается одинаковым из названия.
export const BUILTIN = {
  Дудка: 'horn', 'Бадум-тсс': 'drums', 'Печальный тромбон': 'trombone', Смех: 'laugh',
  Аплодисменты: 'clap', Сверчки: 'cricket', Неверно: 'wrong', Удар: 'punch'
}
const iconName = name => Object.hasOwn(BUILTIN, name)
  ? BUILTIN[name]
  : SPARE[[...name].reduce((sum, c) => sum + c.codePointAt(0), 0) % SPARE.length]

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 48 48')
  svg.setAttribute('class', 'sticker')
  svg.setAttribute('aria-hidden', 'true')
  svg.innerHTML = DRAW[iconName(name)]
  return svg
}

const still = matchMedia('(prefers-reduced-motion: reduce)')

/** Значки вылетают изо рта персонажа. Только transform и opacity: этим занимается видеокарта. */
export function burst(box, name) {
  if (document.hidden || box.querySelectorAll('.particle').length > 40) return
  const {width, height} = box.getBoundingClientRect()
  const count = still.matches ? 1 : 9
  for (let i = 0; i < count; i++) {
    const node = icon(name)
    node.classList.add('particle')
    const size = Math.max(26, Math.min(64, height * 0.2)) * (0.7 + Math.random() * 0.6)
    node.style.width = node.style.height = `${size}px`
    node.style.marginLeft = `${-size / 2}px`
    box.append(node)
    const x = (Math.random() - 0.5) * width * 0.85
    const y = -height * (0.35 + Math.random() * 0.4)
    const turn = (Math.random() - 0.5) * 120
    const frames = still.matches
      ? [{opacity: 0}, {opacity: 1}, {opacity: 0}]
      : [
          {transform: 'scale(.2)', opacity: 0, easing: 'cubic-bezier(.1,.8,.3,1)'},
          {transform: `translate(${x * 0.8}px, ${y}px) rotate(${turn}deg)`, opacity: 1, offset: 0.45, easing: 'ease-in'},
          {transform: `translate(${x}px, ${y * 0.4}px) rotate(${turn * 1.7}deg) scale(.8)`, opacity: 0}
        ]
    node.animate(frames, {duration: 1300 + Math.random() * 500, delay: i * 35, fill: 'backwards'}).onfinish = () => node.remove()
  }
}
