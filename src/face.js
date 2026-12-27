// Маффин придумывается из имени: у одного имени он всегда одинаковый, поэтому друзья видят тебя так же, как ты себя.
// Стиль — ризограф: рисунок кистью поверх цвета, который напечатан чуть мимо контура, и растровые точки вместо тени.
//
// Рисунок лежит в двух слоях. Нижний, тело с печатью, тяжёлый, зато рисуется один раз и дальше только наклоняется.
// Верхний, лицо, — десяток лёгких контуров, их перерисовывают, пока маффин говорит или меняет выражение.

const INK = '#1d0c4a'
const PAPER = '#fffaf0'
const COLORS = ['#ffd83d', '#ff8cc3', '#5fe0a6', '#7cc8ff', '#ff9d52', '#c8a4ff', '#c3e84f', '#ffb3a1']
// Вторая краска спорит с цветом плитки, а не сливается с ним
const [RED, PINK, VIOLET, TEAL, ORANGE, BLUE, YELLOW] = ['#ff4a4f', '#ff4f97', '#6a48f5', '#0db39b', '#ff7a1a', '#2f7bff', '#ffc91f']
const INKS = [[PINK, VIOLET, TEAL, RED, BLUE], [VIOLET, TEAL, RED, BLUE, YELLOW], [PINK, VIOLET, RED, ORANGE, YELLOW], [PINK, RED, ORANGE, VIOLET, YELLOW], [PINK, VIOLET, TEAL, BLUE, YELLOW], [PINK, TEAL, RED, ORANGE, YELLOW], [PINK, VIOLET, RED, BLUE, ORANGE], [VIOLET, TEAL, BLUE, RED, YELLOW]]
const DOUGHS = ['#f8b368', '#ffd79a', '#b5754a', '#f3a55c', '#ffe3b4', '#d88f55']

const hash = name => {
  let h = 2166136261
  for (const c of name.trim().toLowerCase()) h = Math.imul(h ^ c.codePointAt(0), 16777619)
  return (h ^ (h >>> 13)) >>> 0
}
export const colorOf = name => COLORS[hash(name) % COLORS.length]

/** Случайность, одинаковая у одинаковых имён */
const dice = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const mix = (hex, k) => '#' + [1, 3, 5].map(i => {
  const v = parseInt(hex.slice(i, i + 2), 16)
  return Math.round(k > 0 ? v + (255 - v) * k : v * (1 + k)).toString(16).padStart(2, '0')
}).join('')
const n = v => v.toFixed(1)

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const light = c => c.reduce((sum, v, i) => sum + (v / 255) ** 2.2 * [0.2126, 0.7152, 0.0722][i], 0)
const far = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]))
/** Краски ложатся друг на друга и темнеют. Где на глазури пропали бы брови и очки, она печатается чистым цветом поверх теста. */
function glazeOver(hot, dough) {
  if (light(rgb(hot).map((v, i) => v * rgb(dough)[i] / 255)) > 0.15) return {color: hot, blend: ' class="ink"'}
  let color = hot
  while (light(rgb(color)) < 0.2) color = mix(color, 0.06)
  return {color, blend: ''}
}

// ---------- Кисть ----------

const noise = (seed, i) => { const v = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453; return (v - Math.floor(v)) * 2 - 1 }

/** Плавный замкнутый контур через точки */
function blob(points) {
  const mid = (a, b) => `${n((a[0] + b[0]) / 2)} ${n((a[1] + b[1]) / 2)}`
  return `M${mid(points.at(-1), points[0])}${points.map((p, i) => `Q${n(p[0])} ${n(p[1])} ${mid(p, points[(i + 1) % points.length])}`).join('')}Z`
}
const bend = (a, c, b, steps = 8) => Array.from({length: steps + 1}, (_, i) => {
  const [t, s] = [i / steps, 1 - i / steps]
  return [0, 1].map(j => a[j] * s * s + 2 * c[j] * s * t + b[j] * t * t)
})

