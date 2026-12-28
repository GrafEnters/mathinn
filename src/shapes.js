import {TAU, cross, dot, sub, unit} from './vec.js'

// Каталог фигур и их сетки: вершины, грани, рёбра. Плоская фигура — сетка из одной грани при z = 0.

export const ROUND = 72
const LOW = 'ABCDEFGH'
export const SUB = '₀₁₂₃₄₅₆₇₈₉'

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

// Планиметрия. Без подписи у параметра — его меняют, только перетаскивая вершину.
const free = (list) => Object.fromEntries(list.flatMap(([x, y], i) => [[`x${i}`, ['', -3, 3, 0.01, x]], [`y${i}`, ['', -3, 3, 0.01, y]]]))
export const FLAT = {
  tri: {name: 'Треугольник', params: free([[-1.3, -0.9], [1.4, -0.9], [-0.4, 1.1]])},
  right: {name: 'Прямоугольный треугольник', params: {a: ['Катет BC', 0.5, 3.4, 0.05, 2.4], b: ['Катет AC', 0.5, 3.4, 0.05, 1.8]}},
  iso: {name: 'Равнобедренный треугольник', params: {a: ['Основание', 0.5, 3.4, 0.05, 2], h: ['Высота', 0.5, 3.4, 0.05, 2.2]}},
  rect: {name: 'Прямоугольник', params: {a: ['Длина', 0.5, 3.4, 0.05, 2.6], b: ['Ширина', 0.5, 3.4, 0.05, 1.7]}},
  para: {name: 'Параллелограмм', params: {a: ['Сторона AB', 0.5, 3, 0.05, 2], b: ['Сторона AD', 0.5, 3, 0.05, 1.7], w: ['Угол A', 20, 160, 1, 60]}},
  rhomb: {name: 'Ромб', params: {a: ['Диагональ AC', 0.5, 3.4, 0.05, 3], b: ['Диагональ BD', 0.5, 3.4, 0.05, 2]}},
  trap: {name: 'Трапеция', params: {a: ['Низ', 0.5, 3.4, 0.05, 3], b: ['Верх', 0.3, 3.4, 0.05, 1.5], h: ['Высота', 0.5, 3, 0.05, 1.7], s: ['Сдвиг верха', -1.5, 1.5, 0.05, -0.2]}},
  quad: {name: 'Четырёхугольник', params: free([[-1.4, -0.9], [1.2, -1.1], [1.4, 0.6], [-0.7, 1.2]])},
  reg: {name: 'Правильный многоугольник', params: {n: ['Сторон', 3, 8, 1, 6]}},
  circle: {name: 'Окружность', params: {}}
}
const ANY = {...FIGURES, ...FLAT}
export const paramsOf = type => ANY[type].params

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
  return {v, faces, names: v.map(() => ''), r, center: [0, 0, 0]}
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

const letters = n => [...LOW.slice(0, n)]
function flatShape(type, p) {
  const poly = (list, names = letters(list.length)) => ({v: list.map(([x, y]) => [x, y, 0]), names})
  const up = (p.h ?? p.b) / 2
  switch (type) {
    case 'tri': return poly([0, 1, 2].map(i => [p[`x${i}`], p[`y${i}`]]))
    case 'quad': return poly([0, 1, 2, 3].map(i => [p[`x${i}`], p[`y${i}`]]))
    case 'right': return poly([[-p.a / 2, -up], [p.a / 2, -up], [-p.a / 2, up]], ['C', 'B', 'A'])
    case 'iso': return poly([[-p.a / 2, -up], [p.a / 2, -up], [0, up]])
    case 'rect': return poly([[-p.a / 2, -up], [p.a / 2, -up], [p.a / 2, up], [-p.a / 2, up]])
    case 'rhomb': return poly([[-p.a / 2, 0], [0, -up], [p.a / 2, 0], [0, up]])
    case 'trap': return poly([[-p.a / 2, -up], [p.a / 2, -up], [p.s + p.b / 2, up], [p.s - p.b / 2, up]])
    case 'para': {
      const [c, h] = [p.b * Math.cos(p.w * Math.PI / 180) / 2, p.b * Math.sin(p.w * Math.PI / 180) / 2]
      return poly([[-p.a / 2 - c, -h], [p.a / 2 - c, -h], [p.a / 2 + c, h], [-p.a / 2 + c, h]])
    }
    case 'reg': return {...poly(ring(p.n, 1.35, 0, -Math.PI / 2 - Math.PI / p.n)), center: [0, 0, 0]}
    default: return {...poly(ring(120, 1.35, 0), Array(120).fill('')), center: [0, 0, 0]}
  }
}

