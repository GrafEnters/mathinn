// Маффин придумывается из имени: у одного имени он всегда одинаковый, поэтому друзья видят тебя так же, как ты себя.

const COLORS = ['#ffd83d', '#ff8cc3', '#5fe0a6', '#7cc8ff', '#ff9d52', '#c8a4ff', '#c3e84f', '#ffb3a1']

const hash = name => {
  let h = 2166136261
  for (const c of name.trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0), 16777619)
  return (h ^ (h >>> 13)) >>> 0
}
const pick = (list, seed, shift) => list[(seed >>> shift) % list.length]

export const colorOf = name => pick(COLORS, hash(name), 0)

// Глаз: [центр x, полуширина, полувысота, радиус радужки]
const EYES = [
  {eyes: [[69, 19, 21, 11.5], [131, 19, 21, 11.5]]},
  {eyes: [[70, 23, 23, 12.5], [131, 16, 17, 10]]},
  {eyes: [[78, 19, 25, 12], [122, 19, 25, 12]]},
  {eyes: [[69, 18, 22, 15], [131, 18, 22, 15]], lash: true},
  {eyes: [[68, 19, 19, 11], [132, 19, 19, 11]], glasses: true},
  {eyes: [[69, 21, 20, 11.5], [131, 21, 20, 11.5]], base: 0.28}
]
const IRIS = ['#2f7bff', '#14a86a', '#a3581f', '#8a4be0', '#1597a8']
const BROWS = [
  ['M54 32q15-7 30 0', 'M116 32q15-7 30 0'],
  ['M50 34q18-11 36-3', 'M114 31q18-8 36 3'],
  ['M52 31q17-3 32 3', 'M148 31q-17-3-32 3'],
  ['M52 33h32', 'M114 27q17-9 34 1']
]
const EXTRAS = [
  '<path class="ink" d="M100 91c-9-9-28-7-36 5 13 5 28 4 36-1 8 5 23 6 36 1-8-12-27-14-36-5z"/>',
  '<g class="blush"><ellipse cx="42" cy="94" rx="13" ry="8"/><ellipse cx="158" cy="94" rx="13" ry="8"/></g>',
  '<g class="ink"><circle cx="44" cy="90" r="2.6"/><circle cx="54" cy="97" r="2.6"/><circle cx="42" cy="101" r="2.6"/><circle cx="156" cy="90" r="2.6"/><circle cx="146" cy="97" r="2.6"/><circle cx="158" cy="101" r="2.6"/></g>',
  ''
]
const DOUGH = ['#ffe3b0', '#ffd2a1', '#fff0d2', '#f3c39a']
const LIDS = ['#f6cd8a', '#f5b87c', '#f0d7a4', '#dfa577']
// Украшение верхушки
const TOPS = [
  '<path class="line" d="M102-40c2-16 12-24 26-26"/><circle class="cherry" cx="100" cy="-32" r="15"/><circle class="white" cx="95" cy="-37" r="4"/>',
  '<g class="sprinkles"><path stroke="#ff5d73" d="M60 2l9 5"/><path stroke="#2f7bff" d="M88-14l3 10"/><path stroke="#14a86a" d="M116-12l-7 7"/><path stroke="#a34dff" d="M140 4l-9 3"/><path stroke="#ff8a1f" d="M36 22l8-5"/><path stroke="#ff5d73" d="M164 24l-6-8"/></g>',
  '<g class="chips"><circle cx="58" cy="4" r="7"/><circle cx="90" cy="-14" r="6"/><circle cx="122" cy="-8" r="7"/><circle cx="154" cy="14" r="6"/><circle cx="30" cy="30" r="5"/></g>',
  '<path class="cream" d="M48 8c-8-18 12-26 22-24-2-18 22-22 30-36 6 16 32 16 30 36 12-2 30 8 22 24-18 14-86 14-104 0z"/>'
]
// Верхние зубы: [сдвиг от середины, ширина, высота]
const TEETH = [
  [[-27, 11, 8], [-16, 11, 10], [-5.5, 11, 11.5], [5.5, 11, 11.5], [16, 11, 10], [27, 11, 8]],
  [[-18, 10, 7], [-6.5, 13, 15], [6.5, 13, 15], [18, 10, 7]],
  [[-27, 10, 8], [-17, 10, 9.5], [-7, 10, 11], [7, 10, 11], [17, 10, 9.5], [27, 10, 8]],
  [[-27, 10, 8], [-17, 10, 15], [-6, 12, 9], [6, 12, 9], [17, 10, 15], [27, 10, 8]]
]
const MOUTH = 112