/** Мазок: толще в середине, тоньше к концам, край чуть дрожит */
function brush(points, width, seed) {
  const [left, right] = [[], []]
  points.forEach((p, i) => {
    const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const [nx, ny] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]
    const t = i / (points.length - 1)
    const w = width / 2 * (0.5 + 0.62 * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.12))) + noise(seed, i) * 0.35
    left.push([p[0] + nx * w, p[1] + ny * w])
    right.unshift([p[0] - nx * w, p[1] - ny * w])
  })
  return blob([...left, ...right])
}
const ellipse = (x, y, rx, ry, seed, rough = 0.5) => blob(Array.from({length: 12}, (_, i) => {
  const a = Math.PI * i / 6
  return [x + Math.cos(a) * rx * 1.03 + noise(seed, i) * rough, y + Math.sin(a) * ry * 1.03 + noise(seed + 9, i) * rough]
}))
const fill = (d, color = INK) => `<path fill="${color}" d="${d}"/>`

// ---------- Тело ----------

const CAPS = [
  'M40 124C12 119 20 84 44 84 40 54 74 34 102 38c30-4 60 16 56 48 24 2 28 35 2 40-40 7-84 6-120-2z',
  'M34 125C20 92 44 37 100 36c58 0 80 54 66 89-42 7-90 7-132 0z',
  'M32 123C14 106 34 90 40 87 33 65 58 56 68 58 73 33 126 31 133 56c14-3 33 10 28 32 15 4 22 24 6 36-45 8-90 8-135-1z',
  'M38 125C6 122 16 90 38 92 22 66 56 58 62 64 58 40 92 26 104 44c16-14 46 0 40 24 18-6 36 14 20 28 18 4 16 26-4 30-40 6-82 6-122-1z',
  'M30 124C22 104 36 98 46 94 52 62 76 30 108 34c34 4 42 38 46 62 12 4 22 14 14 29-46 7-92 7-138-1z'
]
const CUPS = ['M50 126c30 7 70 7 102 0l-14 60c-24 5-50 5-74 0z', 'M46 126c34 7 74 7 108 0-2 22-8 44-20 60-22 5-46 5-68 0-12-16-18-38-20-60z', 'M56 126c28 6 62 6 90 0l-5 60c-26 5-54 5-80 0z']
const PRINTS = [
  '<path stroke-width="3" d="M70 134l6 44M90 136l2 46M112 136l-2 46M132 134l-6 44"/>',
  '<path stroke-width="3.5" d="M54 150l12 9 12-10 12 11 12-11 12 11 12-10 12 9 9-8M58 168l11 8 12-9 11 10 11-10 11 10 11-9 13 7"/>',
  '<g fill="#1d0c4a" stroke="none"><circle cx="72" cy="148" r="4"/><circle cx="94" cy="153" r="4"/><circle cx="116" cy="152" r="4"/><circle cx="138" cy="147" r="4"/><circle cx="82" cy="169" r="4"/><circle cx="104" cy="172" r="4"/><circle cx="125" cy="168" r="4"/></g>',
  '<path stroke-width="3" d="M54 146c30 7 66 7 94 0M58 166c26 7 58 7 86 0"/>'
]
const GLAZES = [
  'M0 0h200v82C150 98 130 58 104 74 80 90 60 60 0 94z',
  'M0 0h200v84c-14 10-24 6-28-4-6-12-18-8-20 2-3 14-18 14-20 0-2-10-14-10-17 0-3 9-15 9-18 0-3-12-15-12-18 0-3 16-19 15-21 1-2-10-14-9-18 1-7 14-26 14-60 2z',
  'M0 0h200v60C170 92 150 82 128 66 104 52 84 88 58 78 36 70 24 92 0 90z',
  'M60 0h80c20 40 34 60 16 74-14 10-20-8-32-6-14 2-10 18-26 14-14-4-12-18-28-14-18 4-30-8-24-28z'
]
const berry = '<path d="M0-26c-2-9 4-14 12-14-1 8-5 13-12 14z" fill="#2ea866"/>'
const TOPS = {
  cherry: '<path d="M2-12C6-30 18-36 30-36" fill="none"/><path d="M28-37c8-10 20-8 24-2-8 8-18 8-24 2z" fill="#3fbf72"/><circle r="15" fill="#ff3b4e"/><path d="M-8-2a9 9 0 0 1 6-6" fill="none" stroke="#fff"/>',
  candle: '<rect x="-6" y="-24" width="12" height="34" rx="2" fill="#fffaf0"/><path d="M-6-10l12-8M-6 2l12-8" stroke="HOT"/><path d="M0-48c10 9 9 20 0 21-9-1-9-12 0-21z" fill="#ffc91f"/>',
  bow: '<path d="M0 0C-14-20-36-20-34-2-34 16-14 14 0 0zM0 0C14-20 36-20 34-2 34 16 14 14 0 0z" fill="HOT"/><circle r="7" fill="#fffaf0"/>',
  berries: `<circle cx="-13" cy="1" r="12" fill="HOT"/><circle cx="13" cy="2" r="12" fill="HOT"/><circle cx="0" cy="-13" r="13" fill="HOT"/>${berry}`,
  sprout: '<path d="M0 8C0-6 0-14-2-22" fill="none"/><path d="M-2-20C-26-18-32-34-30-44-12-46-2-36-2-20z" fill="#3fbf72"/><path d="M-2-20C16-14 28-24 30-36 12-42 0-36-2-20z" fill="#8be3a4"/>',
  pencil: '<g transform="rotate(16)"><path d="M-8 10v-40l8-16 8 16v40z" fill="#ffc91f"/><path d="M-8-30l8-16 8 16-5-3-3 3-3-3z" fill="#fffaf0"/><path d="M0-46l3 7h-6z" fill="#1d0c4a"/><path d="M0-28v36" fill="none" stroke-width="2.5"/></g>',
  flag: '<path d="M-6 10v-54" fill="none"/><path d="M-6-44c14-6 20 6 40-1-3 8-2 16 2 25-18 6-28-5-42 0z" fill="HOT"/><path d="M5-34q8-5 18-1M10-35v11M18-35q-1 8 3 10" fill="none" stroke="#fffaf0" stroke-width="3.5"/>',
  cream: '<path d="M-32 10c-10-16 8-24 14-22-4-16 14-18 20-36 8 14 22 20 14 36 14-2 24 8 16 22-20 8-44 8-64 0z" fill="#fffaf0"/><path d="M-16-10c12 5 22 4 32-3M-8-28c7 2 10 1 15-3" fill="none"/>',
  star: '<path d="M0-42l8 15 17 3-12 12 3 17L0-3l-16 8 3-17-12-12 17-3z" fill="#ffc91f"/>'
}

