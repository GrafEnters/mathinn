// Геометрия стереометрии без библиотек. Все фигуры выпуклые, проекция параллельная, как в учебнике.
// На выходе список простых примитивов: его рисует и окно фигур, и доска.

const TAU = Math.PI * 2
const EPS = 1e-7
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const sub = (a, b) => add(a, b, -1)
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = a => Math.hypot(...a)
const unit = a => { const l = len(a); return l ? [a[0] / l, a[1] / l, a[2] / l] : a }
const lerp = (a, b, t) => add(a, sub(b, a), t)
const mean = list => list.reduce((s, p) => add(s, p, 1 / list.length), [0, 0, 0])

// ---------- Фигуры ----------

const ROUND = 72
const LOW = 'ABCDEFGH'
const SUB = '₀₁₂₃₄₅₆₇₈₉'

// type -> {name, params: {ключ: [подпись, от, до, шаг, начальное]}}
export const FIGURES = {
  cube: {name: 'Куб', params: {}},
  box: {name: 'Параллелепипед', params: {a: ['Длина', 0.5, 2, 0.05, 1.5], b: ['Ширина', 0.5, 2, 0.05, 1], h: ['Высота', 0.5, 2.5, 0.05, 1]}},
  tetra: {name: 'Тетраэдр', params: {}},
  pyramid: {name: 'Пирамида', params: {n: ['Сторон', 3, 8, 1, 4], h: ['Высота', 0.5, 2.5, 0.05, 1.5]}},
  prism: {name: 'Призма', params: {n: ['Сторон', 3, 8, 1, 6], h: ['Высота', 0.5, 2.5, 0.05, 1.4]}},
  frustum: {name: 'Усечённая пирамида', params: {n: ['Сторон', 3, 8, 1, 4], h: ['Высота', 0.5, 2.5, 0.05, 1], k: ['Верх', 0.2, 0.9, 0.05, 0.5]}},
  octa: {name: 'Октаэдр', params: {}},
  cylinder: {name: 'Цилиндр', params: {h: ['Высота', 0.5, 2.5, 0.05, 1.5]}},
  cone: {name: 'Конус', params: {h: ['Высота', 0.5, 2.5, 0.05, 1.6]}},
  conefr: {name: 'Усечённый конус', params: {h: ['Высота', 0.5, 2.5, 0.05, 1.2], k: ['Верх', 0.2, 0.9, 0.05, 0.5]}},
  sphere: {name: 'Шар', params: {}}
}

const ring = (n, r, z, turn = 0, sx = 1, sy = 1) =>
  Array.from({length: n}, (_, i) => [r * Math.cos(TAU * i / n + turn) * sx, r * Math.sin(TAU * i / n + turn) * sy, z])

// Два кольца вершин, соединённые боковыми гранями. top = 0 означает одну вершину сверху.
function rings(bottom, top, soft) {
  const n = bottom.length
  const v = [...bottom, ...top]
  const faces = [{i: bottom.map((_, i) => n - 1 - i)}]
  if (top.length > 1) faces.push({i: top.map((_, i) => n + i)})
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    faces.push({i: top.length > 1 ? [i, j, n + j, n + i] : [i, j, n], soft})
  }
  const names = soft
    ? [...bottom.map(() => ''), ...top.map(() => (top.length > 1 ? '' : 'S'))]
    : [...bottom.map((_, i) => LOW[i]), ...top.map((_, i) => (top.length > 1 ? LOW[i] + SUB[1] : 'S'))]
  return {v, faces, names}
}

