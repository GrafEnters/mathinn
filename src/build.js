import {SUB, makeMesh} from './shapes.js'
import {EPS, add, along, cross, dot, far, height, len, lerp, mean, sub, unit} from './vec.js'

// Построения поверх фигуры. Хранится не результат, а рецепт: «высота из v4 к f0», поэтому при изменении
// размеров или сдвиге точки всё, что от них зависит, перестраивается само.
//
// Ссылки: v3 вершина, e5 ребро, f0 грань, c центр, остальное — id другого построения.
// Виды (k): pt точка, seg отрезок, line прямая, alt высота, bis биссектриса, med медиана, cut сечение или секущая, copy копия части чертежа,
// circ окружность с центром a: через точку b, до касания с линией to или радиусом r, tan касательная из точки a к окружности to.
// Окружность самой фигуры — ссылка o, поверхность тела — body.
// Биссектриса угла задана тремя точками p, вершина вторая. Из точки a до стороны to — в уроках, начатых раньше.

export const KINDS = ['pt', 'seg', 'line', 'alt', 'bis', 'med', 'cut', 'copy', 'circ', 'tan']
export const DROPS = ['alt', 'bis', 'med']
export const MAX_CUTS = 6

const NAMES = {pt: 'KLMNPQRTUVWXYZ', alt: 'H', bis: 'L', med: 'M', mark: 'NPQRTUVWXYZ'}
/** Свободная буква: K, L, M… потом K₁, L₁… */
export function freeName(kind, used) {
  for (let i = 0; i < 100; i++) {
    const tail = i ? [...String(i)].map(d => SUB[d]).join('') : ''
    for (const letter of NAMES[kind]) if (!used.has(letter + tail)) return letter + tail
  }
  return ''
}
/** Название точки из набранного: «a1» станет A₁, штрих настоящим. Не годится — null. */
export function nameFrom(text) {
  const name = text.trim().replace(/['`’]/g, '′').replace(/\d/g, d => SUB[d])
  const full = name.charAt(0).toUpperCase() + name.slice(1)
  return NAME.test(full) ? full : null
}
export const NAME = /^\p{L}[\p{L}₀-₉′]{0,3}$/u
export const usedNames = (mesh, items) => new Set([...mesh.names, ...(mesh.center ? [mesh.centerName] : []), ...items.map(o => o.n)].filter(Boolean))

// ---------- Точка на фигуре ----------
// На ребре {e, t}, на грани {f, k, u, v}, просто на плоскости {x, y}: при изменении размеров точка едет вместе с фигурой.

export function pointAt(mesh, q) {
  if (Number.isInteger(q?.e) && mesh.edges[q.e]) {
    const {a, b} = mesh.edges[q.e]
    return lerp(mesh.v[a], mesh.v[b], Math.min(1, Math.max(0, q.t)))
  }
  if (mesh.flat && Number.isFinite(q?.x)) return [q.x, q.y, 0]
  const face = mesh.faces[q?.f]
  if (!face || !(q.k >= 1 && q.k < face.i.length - 1)) return null
  const [a, b, c] = [face.i[0], face.i[q.k], face.i[q.k + 1]].map(i => mesh.v[i])
  return add(add(a, sub(b, a), q.u), sub(c, a), q.v)
}

export function planeOf([a, b, c]) {
  const n = cross(sub(b, a), sub(c, a))
  if (len(n) < 1e-4) return null
  const m = unit(n)
  return {n: m, k: dot(m, a)}
}

/** Лежит ли доля t на линии: прямая бесконечна, луч (ray) только вперёд, отрезок до своих концов */
export const within = (line, t) => line.inf || (t > -1e-4 && (line.ray || t < 1 + 1e-4))
/** Общая точка двух прямых или null. Отрезок считается только до своих концов. */
export function meet(p, q) {
  const [u, v, w] = [sub(p.b, p.a), sub(q.b, q.a), sub(p.a, q.a)]
  const [uu, uv, vv, uw, vw] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)]
  const d = uu * vv - uv * uv
  if (d < 1e-6 * uu * vv) return null
  const [s, t] = [(uv * vw - vv * uw) / d, (uu * vw - uv * uw) / d]
  const [x, y] = [lerp(p.a, p.b, s), lerp(q.a, q.b, t)]
  return far(x, y) < 1e-3 && within(p, s) && within(q, t) ? x : null
}