function body(t, id) {
  const {cap, cup, hot, dough, slip: [sx, sy]} = t
  const colour = t.top.replaceAll('HOT', hot)
  const glaze = glazeOver(hot, mix(dough, 0.12))
  return `<svg class="body" viewBox="-6 -22 212 220" aria-hidden="true"><defs>
    <pattern id="${id}p" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><circle cx="3" cy="3" r="1.7" fill="${hot}"/></pattern>
    <pattern id="${id}q" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-20)"><circle cx="2.5" cy="2.5" r="1.2" fill="${INK}"/></pattern>
    <filter id="${id}w" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence baseFrequency=".035" numOctaves="2" seed="${t.seed % 97}"/><feDisplacementMap in="SourceGraphic" scale="5"/></filter>
    <clipPath id="${id}c"><path d="${cap}"/></clipPath><clipPath id="${id}d"><path d="${cup}"/></clipPath></defs>
  <g filter="url(#${id}w)" stroke-linecap="round" stroke-linejoin="round">
    <path transform="translate(5 4)" fill="${PAPER}" d="${cup}${cap}"/>
    <g class="ink" transform="translate(${sx} ${sy})"><path d="${cup}" fill="${mix(hot, 0.3)}"/><path d="${cap}" fill="${mix(dough, 0.12)}"/></g>
    <g${glaze.blend} clip-path="url(#${id}c)"><path d="${t.glaze}" fill="${glaze.color}" transform="translate(${-sx} ${-sy})"/></g>
    <g class="ink" clip-path="url(#${id}c)"><path d="M132 40C152 90 122 120 88 134h100V40z" fill="url(#${id}p)"/></g>
    <ellipse clip-path="url(#${id}c)" cx="${n(t.at[0] + 48)}" cy="${n(t.at[1] + 2)}" rx="14" ry="10.5" fill="${mix(dough, 0.12)}"/>
    <path clip-path="url(#${id}d)" d="M112 120h50v70h-56z" fill="url(#${id}q)" opacity=".55"/>
    <path clip-path="url(#${id}c)" d="${t.shine}" fill="none" stroke="${PAPER}" stroke-width="5.5"/>
    <g fill="none" stroke="${INK}" stroke-width="4.5"><g clip-path="url(#${id}d)">${t.print}</g><path d="${cup}"/><path d="${cap}"/>
      <g transform="translate(${t.topAt}) scale(.86) rotate(${t.lean})">${colour}</g></g>
  </g></svg>`
}