function sphere(r) {
  const [rows, cols] = [30, 60]
  const v = [[0, 0, -r], [0, 0, r]]
  for (let i = 1; i < rows; i++) {
    const lat = Math.PI * (i / rows - 0.5)
    v.push(...ring(cols, r * Math.cos(lat), r * Math.sin(lat)))
  }
  const at = (row, col) => 2 + (row - 1) * cols + col % cols
  const faces = []
  for (let c = 0; c < cols; c++) {
    faces.push({i: [0, at(1, c + 1), at(1, c)], soft: true}, {i: [1, at(rows - 1, c), at(rows - 1, c + 1)], soft: true})
    for (let i = 1; i < rows - 1; i++) faces.push({i: [at(i, c), at(i, c + 1), at(i + 1, c + 1), at(i + 1, c)], soft: true})
  }
  return {v, faces, names: v.map(() => ''), r}
}

const shift = (mesh, z) => ({...mesh, v: mesh.v.map(p => [p[0], p[1], p[2] - z])})

function shape(type, p) {
  const quarter = Math.PI / 4
  switch (type) {
    case 'cube': return shift(rings(ring(4, Math.SQRT2 * 0.8, 0, -3 * quarter), ring(4, Math.SQRT2 * 0.8, 1.6, -3 * quarter)), 0.8)
    case 'box': return shift(rings(ring(4, Math.SQRT1_2, 0, -3 * quarter, p.a * 1.4, p.b * 1.4), ring(4, Math.SQRT1_2, p.h * 1.4, -3 * quarter, p.a * 1.4, p.b * 1.4)), p.h * 0.7)
    case 'tetra': return shift(rings(ring(3, 1.15, 0, -2.4), [[0, 0, 1.15 * Math.SQRT2]]), 0.6)
    case 'octa': {
      const v = [[0, 0, -1.2], ...ring(4, 1.2, 0, -3 * quarter), [0, 0, 1.2]]
      const faces = [0, 1, 2, 3].flatMap(i => [{i: [0, 1 + (i + 1) % 4, 1 + i]}, {i: [5, 1 + i, 1 + (i + 1) % 4]}])
      return {v, faces, names: ['F', 'A', 'B', 'C', 'D', 'S']}
    }
    case 'pyramid': return shift(rings(ring(p.n, 1.1, 0, -Math.PI / 2 - Math.PI / p.n), [[0, 0, p.h * 1.1]]), p.h * 0.5)
    case 'prism': return shift(rings(ring(p.n, 1, 0, -Math.PI / 2 - Math.PI / p.n), ring(p.n, 1, p.h * 1.1, -Math.PI / 2 - Math.PI / p.n)), p.h * 0.55)
    case 'frustum': return shift(rings(ring(p.n, 1.2, 0, -Math.PI / 2 - Math.PI / p.n), ring(p.n, 1.2 * p.k, p.h * 1.1, -Math.PI / 2 - Math.PI / p.n)), p.h * 0.55)
    case 'cylinder': return shift(rings(ring(ROUND, 0.9, 0), ring(ROUND, 0.9, p.h * 1.1), true), p.h * 0.55)
    case 'cone': return shift(rings(ring(ROUND, 1, 0), [[0, 0, p.h * 1.1]], true), p.h * 0.5)
    case 'conefr': return shift(rings(ring(ROUND, 1.15, 0), ring(ROUND, 1.15 * p.k, p.h * 1.1), true), p.h * 0.55)
    default: return sphere(1.15)
  }
}

export const defaults = type => Object.fromEntries(Object.entries(FIGURES[type].params).map(([k, d]) => [k, d[4]]))

export function cleanParams(type, raw) {
  return Object.fromEntries(Object.entries(FIGURES[type].params).map(([k, [, min, max, step, start]]) => {
    const n = Number(raw?.[k])
    return [k, Number.isFinite(n) ? Math.min(max, Math.max(min, step === 1 ? Math.round(n) : n)) : start]
  }))
}