/** Вершину плоской фигуры i потянули в точку (x, y): новые размеры или null, если так нельзя. */
export function pullVertex(type, params, i, x, y) {
  const p = cleanParams(type, params)
  const [w, h] = [Math.abs(x) * 2, Math.abs(y) * 2]
  const next = {...p}
  switch (type) {
    case 'tri': case 'quad': Object.assign(next, {[`x${i}`]: x, [`y${i}`]: y}); break
    case 'right': case 'rect': Object.assign(next, {a: w, b: h}); break
    case 'iso': Object.assign(next, i === 2 ? {h} : {a: w, h}); break
    case 'rhomb': Object.assign(next, i % 2 ? {b: h} : {a: w}); break
    case 'trap': Object.assign(next, i < 2 ? {a: w, h} : {h, b: 2 * (i === 2 ? x - p.s : p.s - x)}); break
    case 'para': {
      const c = i % 2 ? p.a - w : w - p.a
      Object.assign(next, {b: Math.hypot(c, h), w: Math.atan2(h, c) * 180 / Math.PI})
      break
    }
    default: return null
  }
  const clean = cleanParams(type, next)
  // Вытянутый в линию или вывернутый многоугольник не годится.
  const v = flatShape(type, clean).v
  const turns = v.map((a, j) => cross(sub(v[(j + 1) % v.length], a), sub(v[(j + 2) % v.length], v[(j + 1) % v.length]))[2])
  return turns.every(t => t > 0.08) || turns.every(t => t < -0.08) ? clean : null
}

export const defaults = type => Object.fromEntries(Object.entries(ANY[type].params).map(([k, d]) => [k, d[4]]))

export function cleanParams(type, raw) {
  return Object.fromEntries(Object.entries(ANY[type].params).map(([k, [, min, max, step, start]]) => {
    const n = Number(raw?.[k])
    return [k, Number.isFinite(n) ? Math.min(max, Math.max(min, step === 1 ? Math.round(n) : n)) : start]
  }))
}

// Последняя сетка каждой вкладки: плоская и объёмная не вытесняют друг друга.
const cache = {}
/** names — свои названия вершин {v0: 'M', c: 'P'}, остальные остаются как у фигуры */
export function makeMesh(type, params, names = {}) {
  const p = cleanParams(type, params)
  const key = type + JSON.stringify([p, names])
  const flat = Object.hasOwn(FLAT, type)
  if (cache[flat]?.key === key) return cache[flat].mesh
  const mesh = flat ? flatShape(type, p) : shape(type, p)
  if (flat) mesh.faces = [{i: mesh.v.map((_, i) => i)}]
  mesh.own = mesh.names
  mesh.names = mesh.own.map((name, i) => name && (names[`v${i}`] ?? name))
  mesh.centerName = names.c ?? 'O'
  mesh.flat = flat
  mesh.round = ['cylinder', 'cone', 'conefr', 'sphere', 'circle'].includes(type)
  const byPair = new Map()
  mesh.faces.forEach((face, f) => {
    const pts = face.i.map(i => mesh.v[i])
    face.n = flat ? [0, 0, 1] : unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])))
    if (dot(face.n, pts[0]) < 0) { face.i.reverse(); face.n = face.n.map(x => -x) }
    face.k = dot(face.n, pts[0])
    face.i.forEach((a, k) => {
      const b = face.i[(k + 1) % face.i.length]
      const id = a < b ? `${a}|${b}` : `${b}|${a}`
      if (byPair.has(id)) byPair.get(id).f.push(f)
      else byPair.set(id, {a: Math.min(a, b), b: Math.max(a, b), f: [f]})
    })
  })
  mesh.edges = [...byPair.values()].map(e => ({...e, soft: e.f.every(f => mesh.faces[f].soft)}))
  if (!flat && !mesh.r) {
    // Высота: из вершины или центра верхнего основания в центр нижнего.
    const zs = mesh.v.map(q => q[2])
    mesh.axis = [[0, 0, Math.max(...zs)], [0, 0, type === 'octa' ? 0 : Math.min(...zs)]]
    mesh.center = mesh.axis[1]
  }
  cache[flat] = {key, mesh}
  return mesh
}