const tooth = (x, y, w, h, up) => {
  const r = Math.min(w, h) * 0.38
  const [l, t] = [x - w / 2, up ? y - 6 : y]
  return `<rect class="tooth" x="${l}" y="${t}" width="${w}" height="${h + 6}" rx="${r}"/>`
}

export function drawFace(box, name) {
  if (box.dataset.name === name) return
  box.dataset.name = name
  const seed = hash(name)
  const id = `f${crypto.randomUUID().slice(0, 8)}`
  const look = pick(EYES, seed, 9)
  const iris = pick(IRIS, seed, 16)
  const lid = pick(LIDS, seed, 24)
  const eyes = look.eyes.map(([x, rx, ry, r], i) => {
    const out = i ? 1 : -1
    return `<clipPath id="${id}e${i}"><ellipse cx="${x}" cy="62" rx="${rx}" ry="${ry}"/></clipPath>
    <g class="eye"><g clip-path="url(#${id}e${i})"><ellipse class="white" cx="${x}" cy="62" rx="${rx}" ry="${ry}"/>
      <g class="pupil"><circle cx="${x}" cy="63" r="${r}" fill="${iris}"/><circle cx="${x}" cy="63" r="${r}" fill="none" stroke="#1d0c4a" stroke-opacity=".45" stroke-width="2.5"/>
        <circle class="ink" cx="${x}" cy="63" r="${r * 0.56}"/><circle class="white" cx="${x + r * 0.36}" cy="${63 - r * 0.42}" r="${r * 0.3}"/><circle class="white" cx="${x - r * 0.4}" cy="${63 + r * 0.42}" r="${r * 0.15}"/></g>
      <ellipse class="shade" cx="${x}" cy="${62 - ry}" rx="${rx * 1.1}" ry="${ry * 0.42}"/>
      <rect class="low" x="${x - rx - 6}" y="${62 - ry}" width="${rx * 2 + 12}" height="${ry * 2}" rx="${rx * 0.9}" fill="${lid}"/>
      <rect class="lid" x="${x - rx - 6}" y="${61 - ry}" width="${rx * 2 + 12}" height="${ry * 2 + 2}" fill="${lid}"/></g>
      <ellipse class="rim" cx="${x}" cy="62" rx="${rx}" ry="${ry}"/>
      ${look.lash ? `<path class="lash" d="M${x + out * rx * 0.95} ${62 - ry * 0.4}l${out * 9}-5M${x + out * rx * 0.72} ${62 - ry * 0.74}l${out * 7}-8"/>` : ''}</g>`
  }).join('')
  const [left, right] = pick(BROWS, seed, 5)
  // Имя в разметку не попадает: только заготовки, выбранные по хэшу.
  box.innerHTML = `<svg class="face" viewBox="-46 -72 292 300" aria-hidden="true" style="--base:${look.base ?? 0}">
    <path class="cup" d="M8 124 34 214q66 14 132 0l26-90z"/><path class="pleats" d="M43 146l9 55M81 148l4 57M119 148l-4 57M157 146l-9 55"/>
    <path class="dough" fill="${pick(DOUGH, seed, 24)}" d="M-8 120C-34 98-22 58 6 52 8 4 56-26 100-26s92 30 94 78c28 6 40 46 14 68-20 24-196 24-216 0z"/>
    ${pick(TOPS, seed, 11)}
    <g class="cheeks"><ellipse cx="38" cy="94" rx="15" ry="9"/><ellipse cx="162" cy="94" rx="15" ry="9"/></g>
    <g class="eyes">${eyes}</g>
    ${look.glasses ? '<path class="line" d="M42 62a26 26 0 1 0 52 0a26 26 0 1 0-52 0M106 62a26 26 0 1 0 52 0a26 26 0 1 0-52 0M94 58q6-5 12 0"/>' : ''}
    <path class="brow left" d="${left}"/><path class="brow right" d="${right}"/>${pick(EXTRAS, seed, 14)}
    <path class="closed line" d="M50 62q18 12 36 0M114 62q18 12 36 0"/>
    <clipPath id="${id}m"><path class="shape"/></clipPath>
    <g class="mouth"><g class="inside" clip-path="url(#${id}m)"><rect class="hole" x="55" y="95" width="90" height="60"/>
      <g class="down">${[-16, -5.5, 5.5, 16].map(x => tooth(100 + x, 0, 10.5, 8, false)).join('')}</g>
      <ellipse class="tongue" cx="102" cy="0" rx="19" ry="12"/>
      <g class="up">${pick(TEETH, seed, 21).map(([x, w, h]) => tooth(100 + x, 0, w, h, true)).join('')}</g></g>
      <path class="lips"/></g>
    <path class="zip line" d="M70 116h60M78 109v14M89 109v14M100 109v14M111 109v14M122 109v14"/>
  </svg>`
  const part = selector => box.querySelector(selector)
  const svg = part('svg')
  box.face = {
    svg, shape: part('.shape'), lips: part('.lips'), inside: part('.inside'), up: part('.up'), down: part('.down'), tongue: part('.tongue'),
    eyes: [...box.querySelectorAll('.eye')],
    // Характер: у одного улыбка широкая, у другого сдержанная, а кто-то улыбается с зубами.
    smile: pick([13, 8, 17], seed, 18), grin: seed >>> 26 & 1,
    now: {open: 0, wide: 26, smile: 10}, to: {}, feel: 'calm', level: 0
  }
  aim(box.face)
  Object.assign(box.face.now, box.face.to)
  shapeMouth(box.face)
}

