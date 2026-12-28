// Геометрия без библиотек. Объёмные фигуры выпуклые, проекция параллельная, как в учебнике; плоские — та же сетка, вид сверху.
// На выходе список простых примитивов: его рисует и окно фигур, и доска.
import {angleOn, clipFace, contacts, crossing, describe, freeName, onCircle, pierce, sceneOf, sectionOf, planeAxes, usedNames, within} from './build.js'
import {EPS, TAU, add, along, dot, far, height, len, lerp, mean, sub, unit} from './vec.js'

export function camera(yaw, pitch) {
  const [c, s, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  const right = [-s, c, 0]
  const up = [-c * sp, -s * sp, cp]
  const toward = [c * cp, s * cp, sp]
  return {toward, right, up, xy: p => [dot(right, p), -dot(up, p)]}
}
const TOP = {toward: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0], xy: p => [p[0], -p[1]]}
export const cameraOf = (mesh, state) => (mesh.flat ? TOP : camera(state.yaw, state.pitch))

// ---------- Рисунок ----------

function clipLine([a, b], plane, side) {
  const [ha, hb] = [height(plane, a) * side, height(plane, b) * side]
  if (ha < -EPS && hb < -EPS) return null
  if (ha >= -EPS && hb >= -EPS) return [a, b]
  const m = lerp(a, b, ha / (ha - hb))
  return ha > 0 ? [a, m] : [m, b]
}

// Короткие отрезки склеиваются в ломаные, чтобы пунктир шёл по дуге непрерывно.
function chain(segments) {
  const lines = []
  const near = (p, x, y) => Math.abs(p[p.length - 2] - x) + Math.abs(p[p.length - 1] - y) < 1e-6
  for (const [[ax, ay], [bx, by]] of segments) {
    const last = lines[lines.length - 1]
    if (last && near(last, ax, ay)) last.push(bx, by)
    else if (last && near(last, bx, by)) last.push(ax, ay)
    else lines.push([ax, ay, bx, by])
  }
  return lines
}

const mix = (hex, light) => '#' + [1, 3, 5].map(i => {
  const v = parseInt(hex.slice(i, i + 2), 16)
  return Math.round(light > 0 ? v + (255 - v) * light : v * (1 + light)).toString(16).padStart(2, '0')
}).join('')

const RIM = 160 // контур шара: при таком шаге углов не видно и на приближении
const INK = '#1d0c4a'
const BODY = '#7cc8ff'
const BUILT = '#43229a'
const GLOW = '#ffd83d'
const COPY = '#ffc38a'
// У каждого сечения свой цвет: плоскость снаружи и само сечение.
export const HUES = [['#ff8cc3', '#ff6257'], ['#8ff0b5', '#14a86a'], ['#ffc38a', '#f07a12'], ['#d3b5ff', '#a34dff'], ['#9fe7f0', '#1597a8'], ['#dcc9a4', '#96652a']]

/** Видимая часть прямой: за концы отрезка она выходит немного, на плоскости — до края рисунка. Луч в объёме выходит из фигуры наружу. */
function reachOf(mesh, line) {
  if (!line.inf && !line.ray) return [line.a, line.b]
  const d = unit(sub(line.b, line.a))
  const [past, edge] = [0.9, 3]
  const go = (p, sign) => {
    if (!mesh.flat) return add(p, d, sign * past)
    const room = [0, 1].map(i => (Math.abs(d[i]) < 1e-9 ? Infinity : (Math.sign(d[i] * sign) * edge - p[i]) / (d[i] * sign)))
    return add(p, d, sign * Math.max(past, Math.min(...room)))
  }
  if (line.ray && !mesh.flat) {
    const exit = Math.min(...mesh.faces.map(f => { const k = dot(f.n, d); return k > 1e-6 ? (f.k - dot(f.n, line.a)) / k : Infinity }))
    return [line.a, add(line.a, d, Math.max(far(line.a, line.b), exit) + 0.6)]
  }
  return [line.ray ? line.a : go(line.a, -1), go(line.b, 1)]
}

/**
 * Какая часть отрезка закрыта телом фигуры: [от, до] в долях или null.
 * Луч к глазу проходит в теле путь, который вдоль отрезка меняется как выпуклая вверх ломаная. Поэтому закрытая часть
 * одна, а её края находятся касательными за несколько шагов, без перебора точек.
 */
