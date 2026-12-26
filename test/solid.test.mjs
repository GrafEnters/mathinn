import assert from 'node:assert/strict'
import {test} from 'node:test'
import {FIGURES, defaults, drawSolid, makeMesh, pick, camera, pointAt} from '../src/solid.js'

const state = (type, pts = [], more = {}) => ({type, params: defaults(type), yaw: 0.6, pitch: 0.4, faces: 0.3, plane: 0.3, section: 0.5, cut: false, axis: false, pts, ...more})
const edge = (type, name, t = 0.5) => {
  const mesh = makeMesh(type, defaults(type))
  const e = mesh.edges.findIndex(x => !x.soft && [mesh.names[x.a] + mesh.names[x.b], mesh.names[x.b] + mesh.names[x.a]].includes(name))
  assert.ok(e >= 0, `нет ребра ${name}`)
  return {e, t: mesh.names[mesh.edges[e].a] + mesh.names[mesh.edges[e].b] === name ? t : 1 - t}
}
const area = poly => {
  let s = [0, 0, 0]
  poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; s = [s[0] + p[1] * q[2] - p[2] * q[1], s[1] + p[2] * q[0] - p[0] * q[2], s[2] + p[0] * q[1] - p[1] * q[0]] })
  return Math.hypot(...s) / 2
}

test('формула Эйлера, рёбра многогранников', () => {
  const want = {cube: [8, 12, 6], box: [8, 12, 6], tetra: [4, 6, 4], octa: [6, 12, 8], pyramid: [5, 8, 5], prism: [12, 18, 8], frustum: [8, 12, 6]}
  for (const [type, [v, e, f]] of Object.entries(want)) {
    const m = makeMesh(type, defaults(type))
    assert.deepEqual([m.v.length, m.edges.length, m.faces.length], [v, e, f], type)
  }
  for (const type of Object.keys(FIGURES)) {
    const m = makeMesh(type, defaults(type))
    assert.equal(m.v.length - m.edges.length + m.faces.length, 2, type)
    assert.ok(m.edges.every(x => x.f.length === 2), `${type}: дырка`)
    // Выпуклость: все вершины по внутреннюю сторону каждой грани.
    for (const face of m.faces) for (const p of m.v) assert.ok(face.n.reduce((s, n, i) => s + n * (p[i] - m.v[face.i[0]][i]), 0) < 1e-6, type)
  }
})

test('правильный тетраэдр: рёбра равны', () => {
  const m = makeMesh('tetra', {})
  const l = m.edges.map(e => Math.hypot(...m.v[e.a].map((x, i) => x - m.v[e.b][i])))
  assert.ok(Math.max(...l) - Math.min(...l) < 1e-9)
})

test('куб через середины AB, BB₁... даёт правильный шестиугольник', () => {
  const r = drawSolid(state('cube', [edge('cube', 'AB'), edge('cube', 'BC'), edge('cube', 'CC₁')]))
  assert.equal(r.info.name, 'шестиугольник')
  assert.equal(r.section.marks.length, 6)
  const p = r.section.poly
  const sides = p.map((a, i) => Math.hypot(...a.map((x, j) => x - p[(i + 1) % 6][j])))
  assert.ok(sides.every(s => Math.abs(s - 0.8 * Math.SQRT2) < 1e-9))
  assert.ok(Math.abs(r.info.tilt - 54.7356) < 1e-3)
})

test('куб через A, B₁, D₁ даёт равносторонний треугольник', () => {
  const r = drawSolid(state('cube', [edge('cube', 'AB', 0), edge('cube', 'BB₁', 1), edge('cube', 'DD₁', 1)]))
  assert.equal(r.info.name, 'треугольник')
  assert.ok(Math.abs(area(r.section.poly) - Math.sqrt(3) / 4 * (1.6 * Math.SQRT2) ** 2) < 1e-9)
})

test('диагональное сечение куба: прямоугольник', () => {
  const r = drawSolid(state('cube', [edge('cube', 'AB', 0), edge('cube', 'CC₁', 0), edge('cube', 'AA₁', 1)]))
  assert.equal(r.info.name, 'четырёхугольник')
  assert.ok(Math.abs(r.info.tilt - 90) < 1e-9)
  assert.ok(Math.abs(area(r.section.poly) - 1.6 * 1.6 * Math.SQRT2) < 1e-9)
})

test('плоскость по грани и точки на одной прямой', () => {
  const face = drawSolid(state('cube', [edge('cube', 'AB'), edge('cube', 'BC'), edge('cube', 'CD')]))
  assert.equal(face.info.name, 'четырёхугольник')
  assert.ok(face.info.tilt < 1e-6)
  assert.equal(drawSolid(state('cube', [edge('cube', 'AB', 0), edge('cube', 'AB', 0.5), edge('cube', 'AB', 1)])).flat, true)
})

test('горизонтальные и наклонные сечения круглых тел', () => {
  const m = makeMesh('cylinder', defaults('cylinder'))
  const side = (i, v) => ({f: 2 + i, k: 1, u: 0, v}) // точка на образующей
  assert.ok(pointAt(m, side(0, 0.5)))
  assert.equal(drawSolid(state('cylinder', [side(0, 0.5), side(24, 0.5), side(48, 0.5)])).info.name, 'круг')
  assert.equal(drawSolid(state('cylinder', [side(0, 0.4), side(24, 0.5), side(48, 0.6)])).info.name, 'эллипс')
  const ball = drawSolid(state('sphere', [{f: 5, k: 1, u: 0.2, v: 0.2}, {f: 700, k: 1, u: 0.2, v: 0.2}, {f: 1500, k: 1, u: 0.2, v: 0.2}]))
  assert.equal(ball.info.name, 'круг')
})

test('все фигуры рисуются с любых сторон, числа конечны', () => {
  for (const type of Object.keys(FIGURES)) for (const yaw of [0, 0.7, 2, 4]) for (const pitch of [-1.5, 0, 0.5, 1.5]) for (const cut of [false, true]) {
    const s = state(type, [], {yaw, pitch, cut, axis: true})
    const spots = []
    for (const [x, y] of [[0, 0], [0.35, 0.1], [-0.2, 0.3], [0.1, -0.35], [-0.4, -0.1]]) { const q = pick(s, x, y, 200); if (q) spots.push(q) }
    assert.ok(spots.length >= 3, `${type}: клик мимо`)
    const r = drawSolid({...s, pts: spots.slice(0, 3)})
    assert.ok(!/null|NaN/.test(JSON.stringify(r.list)), type)
  }
})

test('клик по ребру попадает на ребро и прилипает к середине', () => {
  const s = state('cube')
  const m = makeMesh('cube', {})
  const {xy} = camera(s.yaw, s.pitch)
  for (const e of m.edges.keys()) {
    const [x, y] = xy(pointAt(m, {e, t: 0.49}))
    const q = pick(s, x, y, 200)
    // На экране рёбра могут накладываться, тогда важнее видимое.
    const [px, py] = xy(pointAt(m, q))
    assert.ok(q.e === e ? q.t === 0.5 : Math.hypot(px - x, py - y) * 200 < 15, `ребро ${e}`)
  }
})

test('размеры меняются, точка остаётся на ребре', () => {
  const s = state('pyramid', [edge('pyramid', 'SA', 0.25)])
  const at = h => pointAt(makeMesh('pyramid', {n: 4, h}), s.pts[0])[2]
  assert.notEqual(at(1), at(2))
})
