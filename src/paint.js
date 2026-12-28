// Рисование объектов на холсте. Контуры считаются один раз и хранятся, пока объект не изменится.

const FONT = "600 1px 'Golos Text Variable', 'Segoe UI', sans-serif"
const fontOf = size => FONT.replace('1px', `${size}px`)
const paths = new WeakMap()
const boxes = new WeakMap()
const memo = (cache, key, make) => {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key)
}

function poly(path, d, close) {
  path.moveTo(d[0], d[1])
  for (let i = 2; i < d.length; i += 2) path.lineTo(d[i], d[i + 1])
  if (close) path.closePath()
}

/** Примитивы из solid.js: k переводит единицы фигуры в пиксели, толщина линий и подписи умножаются на s. */
export function paintSolid(ctx, items, x, y, k, s = 1) {
  ctx.save()
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const at = d => d.map((v, i) => (i % 2 ? y : x) + v * k)
  for (const o of items) {
    ctx.globalAlpha = o.a ?? 1
    if (o.k === 'f' || o.k === 'l') {
      const path = new Path2D()
      for (const d of o.d) poly(path, at(d))
      if (o.k === 'f') {
        ctx.fillStyle = o.c
        ctx.fill(path, o.eo ? 'evenodd' : 'nonzero')
      } else {
        ctx.strokeStyle = o.c
        ctx.lineWidth = o.w * s
        ctx.setLineDash(o.dash ? [7 * s, 6 * s] : [])
        ctx.stroke(path)
      }
    } else if (o.k === 'o') {
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(x + o.x * k, y + o.y * k, o.r * s, 0, 7)
      ctx.fillStyle = o.c
      ctx.fill()
      ctx.strokeStyle = '#1d0c4a'
      ctx.lineWidth = 2.2 * s
      ctx.stroke()
    } else if (o.v) {
      ctx.setLineDash([])
      ctx.font = fontOf(19 * s)
      const [tx, ty] = [x + o.x * k + o.dx * 19 * s, y + o.y * k + o.dy * 19 * s]
      ctx.lineWidth = 5 * s
      ctx.strokeStyle = '#fbf8ff'
      ctx.strokeText(o.v, tx, ty)
      ctx.fillStyle = o.c
      ctx.fillText(o.v, tx, ty)
    }
  }
  ctx.restore()
}

export const inkPath = p => {
  const path = new Path2D()
  path.moveTo(p[0], p[1])
  if (p.length < 6) path.lineTo(p[2] ?? p[0] + 0.01, p[3] ?? p[1])
  for (let i = 2; i < p.length - 2; i += 2) path.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2)
  if (p.length >= 6) path.lineTo(p[p.length - 2], p[p.length - 1])
  return path
}

function shapePath(o) {
  const [x1, y1, x2, y2] = o.a
  const path = new Path2D()
  if (o.t === 'rect') path.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1))
  else if (o.t === 'oval') path.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2, 0, 0, 7)
  else if (o.t === 'tri') poly(path, [(x1 + x2) / 2, y1, x2, y2, x1, y2], true)
  else {
    poly(path, o.a)
    if (o.t === 'arrow') {
      const turn = Math.atan2(y2 - y1, x2 - x1)
      const size = Math.min(10 + o.w * 2.5, Math.hypot(x2 - x1, y2 - y1))
      poly(path, [x2 - size * Math.cos(turn - 0.5), y2 - size * Math.sin(turn - 0.5), x2, y2, x2 - size * Math.cos(turn + 0.5), y2 - size * Math.sin(turn + 0.5)])
    }
  }
  return path
}

export const outline = o => memo(paths, o, () => (o.t === 'pen' ? inkPath(o.p) : shapePath(o)))

const ruler = document.createElement('canvas').getContext('2d')
export function textSize(v, s) {
  ruler.font = fontOf(s)
  const lines = v.split('\n')
  return [Math.max(s * 0.5, ...lines.map(l => ruler.measureText(l).width)), lines.length * s * 1.3]
}

const pictures = new Map()
const waiting = new Set()
/** Возвращает функцию, которая отписывает */
export const whenPictureLoads = handler => { waiting.add(handler); return () => waiting.delete(handler) }

/** Файл с картинкой -> {src, w, h}: ужатая до разумного размера, на белом */
export async function readPicture(file) {
  const bitmap = await createImageBitmap(file)
  const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * k))
  canvas.height = Math.max(1, Math.round(bitmap.height * k))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return {src: canvas.toDataURL('image/webp', 0.85), w: canvas.width, h: canvas.height}
}
function picture(src) {
  let image = pictures.get(src)
  if (!image) {
    image = new Image()
    image.onload = () => { for (const tell of waiting) tell() }
    image.src = src
    pictures.set(src, image)
  }
  return image.complete && image.naturalWidth ? image : null
}