let cache = {}
export function makeMesh(type, params) {
  const p = cleanParams(type, params)
  const key = type + JSON.stringify(p)
  if (cache.key === key) return cache.mesh
  const mesh = shape(type, p)
  mesh.round = ['cylinder', 'cone', 'conefr', 'sphere'].includes(type)
  const byPair = new Map()
  mesh.faces.forEach((face, f) => {
    const pts = face.i.map(i => mesh.v[i])
    face.n = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))
    if (dot(face.n, pts[0]) < 0) { face.i.reverse(); face.n = face.n.map(x => -x) }
    face.i.forEach((a, k) => {
      const b = face.i[(k + 1) % face.i.length]
      const id = a < b ? `${a}|${b}` : `${b}|${a}`
      if (byPair.has(id)) byPair.get(id).f.push(f)
      else byPair.set(id, {a: Math.min(a, b), b: Math.max(a, b), f: [f]})
    })
  })
  mesh.edges = [...byPair.values()].map(e => ({...e, soft: e.f.every(f => mesh.faces[f].soft)}))
  // Высота: из вершины или центра верхнего основания в центр нижнего.
  const zs = mesh.v.map(q => q[2])
  mesh.axis = mesh.r ? null : [[0, 0, Math.max(...zs)], [0, 0, type === 'octa' ? 0 : Math.min(...zs)]]
  cache = {key, mesh}
  return mesh
}

// ---------- Точки и плоскость ----------
// Точка хранится на ребре {e, t} или на грани {f, k, u, v}: при изменении размеров фигуры она едет вместе с ней.