function shadeOf(halves, toward) {
  const n = halves.length
  const lean = halves.map(h => dot(h.n, toward))
  const [base, slope] = [new Float64Array(n), new Float64Array(n)]
  const thin = 1e-4
  let grow = 0
  const depth = u => {
    let [lo, hi, dlo, dhi] = [0, Infinity, 0, 0]
    let [side, dside] = [Infinity, 0]
    for (let i = 0; i < n; i++) {
      const l = lean[i]
      const room = base[i] + slope[i] * u
      if (l < 1e-9 && l > -1e-9) { if (room < side) { side = room; dside = slope[i] } }
      else if (l > 0) { if (room < hi * l) { hi = room / l; dhi = slope[i] / l } }
      else if (room < lo * l) { lo = room / l; dlo = slope[i] / l }
    }
    // Вдоль самой стенки идти можно, снаружи неё нельзя.
    side += thin - 1e-7
    if (side < hi - lo) { grow = dside; return side }
    grow = dhi - dlo
    return hi - lo
  }
  const edge = (u, way) => {
    for (let i = 0; i < 60; i++) {
      const d = depth(u)
      if (d >= thin - 1e-10) return u
      if (!(grow * way > 1e-12)) return null
      u += (thin - d) / grow
      if (u < 0 || u > 1) return null
    }
    return u
  }
  return (a, b) => {
    const d = sub(b, a)
    for (let i = 0; i < n; i++) {
      base[i] = halves[i].k - dot(halves[i].n, a)
      slope[i] = -dot(halves[i].n, d)
    }
    const from = edge(0, 1)
    if (from === null) return null
    const to = edge(1, -1) ?? from
    // Обрывки короче толщины линии не нужны.
    const crumb = 0.005 / (len(d) || 1)
    if (to - from < crumb) return null
    return [from < crumb ? 0 : from, to > 1 - crumb ? 1 : to]
  }
}

/**
 * Примитивы: {k:'f', d, c, a, eo} заливка; {k:'l', d, c, w, dash} линии; {k:'o', x, y, r, c} точка; {k:'t', x, y, v, c} подпись.
 * Каждая плоскость делит пространство пополам, поэтому порядок «дальняя половина, плоскость, ближняя половина» верен
 * для любого числа сечений: половины делятся следующей плоскостью так же.
 *
 * glow — ссылки, которые надо подсветить, ghosts — построения, показанные заранее, ещё до щелчка.
 */
export function drawSolid(state, {glow = [], ghosts = []} = {}) {
  const scene = sceneOf(ghosts.length ? {...state, items: [...state.items, ...ghosts]} : state)
  const body = bodyOf(state, scene)
  const list = drawBuilt(state, scene, body, glow, ghosts)
  return {...scene, base: body.list, list: [...body.list, ...list], cuts: body.cuts, gone: body.gone}
}

// Тело с сечениями — самая тяжёлая часть рисунка. Пока тянут точку, которая сечений не держит, оно не меняется.
const bodies = {}
function bodyOf(state, scene) {
  const {mesh} = scene
  const key = JSON.stringify([mesh.flat || [state.yaw, state.pitch], state.faces, state.plane, state.section, state.axis, scene.cuts.map(c => [c.id, c.p, c.item.h, c.item.cut])])
  const was = bodies[mesh.flat]
  if (was?.mesh === mesh && was.key === key) return was
  return bodies[mesh.flat] = {mesh, key, ...drawBody(state, scene)}
}

const painter = (list, xy) => (segments, style) => segments.length && list.push({k: 'l', d: chain(segments.map(s => s.map(xy))), ...style})