export function paint(ctx, o) {
  if (!o.r) return paintFlat(ctx, o)
  const [cx, cy] = centerOf(o)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(o.r)
  ctx.translate(-cx, -cy)
  paintFlat(ctx, o)
  ctx.restore()
}

function paintFlat(ctx, o) {
  if (o.t === 'text') {
    ctx.font = fontOf(o.s)
    ctx.fillStyle = o.c
    ctx.textBaseline = 'middle'
    o.v.split('\n').forEach((line, i) => ctx.fillText(line, o.x, o.y + (i + 0.5) * o.s * 1.3))
  } else if (o.t === 'img') {
    const image = picture(o.src)
    if (image) ctx.drawImage(image, o.x, o.y, o.w, o.h)
    else { ctx.fillStyle = '#ded3f7'; ctx.fillRect(o.x, o.y, o.w, o.h) }
  } else if (o.t === 'pic') {
    paintSolid(ctx, o.d, o.x + o.w / 2, o.y + o.h / 2, o.w / (o.u ?? 4), o.w / 130 / (o.u ?? 4))
  } else {
    ctx.strokeStyle = o.c
    ctx.lineWidth = o.w
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.stroke(outline(o))
  }
}

/** Поворот точки вокруг центра */
export const spin = (x, y, cx, cy, turn) => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]
}
const cornersOf = ([x1, y1, x2, y2]) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]
function centerOf(o) {
  const b = flatBox(o)
  return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]
}

/** Рамка на доске [x1, y1, x2, y2], уже с поворотом */
const turned = new WeakMap()
export const boxOf = o => (o.r ? memo(turned, o, () => {
  const [cx, cy] = centerOf(o)
  const p = cornersOf(flatBox(o)).map(([x, y]) => spin(x, y, cx, cy, o.r))
  const [xs, ys] = [p.map(q => q[0]), p.map(q => q[1])]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}) : flatBox(o))

/** Рамка до поворота с учётом толщины линии */
export const flatBox = o => memo(boxes, o, () => {
  if (o.t === 'text') { const [w, h] = textSize(o.v, o.s); return [o.x, o.y, o.x + w, o.y + h] }
  if (o.t === 'img' || o.t === 'pic') return [o.x, o.y, o.x + o.w, o.y + o.h]
  const d = o.p ?? o.a
  const b = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < d.length; i += 2) {
    b[0] = Math.min(b[0], d[i]); b[1] = Math.min(b[1], d[i + 1])
    b[2] = Math.max(b[2], d[i]); b[3] = Math.max(b[3], d[i + 1])
  }
  const pad = o.w / 2 + (o.t === 'arrow' ? 8 : 0)
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad]
})

/** r — допуск в единицах доски */
export function hit(o, x, y, r) {
  if (o.r) [x, y] = spin(x, y, ...centerOf(o), -o.r)
  const b = flatBox(o)
  if (x < b[0] - r || y < b[1] - r || x > b[2] + r || y > b[3] + r) return false
  if (['text', 'img', 'pic'].includes(o.t)) return true
  ruler.lineWidth = o.w + r * 2
  return ruler.isPointInStroke(outline(o), x, y)
}

const round = v => Math.round(v * 10) / 10
/** Перенос и масштаб относительно точки (ox, oy) */
export function moved(o, dx, dy, k = 1, ox = 0, oy = 0) {
  const fx = v => round(ox + (v - ox) * k + dx)
  const fy = v => round(oy + (v - oy) * k + dy)
  const both = d => d.map((v, i) => (i % 2 ? fy(v) : fx(v)))
  if (o.p) return {...o, p: both(o.p)}
  if (o.a) return {...o, a: both(o.a)}
  const next = {...o, x: fx(o.x), y: fy(o.y)}
  if (o.t === 'text') next.s = Math.max(4, round(o.s * k))
  else { next.w = round(o.w * k); next.h = round(o.h * k) }
  return next
}

/** Поворот объекта на угол turn вокруг (cx, cy) */
export function rotated(o, cx, cy, turn) {
  if (['pen', 'line', 'arrow'].includes(o.t)) {
    const key = o.p ? 'p' : 'a'
    const d = []
    for (let i = 0; i < o[key].length; i += 2) d.push(...spin(o[key][i], o[key][i + 1], cx, cy, turn).map(round))
    return {...o, [key]: d}
  }
  const [x, y] = centerOf(o)
  const [nx, ny] = spin(x, y, cx, cy, turn)
  const r = Math.atan2(Math.sin((o.r ?? 0) + turn), Math.cos((o.r ?? 0) + turn))
  return {...moved(o, nx - x, ny - y), r: Math.abs(r) < 1e-4 ? 0 : r}
}
