// Маффин придумывается из имени: у одного имени он всегда одинаковый, поэтому друзья видят тебя так же, как ты себя.

const COLORS = ['#ffd83d', '#ff8cc3', '#5fe0a6', '#7cc8ff', '#ff9d52', '#c8a4ff', '#c3e84f', '#ffb3a1']

const hash = name => {
  let h = 2166136261
  for (const c of name.trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0), 16777619)
  return (h ^ (h >>> 13)) >>> 0
}
const pick = (list, seed, shift) => list[(seed >>> shift) % list.length]

export const colorOf = name => pick(COLORS, hash(name), 0)

const eye = (x, rx, ry) => `<g class="eye"><ellipse class="white" cx="${x}" cy="62" rx="${rx}" ry="${ry}"/><circle class="pupil" cx="${x}" cy="62" r="7"/></g>`
const EYES = [
  eye(70, 17, 19) + eye(130, 17, 19),
  eye(72, 22, 22) + eye(130, 14, 14),
  eye(80, 19, 24) + eye(120, 19, 24),
  '<g class="eye"><ellipse class="ink" cx="70" cy="62" rx="13" ry="17"/><circle class="white" cx="75" cy="55" r="5"/></g><g class="eye"><ellipse class="ink" cx="130" cy="62" rx="13" ry="17"/><circle class="white" cx="135" cy="55" r="5"/></g>',
  eye(68, 18, 18) + eye(132, 18, 18) + '<path class="line" d="M42 62a26 26 0 1 0 52 0a26 26 0 1 0-52 0M106 62a26 26 0 1 0 52 0a26 26 0 1 0-52 0M94 58q6-5 12 0"/>'
]
const BROWS = [
  '',
  '<path class="line" d="M50 34q18-10 36-2M114 32q18-8 36 2"/>',
  '<path class="line" d="M50 28l36 9M150 28l-36 9"/>',
  '<path class="line" d="M50 36h36M114 24q18-8 36 2"/>'
]
const EXTRAS = [
  '<path class="ink" d="M100 90c-9-10-30-8-38 6 14 6 30 5 38-1 8 6 24 7 38 1-8-14-29-16-38-6z"/>',
  '<g class="blush"><ellipse cx="42" cy="94" rx="13" ry="8"/><ellipse cx="158" cy="94" rx="13" ry="8"/></g>',
  '<g class="ink"><circle cx="44" cy="88" r="2.6"/><circle cx="54" cy="95" r="2.6"/><circle cx="42" cy="99" r="2.6"/><circle cx="156" cy="88" r="2.6"/><circle cx="146" cy="95" r="2.6"/><circle cx="158" cy="99" r="2.6"/></g>',
  ''
]
const DOUGH = ['#ffe3b0', '#ffd2a1', '#fff0d2', '#f3c39a']
// Украшение верхушки
const TOPS = [
  '<path class="line" d="M102-40c2-16 12-24 26-26"/><circle class="cherry" cx="100" cy="-32" r="15"/><circle class="white" cx="95" cy="-37" r="4"/>',
  '<g class="sprinkles"><path stroke="#ff5d73" d="M60 2l9 5"/><path stroke="#2f7bff" d="M88-14l3 10"/><path stroke="#14a86a" d="M116-12l-7 7"/><path stroke="#a34dff" d="M140 4l-9 3"/><path stroke="#ff8a1f" d="M36 22l8-5"/><path stroke="#ff5d73" d="M164 24l-6-8"/></g>',
  '<g class="chips"><circle cx="58" cy="4" r="7"/><circle cx="90" cy="-14" r="6"/><circle cx="122" cy="-8" r="7"/><circle cx="154" cy="14" r="6"/><circle cx="30" cy="30" r="5"/></g>',
  '<path class="cream" d="M48 8c-8-18 12-26 22-24-2-18 22-22 30-36 6 16 32 16 30 36 12-2 30 8 22 24-18 14-86 14-104 0z"/>'
]
const TEETH = ['', '<rect class="white" x="82" y="100" width="36" height="8" rx="2"/>', '<rect class="white" x="93" y="100" width="14" height="11" rx="2"/>']

export function drawFace(box, name) {
  if (box.dataset.name === name) return
  box.dataset.name = name
  const seed = hash(name)
  const id = `mouth-${crypto.randomUUID()}`
  // Имя в разметку не попадает: только заготовки, выбранные по хэшу.
  box.innerHTML = `<svg class="face" viewBox="-46 -72 292 300" aria-hidden="true">
    <path class="cup" d="M8 124 34 214q66 14 132 0l26-90z"/><path class="pleats" d="M43 146l9 55M81 148l4 57M119 148l-4 57M157 146l-9 55"/>
    <path class="dough" fill="${pick(DOUGH, seed, 24)}" d="M-8 120C-34 98-22 58 6 52 8 4 56-26 100-26s92 30 94 78c28 6 40 46 14 68-20 24-196 24-216 0z"/>
    ${pick(TOPS, seed, 11)}
    <clipPath id="${id}"><ellipse class="jaw" cx="100" cy="116" rx="26" ry="20"/></clipPath>
    ${pick(BROWS, seed, 5)}<g class="eyes">${pick(EYES, seed, 9)}</g>${pick(EXTRAS, seed, 14)}
    <path class="closed line" d="M50 58q18 12 36 0M114 58q18 12 36 0"/>
    <path class="smile line" d="M74 112q26 ${pick([16, 8, 20], seed, 18)} 52 0"/>
    <g class="mouth" clip-path="url(#${id})"><rect class="ink" x="70" y="94" width="60" height="44"/><ellipse class="tongue" cx="104" cy="136" rx="17" ry="11"/>${pick(TEETH, seed, 21)}</g>
    <path class="zip line" d="M70 116h60M78 109v14M89 109v14M100 109v14M111 109v14M122 109v14"/>
  </svg>`
  box.jaw = box.querySelector('.jaw')
  box.openness = null
}

export function openMouth(box, level) {
  // Десяти положений рта хватает, а браузер не перерисовывает лицо без нужды.
  const open = level > 0.012 ? Math.min(10, Math.ceil(2 + level * 60)) / 10 : 0
  if (box.openness === open) return
  box.openness = open
  if (box.jaw) box.jaw.style.transform = `scale(${0.7 + open * 0.4}, ${open})`
  box.classList.toggle('talking', open > 0)
}

// Моргает по одному лицу за раз. Бесконечная CSS-анимация заставляла бы рисовать страницу 60 раз в секунду.
const still = matchMedia('(prefers-reduced-motion: reduce)')
setInterval(() => {
  if (document.hidden || still.matches) return
  const faces = document.querySelectorAll('.tile:not(.has-video) .face .eyes, #my-face .eyes')
  const eyes = faces[Math.floor(Math.random() * faces.length)]
  eyes?.checkVisibility() && eyes.animate([{transform: 'none'}, {transform: 'scaleY(.08)'}, {transform: 'none'}], 170)
}, 1700)