function drawBody(state, scene) {
  const {mesh} = scene
  const cam = cameraOf(mesh, state)
  const {xy, toward} = cam
  const list = []
  const flat = poly => poly.flatMap(p => xy(p))
  const line = painter(list, xy)
  const front = mesh.faces.map(f => dot(f.n, toward) > 1e-6)
  const cuts = scene.cuts.map(c => ({...c, ...sectionOf(mesh, c.plane), hue: HUES[c.item.h] ?? HUES[0]}))
    .map(c => ({...c, info: describe(mesh, c.plane, c)}))
  // Отрезанное: сторона плоскости, которой больше нет.
  const kept = cuts.filter(c => c.item.cut && (mesh.flat || c.poly.length > 2)).map(c => ({id: c.id, plane: c.plane, side: -c.item.cut}))
  const gone = p => kept.some(k => height(k.plane, p) * k.side < -1e-6)
  const keep = (segment, skip) => kept.reduce((s, k) => (s && k.id !== skip ? clipLine(s, k.plane, k.side) : s), segment)
  const keepPoly = (poly, skip) => kept.reduce((s, k) => (s && k.id !== skip ? clipFace(s, k.plane, k.side) : s), poly)

  // Линии фигуры: рёбра, видимый контур круглых тел, экватор шара, высота.
  const solid = []
  const hidden = []
  if (mesh.r) {
    const circle = (a, b) => Array.from({length: RIM + 1}, (_, i) => add([0, 0, 0].map((_, j) => a[j] * mesh.r * Math.cos(TAU * i / RIM)), b, mesh.r * Math.sin(TAU * i / RIM)))
    const rim = circle(cam.right, cam.up)
    const equator = circle([1, 0, 0], [0, 1, 0])
    for (let i = 0; i < RIM; i++) {
      solid.push([rim[i], rim[i + 1]])
      ;(dot(lerp(equator[i], equator[i + 1], 0.5), toward) > 0 ? solid : hidden).push([equator[i], equator[i + 1]])
    }
  } else {
    for (const e of mesh.edges) {
      const seen = e.f.filter(f => front[f]).length
      if (e.soft && seen !== 1) continue
      ;(seen ? solid : hidden).push([mesh.v[e.a], mesh.v[e.b]])
    }
  }
  if (state.axis && mesh.axis) hidden.push(mesh.axis)

  const sun = unit(add(add(toward, cam.up, 0.7), cam.right, -0.5))
  const paint = (faces, facing, alpha) => {
    if (alpha <= 0) return
    const round = []
    for (const {f, poly} of faces) {
      if (front[f] !== facing) continue
      if (mesh.faces[f].soft) round.push(flat(poly))
      else list.push({k: 'f', d: [flat(poly)], c: mesh.flat ? BODY : mix(BODY, facing ? dot(mesh.faces[f].n, sun) * 0.5 : -0.15), a: alpha})
    }
    if (round.length) list.push({k: 'f', d: round, c: mix(BODY, facing ? 0.15 : -0.15), a: alpha})
  }
  const body = ({faces, solid, hidden}) => {
    paint(faces, false, state.faces * 0.6)
    line(hidden, {c: INK, w: 1.6, dash: 1})
    paint(faces, true, state.faces)
    line(solid, {c: INK, w: 2.6})
  }
  const part = (cell, plane, side) => ({
    faces: cell.faces.map(({f, poly}) => ({f, poly: clipFace(poly, plane, side)})).filter(x => x.poly),
    solid: cell.solid.map(s => clipLine(s, plane, side)).filter(Boolean),
    hidden: cell.hidden.map(s => clipLine(s, plane, side)).filter(Boolean)
  })
  const walk = (cell, i, walls) => {
    const c = cuts[i]
    if (!c) return body(cell)
    if (c.poly.length < 3) return walk(cell, i + 1, walls)
    const nearSide = dot(c.plane.n, toward) >= 0 ? 1 : -1
    if (c.item.cut !== -nearSide) walk(part(cell, c.plane, -nearSide), i + 1, [...walls, {plane: c.plane, side: -nearSide}])
    const inCell = poly => keepPoly(walls.reduce((p, w) => p && clipFace(p, w.plane, w.side), poly), c.id)
    const [u, w] = planeAxes(c.plane)
    const mid = mean(c.poly)
    const reach = axis => Math.max(...c.poly.map(p => Math.abs(dot(sub(p, mid), axis)))) + 0.45
    const [ru, rw] = [reach(u), reach(w)]
    const quad = inCell([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => add(add(mid, u, a * ru), w, b * rw)))
    const inside = inCell(c.poly)
    if (quad && state.plane > 0) {
      const edge = flat(quad)
      list.push({k: 'f', d: inside ? [edge, flat(inside)] : [edge], c: c.hue[0], a: state.plane, eo: 1})
      list.push({k: 'l', d: [[...edge, edge[0], edge[1]]], c: mix(c.hue[0], -0.25), w: 1.4, a: Math.min(1, state.plane * 2)})
    }
    if (inside && state.section > 0) list.push({k: 'f', d: [flat(inside)], c: c.hue[1], a: state.section})
    if (c.item.cut !== nearSide) walk(part(cell, c.plane, nearSide), i + 1, [...walls, {plane: c.plane, side: nearSide}])
  }

  const all = {faces: mesh.faces.map((face, f) => ({f, poly: face.i.map(i => mesh.v[i])})), solid, hidden}
  if (mesh.flat) {
    const left = kept.reduce((cell, k) => part(cell, k.plane, k.side), all)
    paint(left.faces, true, state.faces)
    // Часть за секущей закрашена её цветом.
    if (state.section > 0) for (const c of cuts) if (!c.item.cut) for (const {poly} of part(left, c.plane, 1).faces) list.push({k: 'f', d: [flat(poly)], c: c.hue[0], a: state.section})
    line(left.solid, {c: INK, w: 2.8})
    for (const c of cuts) {
      const seen = keep(reachOf(mesh, {a: c.p[0], b: c.p[1], inf: true}), c.id)
      if (seen) line([seen], {c: c.hue[1], w: 3.2})
    }
  } else {
    walk(all, 0, [])
    for (const [i, c] of cuts.entries()) {
      const inside = c.poly.length > 2 && keepPoly(c.poly, c.id)
      if (inside) { const d = flat(inside); list.push({k: 'l', d: [[...d, d[0], d[1]]], c: c.hue[1], w: 3.2}) }
      // Где сечения пересекают друг друга.
      for (const other of cuts.slice(i + 1)) {
        if (c.poly.length < 3 || other.poly.length < 3) continue
        const ends = []
        c.poly.forEach((p, j) => {
          const q = c.poly[(j + 1) % c.poly.length]
          const [hp, hq] = [height(other.plane, p), height(other.plane, q)]
          const x = Math.abs(hp) < EPS ? p : hp * hq < 0 && Math.abs(hq) >= EPS ? lerp(p, q, hp / (hp - hq)) : null
          if (x && !ends.some(e => far(e, x) < 1e-5)) ends.push(x)
        })
        const shared = ends.length === 2 && keep(ends)
        if (shared) line([shared], {c: INK, w: 2.2, dash: 1})
      }
    }
  }

  const shade = mesh.flat ? () => null : shadeOf([...mesh.faces, ...kept.map(k => ({n: k.plane.n.map(x => -x * k.side), k: -k.plane.k * k.side}))], toward)
  return {list, cuts, gone, keep, shade}
}