/** Общая точка двух линий или окружностей. Их бывает две: w = 0 или 1 выбирает, какая. */
export function crossing(p, q, w = 0) {
  if (!p.r && !q.r) return meet(p, q)
  if (p.r && q.r) {
    const d = far(p.c, q.c)
    const x = (d * d + p.r * p.r - q.r * q.r) / (2 * d)
    const h = p.r * p.r - x * x
    if (d < 1e-6 || h < -1e-6) return null
    const u = unit(sub(q.c, p.c))
    return add(add(p.c, u, x), [-u[1], u[0], 0], Math.sqrt(Math.max(0, h)) * (w ? -1 : 1))
  }
  const [line, round] = p.r ? [q, p] : [p, q]
  const near = lerp(line.a, line.b, along(line.a, line.b, round.c))
  const h = round.r * round.r - far(near, round.c) ** 2
  if (h < -1e-6) return null
  const x = add(near, unit(sub(line.b, line.a)), Math.sqrt(Math.max(0, h)) * (w ? -1 : 1))
  const t = along(line.a, line.b, x)
  return within(line, t) ? x : null
}

// Стенки одним массивом чисел: у шара их почти две тысячи, а спрашивают о них на каждый кадр.
const walls = new WeakMap()
function wallsOf(mesh) {
  if (!walls.has(mesh)) walls.set(mesh, Float64Array.from(mesh.faces.flatMap(({n, k}) => [...n, k])))
  return walls.get(mesh)
}

/** Где линия входит в тело (w = 0) и где выходит (w = 1). Тело выпуклое, больше двух таких точек не бывает. */
export function pierce(mesh, line) {
  const d = sub(line.b, line.a)
  let [from, to] = [-Infinity, Infinity]
  const w = wallsOf(mesh)
  const [ax, ay, az] = line.a
  const [dx, dy, dz] = d
  for (let i = 0; i < w.length; i += 4) {
    const room = w[i + 3] - w[i] * ax - w[i + 1] * ay - w[i + 2] * az
    const way = w[i] * dx + w[i + 1] * dy + w[i + 2] * dz
    if (Math.abs(way) < 1e-9) { if (room < -1e-6) return [null, null] }
    else if (way > 0) to = Math.min(to, room / way)
    else from = Math.max(from, room / way)
  }
  if (from > to + 1e-6) return [null, null]
  return [from, to].map(t => (within(line, t) ? lerp(line.a, line.b, t) : null))
}

/** Точки, которые отмечаются сами: окружность со сторонами, линиями и другими окружностями, а в объёме линии с поверхностью */
export function contacts({mesh, lines, circles}) {
  const found = []
  if (!mesh.flat) {
    for (const line of lines.values()) for (const p of pierce(mesh, line)) if (p && !found.some(q => far(p, q) < 3e-3)) found.push(p)
    return found
  }
  const rounds = [...circles.values()]
  const edges = mesh.round ? [] : mesh.edges.map(e => ({a: mesh.v[e.a], b: mesh.v[e.b]}))
  rounds.forEach((circle, i) => {
    if (!circle.item) return
    for (const other of [...edges, ...lines.values(), ...rounds.filter((c, j) => j < i || !c.item)]) for (const w of [0, 1]) {
      const p = crossing(circle, other, w)
      if (p && !found.some(q => far(p, q) < 3e-3)) found.push(p)
    }
  })
  return found
}

export const onCircle = ({c, r}, t) => [c[0] + r * Math.cos(t), c[1] + r * Math.sin(t), 0]
export const angleOn = ({c}, p) => Math.atan2(p[1] - c[1], p[0] - c[0])
/** Касательная из точки p: где касается. on — сама точка лежит на окружности. Изнутри касательных нет. */
export function touchOf(circle, p, w = 0) {
  const d = far(circle.c, p)
  const turn = angleOn(circle, p)
  if (Math.abs(d - circle.r) < 2e-3) return {on: true, touch: onCircle(circle, turn)}
  if (d < circle.r) return null
  return {on: false, touch: onCircle(circle, turn + Math.acos(circle.r / d) * (w ? -1 : 1))}
}