// ---------- Лицо ----------

const TEETH = ['strip', 'strip', 'rabbit', 'gap', 'fangs', 'tiny']
const EYES = ['bean', 'bean', 'ring', 'odd', 'dot', 'glasses', 'lash']
const NOSES = ['round', 'long', 'wedge', 'button']
const CHEEKS = ['hatch', 'round', 'freckles', 'swirl']

function eyeShape(t, now, side, seed) {
  const x = t.at[0] + side * t.apart + now.x
  const y = t.at[1] - 14 + (side > 0 ? -2 : 0) + now.y
  const shut = now.wink === side ? 1 : now.blink
  const glasses = t.eyes === 'glasses' ? `<path fill="none" stroke="${INK}" stroke-width="4.2" d="${ellipse(x - now.x, y - now.y, 17, 16, 3 + side, 0.8)}"/>` : ''
  const lash = t.eyes === 'lash' ? fill(brush(bend([x + side * 5, y - 6], [x + side * 10, y - 9], [x + side * 13, y - 14], 4), 3.4, seed)) + fill(brush(bend([x + side * 6, y - 1], [x + side * 12, y - 2], [x + side * 15, y - 5], 4), 3, seed + 1)) : ''
  if (now.joy > 0.5) return glasses + fill(brush(bend([x - 10, y + 5], [x, y - 13], [x + 10, y + 5]), 6, seed))
  if (shut > 0.5) return glasses + fill(brush(bend([x - 9, y], [x, y + 5], [x + 9, y - 1]), 5.6, seed))
  const wide = 1 + now.wow * 0.25
  const squash = 1 - now.squint * 0.45
  if (t.eyes === 'ring' || (t.eyes === 'odd' && side < 0)) {
    const r = 12.5 * wide
    return fill(ellipse(x - now.x, y - now.y, r + 3, (r + 3) * squash, seed)) + fill(ellipse(x - now.x, y - now.y, r - 0.6, (r - 0.6) * squash, seed + 2), PAPER)
      + fill(ellipse(x + now.x * 0.1, y + now.y * 0.1, 5.6, 6.6 * squash, seed + 4))
  }
  const [rx, ry] = {dot: [5.4, 5.8], odd: [4.8, 6]}[t.eyes] ?? [5, 9]
  return glasses + fill(ellipse(x, y, rx * wide, ry * wide * squash, seed)) + fill(ellipse(x + 1.6, y - ry * 0.4 * squash, 1.6, 2 * squash, seed + 2, 0.2), PAPER) + lash
}

function mouthShape(t, now, seed) {
  const [cx, cy] = [t.at[0] + 1 + now.x * 0.4, t.at[1] + 10]
  const {open, wide: w, smile} = now
  const [a, b] = [[cx - w, cy - smile * 0.35], [cx + w, cy - 2 - smile * 0.4]]
  const upper = bend(a, [cx, cy + smile * 1.1 - open * 0.15], b, 10)
  if (open < 1.5) {
    const tick = (p, side) => fill(brush(bend([p[0] - side * 1, p[1] - 4], [p[0] + side * 3.5, p[1] - 1], [p[0] + side * 2, p[1] + 4], 4), 3.2, seed + side))
    return fill(brush(upper, 6, seed)) + (smile > 3 ? tick(a, -1) + tick(b, 1) : '')
  }
  const drop = i => Math.sin(Math.PI * i / 10) ** 0.62
  const lower = upper.map(([x, y], i) => [x + (cx - x) * 0.08, y + drop(i) * (open * 1.15)])
  const out = fill(blob([[a[0] - 3.5, a[1] - 2.5], ...upper.map(([x, y], i) => [x, y - 3 + noise(seed, i) * 0.5]), [b[0] + 3.5, b[1] - 2.5], ...lower.map(([x, y], i) => [x, y + 3 + noise(seed + 5, i) * 0.6]).reverse()]))
  const deep = drop(5) * open * 1.15
  // Зубы — вырезанная полоска бумаги под верхней губой, язык — пятно второй краски.
  const band = (from, to, h) => {
    const top = upper.slice(from, to + 1).map(([x, y]) => [x, y + 0.6])
    return fill(blob([...top, ...top.map(([x, y], i) => [x, y + Math.min(h, drop(from + i) * open * 1.15 * 0.62) + noise(seed + 7, i) * 0.4]).reverse()]), PAPER)
  }
  const cut = i => fill(brush(bend(upper[i], [upper[i][0] + 0.5, upper[i][1] + 5], [upper[i][0], upper[i][1] + Math.min(11, deep * 0.6)], 4), 2, seed + i))
  const teeth = {
    strip: () => band(1, 9, 9) + (deep > 12 ? cut(4) + cut(6) : ''),
    rabbit: () => band(3, 5, 14) + band(5, 7, 14) + cut(5),
    gap: () => band(1, 4, 9) + band(6, 9, 9),
    fangs: () => [2, 8].map(i => fill(`M${n(upper[i][0] - 5)} ${n(upper[i][1])}h10l-5 ${n(Math.min(13, deep * 0.8))}z`, PAPER)).join(''),
    tiny: () => band(4, 6, 8)
  }[t.teeth]()
  const tongue = deep > 9 ? fill(blob([...lower.slice(3, 9).map(([x, y]) => [x, y + 0.4]), ...lower.slice(3, 9).map(([x, y], i) => [x, y - Math.sin(Math.PI * (i + 0.6) / 6.2) * deep * 0.36]).reverse()]), t.hot) : ''
  return out + tongue + teeth
}