// ---------- Построения ----------

function drawBuilt(state, scene, {cuts, gone, keep, shade}, glow, ghosts) {
  const {mesh, pts, lines, drops} = scene
  const {xy} = cameraOf(mesh, state)
  const list = []
  const flat = poly => poly.flatMap(p => xy(p))
  const line = painter(list, xy)
  const ghostIds = new Set(ghosts.map(o => o.id))
  const lit = new Set(glow)
  // Сквозь непрозрачные стенки внутренние линии почти не видны, как и дальние рёбра.
  const through = Math.min(1, (1 - state.faces) * 2.5 + 0.12)
  const stroke = (segment, style = {}) => {
    const s = keep(segment)
    if (!s || far(...s) < 1e-6) return
    const look = {c: BUILT, w: 2.6, a: 1, ...style}
    const {seen, shut} = strokes.get(look.w + look.c + look.a) ?? strokes.set(look.w + look.c + look.a, {look, seen: [], shut: []}).get(look.w + look.c + look.a)
    const under = shade(...s)
    if (!under) return seen.push(s)
    const [p, q] = under.map(t => lerp(...s, t))
    if (under[0] > 0) seen.push([s[0], p])
    shut.push([p, q])
    if (under[1] < 1) seen.push([q, s[1]])
  }
  // Линии одного вида рисуются одним росчерком, а не каждая отдельно.
  const strokes = new Map()
  const flush = () => {
    for (const {look, shut} of strokes.values()) line(shut, {...look, w: look.w * 0.8, dash: 1, a: look.a * through})
    for (const {look, seen} of strokes.values()) line(seen, look)
    strokes.clear()
  }
  for (const ref of lit) {
    const edge = /^e\d+$/.test(ref) && mesh.edges[ref.slice(1)]
    const face = /^f\d+$/.test(ref) && mesh.faces[ref.slice(1)]
    const cut = cuts.find(c => c.id === ref)
    const poly = face ? face.i.map(i => mesh.v[i]) : !mesh.flat && cut?.poly
    if (poly?.length > 2) list.push({k: 'f', d: [flat(poly)], c: GLOW, a: 0.55})
    const own = edge ? {a: mesh.v[edge.a], b: mesh.v[edge.b]} : lines.get(ref) ?? (mesh.flat && cut ? {a: cut.p[0], b: cut.p[1], inf: true} : null)
    if (own) line([reachOf(mesh, own)], {c: GLOW, w: 9, a: 0.85})
    if (scene.circles.has(ref)) line(ringOf(scene.circles.get(ref)), {c: GLOW, w: 9, a: 0.85})
  }
  for (const [id, own] of lines) stroke(reachOf(mesh, own), ghostIds.has(id) ? {a: 0.5} : {})
  for (const [id, circle] of scene.circles) if (circle.item) for (const s of ringOf(circle)) stroke(s, ghostIds.has(id) ? {a: 0.5} : {})
  flush()
  // Касательная перпендикулярна радиусу в точке касания.
  for (const {id, touch, way, c, r} of scene.tangents) {
    const thin = {c: BUILT, w: 1.8, a: ghostIds.has(id) ? 0.5 : 1}
    const size = Math.min(0.14, r / 3)
    const back = unit(sub(c, touch))
    const seen = keep([c, touch])
    if (seen) line([seen], {...thin, w: 1.6, dash: 1})
    const [x, y, z] = [add(touch, way, size), add(add(touch, way, size), back, size), add(touch, back, size)]
    if (!gone(touch)) line([[x, y], [y, z]], thin)
  }

  // Знаки как в тетради: прямой угол у высоты, чёрточки у медианы, дужки у биссектрисы.
  const count = {bis: 0, med: 0}
  for (const [id, {item, p, foot, line: base, plane, rays}] of drops) {
    const a = ghostIds.has(id) ? 0.5 : 1
    const thin = {c: BUILT, w: 1.8, a}
    const back = unit(sub(p, foot))
    const size = Math.min(0.14, far(p, foot) / 3)
    if (base) {
      const t = along(base.a, base.b, foot)
      if (item.p && !joined(mesh, lines, base)) line([[base.a, base.b]], {...thin, w: 1.4, dash: 1})
      if (!base.inf && (t < -1e-4 || t > 1 + 1e-4)) line([[t < 0 ? base.a : base.b, foot]], {...thin, w: 1.6, dash: 1})
    } else if (plane.pts && !gone(foot)) {
      // Основание высоты мимо грани: пунктир показывает, где она лежит в плоскости.
      const out = plane.pts.some((q, i) => dot(sub(foot, q), sideNormal(plane, q, plane.pts[(i + 1) % plane.pts.length])) > 1e-4)
      if (out) line([[plane.pts.reduce((x, q) => (far(q, foot) < far(x, foot) ? q : x)), foot]], {...thin, w: 1.6, dash: 1})
    }
    if (item.k === 'alt') {
      let side = base ? unit(sub(far(base.a, foot) > far(base.b, foot) ? base.a : base.b, foot)) : planeAxes(plane)[0]
      if (!base && plane.pts) { const to = sub(mean([plane.pts[0], plane.pts[1]]), foot); if (Math.hypot(...to) > 1e-3) side = unit(to) }
      const [x, y, z] = [add(foot, side, size), add(add(foot, side, size), back, size), add(foot, back, size)]
      for (const s of [[x, y], [y, z]]) stroke(s, thin)
    }
    if (item.k === 'med' && base && !base.inf) {
      const n = count.med++ % 3 + 1
      const [ax, ay] = xy(base.a)
      const [bx, by] = xy(base.b)
      const l = Math.hypot(bx - ax, by - ay) || 1
      const [dx, dy] = [(bx - ax) / l, (by - ay) / l]
      const d = []
      for (const t of [0.25, 0.75]) for (let i = 0; i < n; i++) {
        const [x, y] = [ax + (bx - ax) * t + dx * (i - (n - 1) / 2) * 0.05, ay + (by - ay) * t + dy * (i - (n - 1) / 2) * 0.05]
        d.push([x - dy * 0.06, y + dx * 0.06, x + dy * 0.06, y - dx * 0.06])
      }
      if (!gone(foot)) list.push({k: 'l', d, ...thin})
    }
    if (item.k === 'bis') {
      const n = count.bis++ % 3 + 1
      for (let i = 0; i < n; i++) {
        const r = Math.min(0.26, far(p, foot) / 2.5) + i * 0.05
        const arc = Array.from({length: 17}, (_, j) => add(p, unit(lerp(rays[0], rays[1], j / 16)), r))
        const whole = arc.slice(1).map((q, j) => keep([arc[j], q])).filter(Boolean)
        line(whole, thin)
      }
    }
  }
  flush()

  for (const {id, poly} of scene.copies) {
    const d = flat(poly)
    const shut = [[...d, d[0], d[1]]]
    if (lit.has(id)) list.push({k: 'l', d: shut, c: GLOW, w: 9, a: 0.85})
    if (state.faces > 0) list.push({k: 'f', d: [d], c: COPY, a: state.faces})
    list.push({k: 'l', d: shut, c: INK, w: 2.8})
  }

  // ---------- Точки и подписи ----------

  // Подписи отодвигаются от центра фигуры, чтобы не лежать на рёбрах.
  const [cx, cy] = xy(mesh.flat ? mean(mesh.v) : [0, 0, 0])
  const taken = []
  const label = (p, v, c, [mx, my] = [cx, cy]) => {
    const [x, y] = xy(p)
    const out = Math.hypot(x - mx, y - my) < 1e-6 ? -Math.PI / 2 : Math.atan2(y - my, x - mx)
    // Если место занято другой подписью, буква обходит точку по кругу.
    const spots = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI].map(turn => [Math.cos(out + turn), Math.sin(out + turn)])
    const open = ([dx, dy]) => taken.every(([tx, ty]) => Math.hypot(x + dx * 0.1 - tx, y + dy * 0.1 - ty) > 0.12)
    const [dx, dy] = spots.find(open) ?? spots[0]
    taken.push([x + dx * 0.1, y + dy * 0.1])
    list.push({k: 't', x, y, dx, dy, v, c})
  }
  const dotAt = (p, r, c, a) => { const [x, y] = xy(p); list.push({k: 'o', x, y, r, c, ...(a ? {a} : {})}) }
  const centre = mesh.center && (state.axis || mesh.r) && !gone(mesh.center)
  mesh.names.forEach((name, i) => name && !gone(mesh.v[i]) && label(mesh.v[i], name, INK))
  if (centre) {
    if (mesh.flat || mesh.r) dotAt(mesh.center, 4, INK)
    label(mesh.center, 'O', INK)
  }
  const own = [...pts].filter(([ref, q]) => q.item && !gone(q.p))
  const spots = own.map(([, q]) => q.p)
  const used = usedNames(mesh, scene.items)
  const marked = []
  for (const c of cuts) for (const mark of c.marks) {
    if (gone(mark.p) || [...spots, ...marked].some(p => far(p, mark.p) < 1e-4)) continue
    marked.push(mark.p)
    dotAt(mark.p, 5, c.hue[1])
    if (mark.vertex === undefined || !mesh.names[mark.vertex]) {
      const name = freeName('mark', used)
      used.add(name)
      label(mark.p, name, mix(c.hue[1], -0.35))
    }
  }
  const known = [...spots, ...marked, ...mesh.v.filter((_, i) => mesh.names[i])]
  for (const p of contacts(scene)) if (!gone(p) && !known.some(q => far(p, q) < 3e-3)) dotAt(p, 4.5, '#c8a4ff')
  for (const ref of lit) if (pts.has(ref)) dotAt(pts.get(ref).p, 11, GLOW)
  for (const [ref, {p, name, item}] of own) {
    // Свободную точку можно тянуть, она крупная и жёлтая. Построенная сама стоит на месте.
    dotAt(p, item.k === 'pt' && !item.q.i ? 7 : 5, item.k === 'pt' && !item.q.i ? '#ffd83d' : '#c8a4ff', ghostIds.has(ref) ? 0.6 : 0)
    label(p, name, BUILT)
  }
  for (const {poly, names} of scene.copies) poly.forEach((p, i) => label(p, names[i], INK, xy(mean(poly))))
  return list
}