export function pointAt(mesh, q) {
  if (Number.isInteger(q?.e) && mesh.edges[q.e]) {
    const {a, b} = mesh.edges[q.e]
    return lerp(mesh.v[a], mesh.v[b], Math.min(1, Math.max(0, q.t)))
  }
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

const height = (plane, p) => dot(plane.n, p) - plane.k

function planeAxes(plane) {
  const helper = Math.abs(plane.n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]
  const u = unit(cross(helper, plane.n))
  return [u, cross(plane.n, u)]
}

/** Сечение: многоугольник по порядку обхода и точки, где плоскость пересекла настоящие рёбра. */
export function sectionOf(mesh, plane) {
  const found = []
  const put = (p, real, vertex, edge) => {
    const same = found.find(q => len(sub(q.p, p)) < 1e-5)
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
  if (found.length < 3) return {poly: [], marks: found.filter(q => q.real)}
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

const SIDES = ['', '', '', 'треугольник', 'четырёхугольник', 'пятиугольник', 'шестиугольник', 'семиугольник', 'восьмиугольник', 'девятиугольник', 'десятиугольник']
export function describe(mesh, plane, section) {
  const tilt = Math.acos(Math.min(1, Math.abs(plane.n[2]))) * 180 / Math.PI
  let name = SIDES[section.corners] ?? 'многоугольник'
  if (mesh.r) name = 'круг'
  else if (mesh.round) name = section.marks.length ? 'фигура с кривой границей' : tilt < 0.05 ? 'круг' : 'эллипс'
  return {name, tilt}
}

// ---------- Камера ----------

export function camera(yaw, pitch) {
  const [c, s, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  const right = [-s, c, 0]
  const up = [-c * sp, -s * sp, cp]
  const toward = [c * cp, s * cp, sp]
  return {toward, right, up, xy: p => [dot(right, p), -dot(up, p)]}
}

// ---------- Рисунок ----------

function clipFace(pts, plane, side) {
  const out = []
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]
    const [hp, hq] = [height(plane, p) * side, height(plane, q) * side]
    if (hp >= 0) out.push(p)
    if (hp * hq < 0) out.push(lerp(p, q, hp / (hp - hq)))
  })
  return out.length > 2 ? out : null
}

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

const INK = '#1d0c4a'
const BODY = '#7cc8ff'
const PLANE = '#ff8cc3'
const SECTION = '#ff6257'
export const POINT_NAMES = ['K', 'L', 'M']
const MARK_NAMES = ['N', 'P', 'Q', 'R', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z']

/**
 * Примитивы: {k:'f', d, c, a, eo} заливка; {k:'l', d, c, w, dash} линии; {k:'o', x, y, r, c} точка; {k:'t', x, y, v, c} подпись.
 * Плоскость делит пространство пополам, поэтому порядок «дальняя половина, плоскость, ближняя половина» всегда верный.
 */
export function drawSolid(state) {
  const mesh = makeMesh(state.type, state.params)
  const cam = camera(state.yaw, state.pitch)
  const {xy, toward} = cam
  const pts = state.pts.map(q => pointAt(mesh, q)).filter(Boolean)
  const plane = pts.length === 3 ? planeOf(pts) : null
  const section = plane && sectionOf(mesh, plane)
  const list = []
  const flat = poly => poly.flatMap(p => xy(p))
  const front = mesh.faces.map(f => dot(f.n, toward) > 1e-6)

  // Линии фигуры: рёбра, видимый контур круглых тел, экватор шара, высота.
  const solid = []
  const hidden = []
  if (mesh.r) {
    const circle = (a, b) => Array.from({length: ROUND + 1}, (_, i) => add([0, 0, 0].map((_, j) => a[j] * mesh.r * Math.cos(TAU * i / ROUND)), b, mesh.r * Math.sin(TAU * i / ROUND)))
    const rim = circle(cam.right, cam.up)
    const equator = circle([1, 0, 0], [0, 1, 0])
    for (let i = 0; i < ROUND; i++) {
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
  const body = side => {
    const cut = poly => (side ? clipFace(poly, plane, side) : poly)
    const lines = segments => chain(segments.map(s => (side ? clipLine(s, plane, side) : s)).filter(Boolean).map(s => s.map(xy)))
    const paint = (facing, alpha) => {
      if (alpha <= 0) return
      const round = []
      mesh.faces.forEach((face, f) => {
        if (front[f] !== facing) return
        const poly = cut(face.i.map(i => mesh.v[i]))
        if (!poly) return
        if (face.soft) round.push(flat(poly))
        else list.push({k: 'f', d: [flat(poly)], c: mix(BODY, facing ? dot(face.n, sun) * 0.5 : -0.15), a: alpha})
      })
      if (round.length) list.push({k: 'f', d: round, c: mix(BODY, facing ? 0.15 : -0.15), a: alpha})
    }
    paint(false, state.faces * 0.6)
    const back = lines(hidden)
    if (back.length) list.push({k: 'l', d: back, c: INK, w: 1.6, dash: 1})
    paint(true, state.faces)
    const near = lines(solid)
    if (near.length) list.push({k: 'l', d: near, c: INK, w: 2.6})
  }

  if (section?.poly.length > 2) {
    const nearSide = dot(plane.n, toward) >= 0 ? 1 : -1
    body(-nearSide)
    const [u, w] = planeAxes(plane)
    const mid = mean(section.poly)
    const reach = axis => Math.max(...section.poly.map(p => Math.abs(dot(sub(p, mid), axis)))) + 0.45
    const [ru, rw] = [reach(u), reach(w)]
    const quad = flat([[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => add(add(mid, u, i * ru), w, j * rw)))
    const inside = flat(section.poly)
    if (state.plane > 0) {
      list.push({k: 'f', d: [quad, inside], c: PLANE, a: state.plane, eo: 1})
      list.push({k: 'l', d: [[...quad, quad[0], quad[1]]], c: mix(PLANE, -0.25), w: 1.4, a: Math.min(1, state.plane * 2)})
    }
    if (state.section > 0) list.push({k: 'f', d: [inside], c: SECTION, a: state.section})
    if (!state.cut) body(nearSide)
    list.push({k: 'l', d: [[...inside, inside[0], inside[1]]], c: SECTION, w: 3.2})
  } else {
    body(0)
  }

  // Подписи отодвигаются от центра фигуры, чтобы не лежать на рёбрах.
  const [cx, cy] = xy([0, 0, 0])
  const taken = []
  const label = (p, v, c) => {
    const [x, y] = xy(p)
    const out = Math.hypot(x - cx, y - cy) < 1e-6 ? -Math.PI / 2 : Math.atan2(y - cy, x - cx)
    // Если место занято другой подписью, буква обходит точку по кругу.
    const spots = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4, Math.PI].map(turn => [Math.cos(out + turn), Math.sin(out + turn)])
    const free = ([dx, dy]) => taken.every(([tx, ty]) => Math.hypot(x + dx * 0.1 - tx, y + dy * 0.1 - ty) > 0.12)
    const [dx, dy] = spots.find(free) ?? spots[0]
    taken.push([x + dx * 0.1, y + dy * 0.1])
    list.push({k: 't', x, y, dx, dy, v, c})
  }
  const gone = p => state.cut && section?.poly.length > 2 && height(plane, p) * (dot(plane.n, toward) >= 0 ? 1 : -1) > EPS
  mesh.names.forEach((name, i) => name && !gone(mesh.v[i]) && label(mesh.v[i], name, INK))
  if (state.axis && mesh.axis && !gone(mesh.axis[1])) label(mesh.axis[1], 'O', INK)
  let n = 0
  for (const mark of section?.marks ?? []) {
    if (pts.some(p => len(sub(p, mark.p)) < 1e-4)) continue
    const [x, y] = xy(mark.p)
    list.push({k: 'o', x, y, r: 5, c: SECTION})
    if (mark.vertex === undefined || !mesh.names[mark.vertex]) label(mark.p, MARK_NAMES[n++] ?? '', '#b3142c')
  }
  pts.forEach((p, i) => {
    const [x, y] = xy(p)
    list.push({k: 'o', x, y, r: 7, c: '#ffd83d'})
    label(p, POINT_NAMES[i], '#43229a')
  })
  return {list, mesh, plane, section, pts, info: section?.poly.length > 2 ? describe(mesh, plane, section) : null, flat: pts.length === 3 && !plane}
}

// ---------- Попадание мышкой ----------

const SNAPS = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1]

/** x, y в единицах фигуры, scale: сколько в единице пикселей. Рёбра важнее граней, видимые важнее невидимых. */
export function pick(state, x, y, scale) {
  const mesh = makeMesh(state.type, state.params)
  const {xy, toward} = camera(state.yaw, state.pitch)
  let best = null
  mesh.edges.forEach((edge, e) => {
    if (edge.soft) return
    const [ax, ay] = xy(mesh.v[edge.a])
    const [bx, by] = xy(mesh.v[edge.b])
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2
    if (l2 < 1e-9) return
    let t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2))
    const miss = Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) * scale
    if (miss > 14) return
    const score = miss + (edge.f.some(f => dot(mesh.faces[f].n, toward) > 0) ? 0 : 5)
    if (best && best.score <= score) return
    if (!mesh.round) {
      const snap = SNAPS.find(s => Math.abs(s - t) * Math.sqrt(l2) * scale < 9)
      if (snap !== undefined) t = snap
    }
    best = {score, q: {e, t}}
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
  return null
}

const RATIO = [[1 / 4, '1 : 3'], [1 / 3, '1 : 2'], [1 / 2, '1 : 1'], [2 / 3, '2 : 1'], [3 / 4, '3 : 1']]
export function pointText(state, i) {
  const mesh = makeMesh(state.type, state.params)
  const q = state.pts[i]
  const name = POINT_NAMES[i]
  const edge = mesh.edges[q.e]
  if (!edge) return `${name} на ${mesh.round ? 'поверхности' : 'грани'}`
  const [a, b] = [mesh.names[edge.a], mesh.names[edge.b]]
  if (!a || !b) return `${name} на окружности`
  if (q.t <= 0 || q.t >= 1) return `${name} в вершине ${q.t <= 0 ? a : b}`
  const ratio = RATIO.find(([t]) => Math.abs(t - q.t) < 1e-4)?.[1] ?? `${q.t.toFixed(2)} : ${(1 - q.t).toFixed(2)}`.replaceAll('.', ',')
  return `${a}${name} : ${name}${b} = ${ratio}`
}