function nose(t, now, seed) {
  const [x, y] = [t.at[0] + 5 + now.x * 0.7, t.at[1] - 4 + now.y * 0.5]
  const shape = {
    round: ellipse(x, y, 8, 7, seed), button: ellipse(x, y, 5, 4.4, seed),
    long: blob([[x - 6, y - 7], [x + 5, y - 7], [x + 13, y], [x + 8, y + 6], [x - 5, y + 5]]),
    wedge: blob([[x - 2, y - 11], [x + 2, y - 11], [x + 11, y + 4], [x + 5, y + 7], [x - 6, y + 5]])
  }[t.nose]
  // Краска носа тоже напечатана мимо контура
  return `<path fill="${t.hot}" transform="translate(1.6 1.6)" d="${shape}"/><path fill="none" stroke="${INK}" stroke-width="4.2" stroke-linejoin="round" d="${shape}"/>`
}

function cheeks(t, now, seed) {
  const c = t.hot === YELLOW ? ORANGE : mix(t.hot, -0.08) // жёлтый на тесте не виден
  return [-1, 1].map(side => {
    const [x, y] = [t.at[0] + side * 47, t.at[1] + 2]
    if (t.cheek === 'round' || now.joy > 0.5) return `<g opacity=".62">${fill(ellipse(x, y, 9 + now.joy * 2, 6 + now.joy, seed + side), c)}</g>`
    if (t.cheek === 'freckles') return [[-5, -3], [3, -5], [0, 3], [7, 2]].map(([dx, dy], i) => fill(ellipse(x + dx, y + dy, 1.7, 1.7, i, 0.2))).join('')
    if (t.cheek === 'swirl') return `<path fill="none" stroke="${c}" stroke-width="3.4" stroke-linecap="round" d="M${x} ${y}c3-4 8 0 5 4s-12 3-12-4 9-11 15-7"/>`
    return [0, 7, 14].map(d => fill(brush([[x - 9 + d, y - 4], [x - 6 + d, y], [x - 3 + d, y + 5]], 3.6, seed + d), c)).join('')
  }).join('')
}