const ringOf = circle => Array.from({length: 96}, (_, i) => [onCircle(circle, TAU * i / 96), onCircle(circle, TAU * (i + 1) / 96)])

/** Нарисованная окружность под мышкой */
export function circleNear(scene, x, y, scale, reach = 12) {
  let best = null
  for (const [ref, {c, r, item}] of scene.circles) {
    const miss = Math.abs(Math.hypot(x - c[0], -y - c[1]) - r) * scale
    if (item && miss < reach && (!best || miss < best.miss)) best = {ref, miss}
  }
  return best?.ref ?? null
}

/** Проведена ли уже линия между концами отрезка: ребро или построение */
const joined = (mesh, lines, {a, b}) => {
  const on = (own, p) => {
    const t = along(own.a, own.b, p)
    return within(own, t) && far(p, lerp(own.a, own.b, t)) < 1e-4
  }
  return [...mesh.edges.filter(e => !e.soft).map(e => ({a: mesh.v[e.a], b: mesh.v[e.b]})), ...lines.values()].some(own => on(own, a) && on(own, b))
}

/** Копия под мышкой */
export const copyAt = (scene, x, y) => scene.copies.findLast(c => inPoly(c.poly, x, -y))?.id ?? null

const sideNormal = (plane, a, b) => {
  const d = sub(b, a)
  return unit([d[1] * plane.n[2] - d[2] * plane.n[1], d[2] * plane.n[0] - d[0] * plane.n[2], d[0] * plane.n[1] - d[1] * plane.n[0]])
}