// ---------- Рот ----------

/** Рот — это верхняя и нижняя дуги. open: на сколько открыт, wide: полуширина, smile: на сколько подняты уголки. */
function shapeMouth({now, shape, lips, inside, up, down, tongue}) {
  const n = v => v.toFixed(1)
  const {open, wide, smile} = now
  const [l, r, y] = [100 - wide, 100 + wide, MOUTH - smile * 0.45]
  const top = y + smile * 1.5 - open * 0.25
  const bottom = y + smile * 1.5 + open * 1.9
  const shut = open < 1.5
  inside.style.display = shut ? 'none' : ''
  const upper = `M${n(l)} ${n(y)}Q100 ${n(top)} ${n(r)} ${n(y)}`
  // Нижняя губа круглее верхней.
  const lower = `C${n(r - wide * 0.12)} ${n(y + (bottom - y) * 0.75)} ${n(l + wide * 0.12)} ${n(y + (bottom - y) * 0.75)} ${n(l)} ${n(y)}Z`
  lips.setAttribute('d', shut ? upper : upper + lower)
  if (shut) return
  shape.setAttribute('d', upper + lower)
  const lipTop = (y + top) / 2
  const lipBottom = y + (bottom - y) * 0.5625
  const deep = lipBottom - lipTop
  // Зубы держатся за губы: верхние почти на месте, нижние едут с челюстью и видны, только когда рот широко открыт.
  up.setAttribute('transform', `translate(0 ${n(lipTop - Math.max(0, 9 - deep * 0.5))})`)
  down.setAttribute('transform', `translate(0 ${n(lipBottom - Math.min(6, Math.max(0, deep - 17)))})`)
  tongue.setAttribute('cy', n(lipBottom + 6 - Math.min(5, deep * 0.12)))
}

const MOODS = {
  calm: {},
  joy: {'--low': 0.34, '--glow': 0.45, '--brow-left': '-5px', '--brow-right': '-5px'},
  wow: {'--brow-left': '-11px', '--brow-right': '-11px'},
  doubt: {'--brow-left': '-10px', '--brow-right': '3px', '--tilt': '3deg', '--lid': 0.16},
  think: {'--brow-left': '3px', '--brow-right': '3px', '--tilt': '7deg', '--lid': 0.2}
}
const KEYS = ['--low', '--glow', '--brow-left', '--brow-right', '--tilt', '--lid']

function feel(face, mood) {
  if (face.feel === mood) return
  face.feel = mood
  for (const key of KEYS) {
    const v = MOODS[mood][key]
    if (v === undefined) face.svg.style.removeProperty(key)
    else face.svg.style.setProperty(key, v)
  }
}