// Стороны угла, который делит биссектриса: в вершине грани это её соседние рёбра, иначе лучи в концы отрезка.
function angleAt(mesh, from, to, p, line) {
  const at = /^v\d+$/.test(from) && Number(from.slice(1))
  const edge = /^e\d+$/.test(to) && mesh.edges[to.slice(1)]
  if (at !== false && edge) {
    const face = edge.f.map(f => mesh.faces[f]).find(f => f.i.includes(at))
    if (face) {
      const i = face.i.indexOf(at)
      return [face.i.at(i - 1), face.i[(i + 1) % face.i.length]].map(j => unit(sub(mesh.v[j], p)))
    }
  }
  return [line.a, line.b].map(q => unit(sub(q, p)))
}

/**
 * Строит всё по порядку. Не получилось (точка легла на прямую, отрезки разошлись) — построение пропускается,
 * но остаётся в уроке: сдвинешь точку обратно, и оно вернётся.
 */
export function resolve(mesh, items) {
  const pts = new Map()
  const lines = new Map()
  const drops = new Map()
  const cuts = []
  const flat = []
  const copies = []
  const circles = new Map()
  const tangents = []
  if (mesh.flat && mesh.round) circles.set('o', {c: mesh.center, r: Math.hypot(...mesh.v[0])})
  mesh.names.forEach((name, i) => name && pts.set(`v${i}`, {p: mesh.v[i], name}))
  if (mesh.center) pts.set('c', {p: mesh.center, name: mesh.centerName})
  const lineOf = ref => {
    const edge = /^e\d+$/.test(ref) && mesh.edges[ref.slice(1)]
    return edge ? {a: mesh.v[edge.a], b: mesh.v[edge.b]} : lines.get(ref)
  }
  const planeRef = ref => {
    const face = /^f\d+$/.test(ref) && mesh.faces[ref.slice(1)]
    return face ? {n: face.n, k: face.k, pts: face.i.map(i => mesh.v[i])} : cuts.find(c => c.id === ref)?.plane
  }
  for (const o of items) {
    if (o.k === 'pt') {
      let p = null
      if (o.q.i) {
        const [a, b] = o.q.i.map(ref => lineOf(ref) ?? circles.get(ref))
        if (o.q.i[1] === 'body') p = a && !mesh.flat && pierce(mesh, a)[o.q.w ?? 0]
        else p = a && b && crossing(a, b, o.q.w)
      } else if (o.q.o) {
        const circle = circles.get(o.q.o)
        p = circle && onCircle(circle, o.q.t)
      } else if (o.q.s) {
        const line = lineOf(o.q.s)
        p = line && lerp(line.a, line.b, o.q.t)
      } else p = pointAt(mesh, o.q)
      if (p) pts.set(o.id, {p, name: o.n, item: o})
    } else if (o.k === 'seg' || o.k === 'line') {
      const [a, b] = [pts.get(o.a)?.p, pts.get(o.b)?.p]
      if (a && b && far(a, b) > 1e-3) lines.set(o.id, {a, b, inf: o.k === 'line', item: o})
    } else if (o.k === 'cut') {
      const p = o.p.map(ref => pts.get(ref)?.p)
      if (!p.every(Boolean)) continue
      const d = p.length === 2 && sub(p[1], p[0])
      const plane = p.length === 3 ? planeOf(p) : len(d) > 1e-3 ? {n: unit([-d[1], d[0], 0]), k: dot(unit([-d[1], d[0], 0]), p[0])} : null
      if (plane) cuts.push({id: o.id, plane, p, item: o})
      else flat.push(o.id)
    } else if (o.k === 'circ') {
      const [c, b] = [pts.get(o.a)?.p, o.b && pts.get(o.b)?.p]
      const line = o.to && lineOf(o.to)
      if (!c || (o.b && !b) || (o.to && !line)) continue
      const r = b ? far(b, c) : line ? far(c, lerp(line.a, line.b, along(line.a, line.b, c))) : o.r
      if (r > 1e-2) circles.set(o.id, {c, r, item: o})
    } else if (o.k === 'tan') {
      const [p, circle] = [pts.get(o.a)?.p, circles.get(o.to)]
      const found = p && circle && touchOf(circle, p, o.w)
      if (!found) continue
      const {on, touch} = found
      const out = unit(sub(touch, circle.c))
      const way = [-out[1], out[0], 0]
      tangents.push({id: o.id, touch, way, c: circle.c, r: circle.r})
      lines.set(o.id, on ? {a: touch, b: add(touch, way), inf: true, item: o} : {a: p, b: touch, inf: true, item: o})
      if (!on) pts.set(o.id, {p: touch, name: o.n ?? '', item: o})
    } else if (o.k === 'copy') {
      const from = o.p.map(ref => pts.get(ref))
      if (from.length > 2 && from.every(Boolean)) copies.push({id: o.id, item: o, poly: from.map(({p}) => add(p, [o.x, o.y, 0])), names: from.map(q => q.name)})
    } else if (o.p) {
      const [a, p, b] = o.p.map(ref => pts.get(ref)?.p)
      if (!a || !p || !b || !isAngle(a, p, b)) continue
      const rays = [a, b].map(q => unit(sub(q, p)))
      // На плоскости биссектриса доходит до стороны фигуры. Если между точками угла уже есть линия, то до неё, как и в объёме:
      // там она делит отрезок между сторонами угла в отношении этих сторон.
      const side = mesh.flat && !joined(mesh, lines, {a, b}) && sideAhead(mesh, p, unit(add(...rays)))
      const foot = side ? side.foot : lerp(a, b, far(p, a) / (far(p, a) + far(p, b)))
      drops.set(o.id, {item: o, p, line: side || {a, b}, rays, foot})
      pts.set(o.id, {p: foot, name: o.n, item: o})
      lines.set(o.id, {a: p, b: foot, ray: true, item: o})
    } else {
      const p = pts.get(o.a)?.p
      const line = lineOf(o.to)
      const plane = !line && planeRef(o.to)
      if (!p || !(line || plane)) continue
      const drop = {item: o, p, line, plane}
      if (o.k === 'alt') drop.foot = line ? lerp(line.a, line.b, along(line.a, line.b, p)) : add(p, plane.n, -height(plane, p))
      else if (o.k === 'med') drop.foot = line ? lerp(line.a, line.b, 0.5) : plane.pts && mean(plane.pts)
      else if (line) {
        drop.rays = angleAt(mesh, o.a, o.to, p, line)
        const way = add(...drop.rays)
        if (len(way) > 1e-3) {
          // Биссектриса — луч: до стороны он обязан дойти вперёд, а не назад.
          const foot = meet({a: p, b: add(p, unit(way)), inf: true}, {...line, inf: true})
          if (foot && dot(sub(foot, p), way) > 0) drop.foot = foot
        }
      }
      if (!drop.foot || far(p, drop.foot) < 1e-3) continue
      drops.set(o.id, drop)
      pts.set(o.id, {p: drop.foot, name: o.n, item: o})
      lines.set(o.id, {a: p, b: drop.foot, ray: o.k === 'bis', item: o})
    }
  }
  return {mesh, items, pts, lines, drops, cuts, flat, copies, circles, tangents}
}