// ---------- Попадание мышкой ----------

const SNAPS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]
const onScreen = (a, b, x, y) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const l2 = dx * dx + dy * dy
  if (l2 < 1e-9) return null
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / l2))
  return {t, l: Math.sqrt(l2), miss: Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y)}
}
const inPoly = (poly, x, y) => poly.reduce((odd, [ax, ay], i) => {
  const [bx, by] = poly[(i + 1) % poly.length]
  return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !odd : odd
}, false)

/** Место на самой фигуре. x, y в единицах фигуры, scale: сколько в единице пикселей. Рёбра важнее граней, видимые важнее невидимых. */
export function pick(state, x, y, scale) {
  const {mesh} = sceneOf(state)
  const {xy, toward} = cameraOf(mesh, state)
  let best = null
  mesh.edges.forEach((edge, e) => {
    if (edge.soft) return
    const near = onScreen(xy(mesh.v[edge.a]), xy(mesh.v[edge.b]), x, y)
    if (!near || near.miss * scale > 14) return
    const score = near.miss * scale + (edge.f.some(f => dot(mesh.faces[f].n, toward) > 0) ? 0 : 5)
    if (best && best.score <= score) return
    const snap = mesh.round ? undefined : SNAPS.find(s => Math.abs(s - near.t) * near.l * scale < 9)
    best = {score, q: {e, t: snap ?? near.t}}
  })
  if (best) return best.q
  for (let f = 0; f < mesh.faces.length; f++) {
    const face = mesh.faces[f]
    if (dot(face.n, toward) <= 1e-6) continue
    const p = face.i.map(i => xy(mesh.v[i]))
    for (let k = 1; k < p.length - 1; k++) {
      const [[ax, ay], [bx, by], [cx, cy]] = [p[0], p[k], p[k + 1]]
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (Math.abs(area) < 1e-12) continue
      const u = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area
      const v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area
      if (u >= 0 && v >= 0 && u + v <= 1) return {f, k, u, v}
    }
  }
  return mesh.flat && Math.hypot(x, y) < 6 ? {x, y: -y} : null
}