/** Куда рту двигаться при нынешней громкости и настроении */
function aim(face) {
  const {level, to, smile, grin} = face
  if (level > 0) {
    // Громкость открывает рот, а ширина гуляет, будто звуки разные: «а», «о», «и».
    const loud = Math.min(1, 0.2 + level * 6)
    if (!(face.hold-- > 0)) {
      face.hold = 1 + Math.floor(Math.random() * 2)
      face.sound = [[1, 1], [0.62, 1.15], [1.18, 0.55], [0.85, 0.8]][Math.floor(Math.random() * 4)]
    }
    const [wide, open] = face.sound
    Object.assign(to, {open: 3 + loud * 20 * open, wide: 25 * wide, smile: face.feel === 'joy' ? 11 : 5})
  } else {
    const shape = {joy: [grin ? 13 : 9, 31, 17], wow: [11, 12, 1], doubt: [0, 19, -2], think: [0, 15, 1]}[face.feel] ?? [0, 25, smile]
    ;[to.open, to.wide, to.smile] = shape
  }
}

function step(face) {
  face.frame = 0
  let moving = false
  for (const key of ['open', 'wide', 'smile']) {
    const gap = face.to[key] - face.now[key]
    if (Math.abs(gap) > 0.3) { face.now[key] += gap * 0.4; moving = true } else face.now[key] = face.to[key]
  }
  shapeMouth(face)
  // Как только рот принял форму, рисование прекращается: молчащие лица ничего не стоят.
  if (moving) face.frame = requestAnimationFrame(() => step(face))
}
const move = face => {
  aim(face)
  if (['open', 'wide', 'smile'].some(key => face.to[key] !== face.now[key])) face.frame ||= requestAnimationFrame(() => step(face))
}

const still = matchMedia('(prefers-reduced-motion: reduce)')

export function openMouth(box, level) {
  const {face} = box
  if (!face) return
  const loud = level > 0.012 ? level : 0
  if (!loud && !face.level) return
  const began = loud && !face.level
  face.level = loud
  box.classList.toggle('talking', loud > 0)
  // Повысил голос — брови вверх.
  if (loud > 0.16 && face.feel === 'calm' && !still.matches) show(box, 'wow', 500)
  else if (began && face.feel === 'think') feel(face, 'calm')
  move(face)
}

function show(box, mood, time) {
  const {face} = box
  feel(face, mood)
  move(face)
  clearTimeout(face.timer)
  face.timer = setTimeout(() => { feel(face, 'calm'); move(face) }, time)
}

/** Лицо радуется: сыграл звук */
export const cheer = box => box.face && show(box, 'joy', 1800)

// ---------- Мимика сама по себе ----------

function blink(face, eyes = face.eyes) {
  for (const eye of eyes) eye.classList.add('wink')
  setTimeout(() => { for (const eye of eyes) eye.classList.remove('wink') }, eyes.length > 1 ? 120 : 320)
}

function glance(box, x, y, time) {
  box.style.setProperty('--look', `${x.toFixed(1)}px, ${y.toFixed(1)}px`)
  clearTimeout(box.face.eyeTimer)
  box.face.eyeTimer = setTimeout(() => box.style.removeProperty('--look'), time)
}

// Раз в полторы секунды одно случайное лицо что-то делает. Бесконечная анимация заставляла бы рисовать страницу всё время.
setInterval(() => {
  if (document.hidden || still.matches) return
  const boxes = [...document.querySelectorAll('.tile:not(.has-video) .avatar, #my-face')].filter(b => b.face && b.checkVisibility())
  const speaker = document.querySelector('.tile.speaking')
  for (const box of boxes) {
    const {face} = box
    const lobby = box.id === 'my-face'
    const tile = box.closest('.tile')
    if (tile?.classList.contains('deaf')) continue
    const chance = Math.random()
    if (chance < 0.45) blink(face)
    // Слушают того, кто говорит.
    else if (speaker && tile && speaker !== tile && chance < 0.85) {
      const [a, b] = [tile.getBoundingClientRect(), speaker.getBoundingClientRect()]
      const [dx, dy] = [b.x + b.width / 2 - a.x - a.width / 2, b.y + b.height / 2 - a.y - a.height / 2]
      const l = Math.hypot(dx, dy) || 1
      glance(box, dx / l * 7, dy / l * 7, 2600)
    } else if (!lobby && chance < 0.65) glance(box, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 9, 900 + Math.random() * 900)
    else if (chance > 0.94 && !face.level) blink(face, [face.eyes[Math.round(Math.random())]])
    else if (chance > 0.86 && !face.level && face.feel === 'calm') show(box, ['joy', 'doubt', 'think'][Math.floor(Math.random() * 3)], 1500)
  }
}, 1600)