// Край линий рвёт тот же фильтр, что и у тела: лицо и кекс нарисованы одной кистью.
function paintFace(face) {
  const {t, now, seed} = face
  const brow = (side, up, tilt) => {
    const [x, y] = [t.at[0] + side * (t.apart + 1), t.at[1] - 34 - (t.eyes === 'glasses' ? 3 : 0) - up]
    const lean = side * tilt
    return fill(brush(bend([x - 11, y + 2 - lean], [x, y - 7], [x + 11, y + lean + (side > 0 ? 1 : 0)], 6), t.browWidth, seed + side + 20))
  }
  const stitch = [t.at[0], t.at[1] + 11]
  const stitches = fill(brush([[-23, 1], [-8, -1], [8, 1], [24, -2]].map(([x, y]) => [stitch[0] + x, stitch[1] + y]), 5, 3))
    + [-16, -6, 5, 15].map((x, i) => fill(brush([[stitch[0] + x - 2, stitch[1] - 7], [stitch[0] + x, stitch[1]], [stitch[0] + x + 2, stitch[1] + 6]], 3.4, i))).join('')
  const asleep = [-1, 1].map(side => { const [x, y] = [t.at[0] + side * t.apart, t.at[1] - 13]; return fill(brush(bend([x - 11, y - 1], [x, y + 9], [x + 11, y - 2]), 5.8, side + 5)) }).join('')
  face.svg.innerHTML = `<g filter="url(#${face.id}w)">${cheeks(t, now, 1)}<g class="eyes">${eyeShape(t, now, -1, seed)}${eyeShape(t, now, 1, seed + 3)}</g><g class="closed">${asleep}</g>
    ${brow(-1, now.left, now.tilt)}${brow(1, now.right, now.tilt)}<g class="mouth">${mouthShape(t, now, seed)}</g><g class="zip">${stitches}</g>${nose(t, now, 2)}</g>`
  // Тело пружинит от голоса. Это только сдвиг готовой картинки, печать заново не считается.
  face.whole.style.transform = `rotate(${n(now.sway)}deg) scale(${(1 - now.bounce * 0.02).toFixed(3)}, ${(1 + now.bounce * 0.035).toFixed(3)})`
}

export function drawFace(box, name) {
  if (box.dataset.name === name) return
  box.dataset.name = name
  const seed = hash(name)
  const roll = dice(seed)
  const one = list => list[Math.floor(roll() * list.length)]
  const kind = one([...CAPS.keys()])
  const t = {
    seed, cap: CAPS[kind], cup: one(CUPS), print: one(PRINTS), glaze: one(GLAZES), top: one(Object.values(TOPS)),
    hot: one(INKS[seed % COLORS.length]), dough: one(DOUGHS), eyes: one(EYES), nose: one(NOSES), cheek: one(CHEEKS), teeth: one(TEETH),
    slip: [one([-5, -4, 4]), one([2, 3, 4])], lean: Math.round(roll() * 16 - 8), shine: ['M62 55c5-6 11-9 20-10', 'M54 60c5-9 12-14 21-17', 'M73 51c3-6 8-9 15-10', 'M69 49c4-5 9-8 16-8', 'M69 54c4-7 9-11 16-13'][kind], topAt: [[102, 38], [100, 35], [100, 40], [100, 37], [108, 34]][kind].join(' '),
    // Лицо у всех сидит чуть по-разному: ближе, шире, ниже.
    at: [97 + roll() * 6, 96 + roll() * 4], apart: 24 + roll() * 7, browWidth: 5.2 + roll() * 3.2, smile: 6 + roll() * 6, grin: roll() < 0.4
  }
  // Тесто цвета плитки сливалось бы с ней: берём соседнее.
  while (far(t.dough, COLORS[seed % COLORS.length]) < 35) t.dough = DOUGHS[(DOUGHS.indexOf(t.dough) + 1) % DOUGHS.length]
  const id = `f${crypto.randomUUID().slice(0, 8)}`
  // Имя в разметку не попадает: только заготовки, выбранные по хэшу.
  box.innerHTML = `<div class="face">${body(t, id)}<svg class="look" viewBox="-6 -22 212 220" aria-hidden="true"></svg></div>`
  const rest = {open: 0, wide: 23, smile: t.smile, joy: 0, wow: 0, squint: 0, left: 0, right: 0, tilt: 0, x: 0, y: 0, sway: 0, bounce: 0}
  box.face = {t, id, box, whole: box.firstElementChild, svg: box.querySelector('.look'), now: {...rest, blink: 0, wink: 0}, to: {...rest}, seed: 1, feel: 'calm', level: 0, beat: 0}
  paintFace(box.face)
}

// ---------- Движение ----------

const MOODS = {
  calm: {},
  joy: {joy: 1, left: 5, right: 6, bounce: 0.9},
  wow: {wow: 1, left: 9, right: 10},
  doubt: {left: 9, right: -3, tilt: 2, squint: 0.5, sway: -3},
  think: {left: -2, right: 2, tilt: 3, squint: 0.4, x: 4, y: -4, sway: 2}
}
const still = matchMedia('(prefers-reduced-motion: reduce)')
const awake = new Set()
let ticker = null