/** Готовая точка под мышкой: вершина, своя точка, основание высоты. Возвращает ссылку или null. */
export function pointNear(state, scene, x, y, scale, reach = 15, skip = () => false) {
  const {xy, toward} = cameraOf(scene.mesh, state)
  let best = null
  for (const [ref, {p, item}] of scene.pts) {
    if ((ref === 'c' && !state.axis && !scene.mesh.r) || skip(ref)) continue
    const [px, py] = xy(p)
    const miss = Math.hypot(px - x, py - y) * scale
    // Рядом стоящие: сначала своя точка, потом та, что ближе к глазу.
    const score = miss - (item ? 4 : 0) - dot(p, toward)
    if (miss < reach && (!best || score < best.score)) best = {ref, score}
  }
  return best?.ref ?? null
}

/** Линия под мышкой: построенная, а при edges и ребро фигуры */
export function lineNear(state, scene, x, y, scale, {reach = 12, edges = false, skip = () => false} = {}) {
  const {mesh} = scene
  const {xy, toward} = cameraOf(mesh, state)
  let best = null
  const look = (ref, a, b, more) => {
    const near = onScreen(xy(a), xy(b), x, y)
    if (!near || near.miss * scale > reach || skip({a, b})) return
    const score = near.miss * scale + more
    if (!best || score < best.score) best = {ref, score, at: lerp(a, b, near.t)}
  }
  for (const [ref, own] of scene.lines) look(ref, ...reachOf(mesh, own), 0)
  if (edges && !mesh.round) mesh.edges.forEach((e, i) => look(`e${i}`, mesh.v[e.a], mesh.v[e.b], e.f.some(f => dot(mesh.faces[f].n, toward) > 0) ? 0 : 5))
  return best
}

/**
 * Куда встанет новая точка: {ref} уже есть, {q} надо создать.
 * По важности: готовая точка, пересечение линий, построенная линия, сама фигура.
 */