/** Проведена ли уже линия между концами отрезка: ребро или построение */
export const joined = (mesh, lines, {a, b}) => {
  const on = (own, p) => {
    const t = along(own.a, own.b, p)
    return within(own, t) && far(p, lerp(own.a, own.b, t)) < 1e-4
  }
  return [...mesh.edges.filter(e => !e.soft).map(e => ({a: mesh.v[e.a], b: mesh.v[e.b]})), ...lines.values()].some(own => on(own, a) && on(own, b))
}

/** Где луч из точки внутри плоской фигуры встретит её сторону: {a, b, foot} или null, если точка снаружи */
function sideAhead(mesh, p, way) {
  const ray = {a: p, b: add(p, way), ray: true}
  if (mesh.round) {
    const circle = {c: mesh.center, r: Math.hypot(...mesh.v[0])}
    const foot = far(p, circle.c) < circle.r + 1e-3 && crossing(ray, circle)
    return foot && far(foot, p) > 1e-2 ? {a: foot, b: add(foot, [-foot[1], foot[0], 0]), foot, inf: true} : null
  }
  const hits = []
  for (const e of mesh.edges) {
    const side = {a: mesh.v[e.a], b: mesh.v[e.b]}
    const foot = meet(ray, side)
    if (foot && far(foot, p) > 1e-2 && !hits.some(h => far(h.foot, foot) < 1e-3)) hits.push({...side, foot})
  }
  return hits.length === 1 ? hits[0] : null
}