/** Куда лицу двигаться при нынешней громкости и настроении */
function aim(face) {
  const {level, to, t} = face
  const mood = MOODS[face.feel]
  for (const key of ['joy', 'wow', 'squint', 'left', 'right', 'tilt', 'sway', 'bounce']) to[key] = mood[key] ?? 0
  const [x, y] = face.gaze ?? [mood.x ?? 0, mood.y ?? 0]
  Object.assign(to, {x, y})
  if (level > 0) {
    // Громкость открывает рот, а ширина гуляет, будто звуки разные: «а», «о», «и».
    const loud = Math.min(1, 0.25 + level * 6)
    if (!(face.hold-- > 0)) {
      face.hold = 1 + Math.floor(Math.random() * 2)
      face.sound = [[1, 1], [0.6, 1.1], [1.2, 0.55], [0.85, 0.8]][Math.floor(Math.random() * 4)]
      face.swing = (Math.random() - 0.5) * 5
    }
    Object.assign(to, {open: 5 + loud * 12 * face.sound[1], wide: 23 * face.sound[0], smile: face.feel === 'joy' ? 10 : 5})
    to.left += loud * 4
    to.right += loud * 5
    if (!still.matches) { to.bounce += loud; to.sway += face.swing * loud }
  } else {
    [to.open, to.wide, to.smile] = {joy: [t.grin ? 15 : 10, 27, 12], wow: [9, 9, 0], doubt: [0, 17, -3], think: [0, 14, 0]}[face.feel] ?? [0, 23, t.smile]
  }
}

function tick() {
  for (const face of awake) {
    if (!face.box.isConnected || face.box.face !== face) { awake.delete(face); continue }
    aim(face)
    let moving = face.level > 0
    for (const key in face.to) {
      const gap = face.to[key] - face.now[key]
      if (Math.abs(gap) > 0.12) { face.now[key] += gap * 0.62; moving = true } else face.now[key] = face.to[key]
    }
    // Рисунок «дышит», как в рукодельной анимации: пока лицо живое, контур каждые три кадра наводят заново.
    if (!still.matches && ++face.beat % 3 === 0) face.seed = face.seed % 3 + 1
    paintFace(face)
    // Лицо успокоилось — рисование прекращается: молчащие маффины ничего не стоят.
    if (!moving) awake.delete(face)
  }
  if (!awake.size) { clearInterval(ticker); ticker = null }
}
function wake(face) {
  awake.add(face)
  // 16 кадров в секунду: для рисованного чаще не нужно.
  ticker ??= setInterval(tick, 62)
}

export function openMouth(box, level) {
  const {face} = box
  if (!face) return
  const loud = level > 0.012 ? level : 0
  if (!loud && !face.level) return
  face.level = loud
  // Повысил голос — брови вверх.
  if (loud > 0.16 && face.feel === 'calm' && !still.matches) show(box, 'wow', 500)
  else if (loud && ['think', 'doubt'].includes(face.feel)) face.feel = 'calm'
  wake(face)
}

function show(box, mood, time) {
  const {face} = box
  face.feel = mood
  wake(face)
  clearTimeout(face.timer)
  face.timer = setTimeout(() => { face.feel = 'calm'; wake(face) }, time)
}

/** Лицо радуется: сыграл звук */
export const cheer = box => box.face && show(box, 'joy', 1800)

/** Смотрит в сторону (x, y), каждое от -1 до 1. Через time мс снова прямо. */
export function lookAt(box, x, y, time = 0) {
  const {face} = box
  if (!face) return
  face.gaze = [x * 6, y * 5]
  wake(face)
  clearTimeout(face.eyeTimer)
  if (time) face.eyeTimer = setTimeout(() => { face.gaze = null; wake(face) }, time)
}

function blink(face, side = 0) {
  if (side) face.now.wink = side
  else face.now.blink = 1
  paintFace(face)
  setTimeout(() => { face.now.wink = face.now.blink = 0; paintFace(face) }, side ? 320 : 120)
}

// Раз в полторы секунды каждое видимое лицо может что-то сделать: моргнуть, оглянуться, задуматься.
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
      lookAt(box, dx / l, dy / l, 2600)
    } else if (!lobby && chance < 0.65) lookAt(box, Math.random() * 2 - 1, Math.random() * 1.4 - 0.7, 900 + Math.random() * 900)
    else if (chance > 0.94 && !face.level) blink(face, Math.random() < 0.5 ? -1 : 1)
    else if (chance > 0.86 && !face.level && face.feel === 'calm') show(box, ['joy', 'doubt', 'think'][Math.floor(Math.random() * 3)], 1500)
  }
}, 1600)