export function spotAt(state, scene, x, y, scale, reach) {
  const ref = pointNear(state, scene, x, y, scale, reach)
  const ready = ref && {ref, p: scene.pts.get(ref).p}
  const missOf = p => { const [px, py] = cameraOf(scene.mesh, state).xy(p); return Math.hypot(px - x, py - y) * scale }
  if (ready && missOf(ready.p) < 4) return ready
  const {mesh, lines, circles} = scene
  const {xy} = cameraOf(mesh, state)
  // Пересечение под мышкой бывает только у линий, которые сами проходят рядом.
  const close = ([, own]) => own.r ? Math.abs(Math.hypot(x - own.c[0], -y - own.c[1]) - own.r) * scale < 14 : onScreen(...reachOf(mesh, own).map(xy), x, y)?.miss * scale < 14
  const all = [...lines, ...circles].filter(close)
  if (all.length) {
    const edges = mesh.round ? [] : mesh.edges.map((e, i) => [`e${i}`, {a: mesh.v[e.a], b: mesh.v[e.b]}]).filter(close)
    let best = null
    all.forEach(([id, own], i) => {
      for (const [other, line] of [...all.slice(i + 1), ...edges]) for (const w of own.r || line.r ? [0, 1] : [0]) {
        const p = crossing(own, line, w)
        if (!p) continue
        const [px, py] = xy(p)
        const miss = Math.hypot(px - x, py - y) * scale
        if (miss < 13 && (!best || miss < best.miss)) best = {miss, q: {i: [id, other], ...(w ? {w} : {})}, p}
      }
    })
    if (!mesh.flat) for (const [id, own] of all) pierce(mesh, own).forEach((p, w) => {
      if (!p) return
      const [px, py] = xy(p)
      const miss = Math.hypot(px - x, py - y) * scale
      if (miss < 13 && (!best || miss < best.miss)) best = {miss, q: {i: [id, 'body'], ...(w ? {w} : {})}, p}
    })
    // Готовая точка уступает пересечению, только если курсор явно на нём.
    if (best && !(ready && (missOf(ready.p) < best.miss + 3 || far(ready.p, best.p) < 3e-3))) return best
    if (ready) return ready
    const near = lineNear(state, scene, x, y, scale)
    if (near) {
      const {a, b} = lines.get(near.ref)
      let t = along(a, b, near.at)
      const snap = SNAPS.find(s => Math.abs(s - t) * Math.hypot(xy(b)[0] - xy(a)[0], xy(b)[1] - xy(a)[1]) * scale < 9)
      t = snap ?? t
      return {q: {s: near.ref, t}, p: lerp(a, b, t)}
    }
    const round = all.find(([, own]) => own.r)
    if (round) {
      const t = angleOn(round[1], [x, -y])
      return {q: {o: round[0], t}, p: onCircle(round[1], t)}
    }
  }
  if (ready) return ready
  const q = pick(state, x, y, scale)
  return q && {q}
}

/** Куда вести высоту, медиану или биссектрису из точки from: ссылка на ребро, отрезок, грань или сечение. */
export function targetAt(state, scene, x, y, scale, from, kind, cuts = []) {
  const {mesh} = scene
  const {xy, toward} = cameraOf(mesh, state)
  const p = scene.pts.get(from)?.p
  if (!p) return null
  // Линия через саму точку не годится: до неё расстояние ноль.
  const skip = ({a, b}) => far(p, lerp(a, b, along(a, b, p))) < 1e-4
  // На плоскости целиться не надо: берётся ближайшая сторона.
  const line = lineNear(state, scene, x, y, scale, {reach: 12, edges: true, skip}) ?? (mesh.flat ? lineNear(state, scene, x, y, scale, {reach: 1e9, edges: true, skip}) : null)
  if (line) return line.ref
  if (mesh.flat || kind === 'bis') return null
  const off = plane => Math.abs(height(plane, p)) > 1e-4
  const under = c => kind === 'alt' && off(c.plane) && c.poly.length > 2 && inPoly(c.poly.map(xy), x, y)
  const open = cuts.find(c => c.item.cut && under(c))
  if (open) return open.id
  const faces = mesh.faces.map((face, f) => ({face, f})).filter(({face}) => !face.soft && off(face) && inPoly(face.i.map(i => xy(mesh.v[i])), x, y))
  const face = faces.find(({face}) => dot(face.n, toward) > 1e-6) ?? faces[0]
  return face ? `f${face.f}` : cuts.find(under)?.id ?? null
}