/** Три точки образуют угол с вершиной p, а не лежат на одной прямой */
export const isAngle = (a, p, b) => far(a, p) > 1e-3 && far(b, p) > 1e-3 && len(cross(unit(sub(a, p)), unit(sub(b, p)))) > 1e-3

/** Построение и всё, что на нём держится */
export function withHeirs(items, id) {
  const gone = new Set([id])
  for (let size = 0; size < gone.size;) {
    size = gone.size
    for (const o of items) {
      const refs = [o.a, o.b, o.to, o.q?.s, o.q?.o, ...(o.q?.i ?? []), ...(o.p ?? [])]
      if (refs.some(ref => gone.has(ref))) gone.add(o.id)
    }
  }
  return [...gone]
}

// ---------- Сечения ----------

export function planeAxes(plane) {
  const helper = Math.abs(plane.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
  const u = unit(cross(helper, plane.n))
  return [u, cross(plane.n, u)]
}

/** Сечение: многоугольник по порядку обхода и точки, где плоскость пересекла настоящие рёбра. */
export function sectionOf(mesh, plane) {
  const found = []
  const put = (p, real, vertex, edge) => {
    const same = found.find(q => far(q.p, p) < 1e-5)
    if (same) { same.real ||= real; same.vertex ??= vertex }
    else found.push({p, real, vertex, edge})
  }
  mesh.edges.forEach((edge, e) => {
    const [a, b] = [mesh.v[edge.a], mesh.v[edge.b]]
    const [ha, hb] = [height(plane, a), height(plane, b)]
    if (Math.abs(ha) < EPS) put(a, !edge.soft, edge.a, e)
    if (Math.abs(hb) < EPS) put(b, !edge.soft, edge.b, e)
    if (Math.abs(ha) >= EPS && Math.abs(hb) >= EPS && ha * hb < 0) put(lerp(a, b, ha / (ha - hb)), !edge.soft, undefined, e)
  })
  const real = found.filter(q => q.real)
  if (found.length < 3) return {poly: [], marks: real}
  const [u, w] = planeAxes(plane)
  const mid = mean(found.map(q => q.p))
  const angle = p => Math.atan2(dot(sub(p, mid), w), dot(sub(p, mid), u))
  found.sort((a, b) => angle(a.p) - angle(b.p))
  // Точки на продолжении стороны углами сечения не считаются.
  const corners = found.filter((q, i) => {
    const prev = found[(i + found.length - 1) % found.length].p
    const next = found[(i + 1) % found.length].p
    return len(cross(unit(sub(q.p, prev)), unit(sub(next, q.p)))) > 1e-4
  })
  // Плоскость прошла по основанию круглой фигуры: сотня точек обода не нужна.
  const marks = found.filter(q => q.real)
  return {poly: found.map(q => q.p), corners: corners.length, marks: marks.length > 12 ? [] : marks}
}

const areaOf = poly => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - p[1] * q[0] }, 0)) / 2
export function clipFace(pts, plane, side) {
  const out = []
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    const [hp, hq] = [height(plane, p) * side, height(plane, q) * side]
    if (hp >= 0) out.push(p)
    if (hp * hq < 0) out.push(lerp(p, q, hp / (hp - hq)))
  })
  return out.length > 2 ? out : null
}

const comma = (v, digits) => String(Number(v.toFixed(digits))).replace('.', ',')
const SIDES = ['', '', '', 'треугольник', 'четырёхугольник', 'пятиугольник', 'шестиугольник', 'семиугольник', 'восьмиугольник', 'девятиугольник', 'десятиугольник']
export function describe(mesh, plane, section) {
  if (mesh.flat) {
    const poly = mesh.faces[0].i.map(i => mesh.v[i])
    const parts = [1, -1].map(side => areaOf(clipFace(poly, plane, side) ?? [])).sort((a, b) => a - b)
    return parts[0] > 1e-4 ? {name: `площади частей 1 : ${comma(parts[1] / parts[0], 2)}`} : null
  }
  if (section.poly.length < 3) return null
  const tilt = Math.acos(Math.min(1, Math.abs(plane.n[2]))) * 180 / Math.PI
  let name = SIDES[section.corners] ?? 'многоугольник'
  if (mesh.r) name = 'круг'
  else if (mesh.round) name = section.marks.length ? 'фигура с кривой границей' : tilt < 0.05 ? 'круг' : 'эллипс'
  return {name, tilt, text: `${name}, угол с основанием ${comma(tilt, 1)}°`}
}

// ---------- Подписи в списке ----------

const RATIO = [[1 / 4, '1 : 3'], [1 / 3, '1 : 2'], [1 / 2, '1 : 1'], [2 / 3, '2 : 1'], [3 / 4, '3 : 1']]
const divided = (a, name, b, t) => `${a}${name} : ${name}${b} = ${RATIO.find(([r]) => Math.abs(r - t) < 1e-4)?.[1] ?? `${comma(t, 2)} : ${comma(1 - t, 2)}`}`

export function textOf(scene, o) {
  const {mesh, pts, items} = scene
  const name = ref => pts.get(ref)?.name ?? items.find(x => x.id === ref)?.n ?? '?'
  const place = ref => {
    const edge = /^e\d+$/.test(ref) && mesh.edges[ref.slice(1)]
    if (edge) return mesh.names[edge.a] + mesh.names[edge.b] || 'окружности'
    const face = /^f\d+$/.test(ref) && mesh.faces[ref.slice(1)]
    if (face) {
      const names = face.i.map(i => mesh.names[i])
      if (names.some(n => !n)) return 'основанию'
      const first = names.indexOf([...names].sort()[0])
      const round = [...names.slice(first), ...names.slice(0, first)]
      return (round[1] > round.at(-1) ? [round[0], ...round.slice(1).reverse()] : round).join('')
    }
    const other = items.find(x => x.id === ref)
    if (ref === 'body') return 'поверхность'
    if (ref === 'o' || other?.k === 'circ') return 'окружность'
    if (other?.k === 'tan' && !pts.has(ref)) return 'касательная'
    return !other ? '?' : other.k === 'cut' ? other.p.map(name).join('') : other.p ? name(other.p[1]) + other.n : name(other.a) + (other.b ? name(other.b) : other.n)
  }
  switch (o.k) {
    case 'pt': {
      const {q, n} = o
      if (q.i) return `${n} = ${place(q.i[0])} ∩ ${place(q.i[1])}`
      if (q.o) return `${n} на окружности`
      if (q.s) return `${n} на ${place(q.s)}`
      const edge = mesh.edges[q.e]
      if (!edge) return mesh.flat ? `Точка ${n}` : `${n} на ${mesh.round ? 'поверхности' : 'грани'}`
      const [a, b] = [mesh.names[edge.a], mesh.names[edge.b]]
      if (!a || !b) return `${n} на окружности`
      return q.t <= 0 || q.t >= 1 ? `${n} в вершине ${q.t <= 0 ? a : b}` : divided(a, n, b, q.t)
    }
    case 'seg': return `Отрезок ${place(o.id)}`
    case 'line': return `Прямая ${place(o.id)}`
    case 'alt': return `Высота ${place(o.id)} к ${place(o.to)}`
    case 'med': return `Медиана ${place(o.id)} к ${place(o.to)}`
    case 'circ': return `Окружность с центром ${name(o.a)}${o.b ? ` через ${name(o.b)}` : o.to ? `, касается ${place(o.to)}` : ''}`
    case 'tan': return pts.has(o.id) ? `Касательная ${name(o.a)}${name(o.id)}` : `Касательная в точке ${name(o.a)}`
    case 'copy': return `Копия ${o.p.map(name).join('')}`
    case 'bis': return o.p ? `Биссектриса ${place(o.id)} угла ${o.p.map(name).join('')}` : `Биссектриса ${place(o.id)} к ${place(o.to)}`
    default: return `${mesh.flat ? 'Секущая' : 'Сечение'} ${place(o.id)}`
  }
}

// Сцену спрашивают рисование, наводка и список: пока построения те же, она считается один раз.
const scenes = new WeakMap()
export function sceneOf({type, params, names, items}) {
  const mesh = makeMesh(type, params, names)
  let scene = scenes.get(items)
  if (scene?.mesh !== mesh) scenes.set(items, scene = resolve(mesh, items))
  return scene
}
