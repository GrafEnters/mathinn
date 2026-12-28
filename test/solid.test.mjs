import {pointNear} from '../src/solid.js'
import {contacts} from '../src/build.js'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {MAX_CUTS, freeName, nameFrom, pointAt, sceneOf, textOf, usedNames, withHeirs} from '../src/build.js'
import {History} from '../src/history.js'
import {FIGURES, FLAT, defaults, makeMesh, pullVertex} from '../src/shapes.js'
import {camera, drawSolid, pick, spotAt, targetAt} from '../src/solid.js'
import {Store, cleanObject} from '../src/store.js'

// Точки и сечение через них
const through = (pts, name = 'p', cut = 0, h = 0) => [...pts.map((q, i) => ({id: `${name}${i}-`, k: 'pt', q, n: 'KLM'[i]})), ...(pts.length > 1 ? [{id: `${name}-cut`, k: 'cut', p: pts.map((_, i) => `${name}${i}-`), h, cut}] : [])]
const near = (a, b, eps = 1e-6) => a.every((x, i) => Math.abs(x - b[i]) < eps)
const state = (type, pts = [], more = {}) => ({items: through(pts), type, params: defaults(type), yaw: 0.6, pitch: 0.4, faces: 0.3, plane: 0.3, section: 0.5, axis: false, ...more})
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
  assert.equal(r.cuts[0].info.name, 'шестиугольник')
  assert.equal(r.cuts[0].marks.length, 6)
  const p = r.cuts[0].poly
  const sides = p.map((a, i) => Math.hypot(...a.map((x, j) => x - p[(i + 1) % 6][j])))
  assert.ok(sides.every(s => Math.abs(s - 0.8 * Math.SQRT2) < 1e-9))
  assert.ok(Math.abs(r.cuts[0].info.tilt - 54.7356) < 1e-3)
})

test('куб через A, B₁, D₁ даёт равносторонний треугольник', () => {
  const r = drawSolid(state('cube', [edge('cube', 'AB', 0), edge('cube', 'BB₁', 1), edge('cube', 'DD₁', 1)]))
  assert.equal(r.cuts[0].info.name, 'треугольник')
  assert.ok(Math.abs(area(r.cuts[0].poly) - Math.sqrt(3) / 4 * (1.6 * Math.SQRT2) ** 2) < 1e-9)
})

test('диагональное сечение куба: прямоугольник', () => {
  const r = drawSolid(state('cube', [edge('cube', 'AB', 0), edge('cube', 'CC₁', 0), edge('cube', 'AA₁', 1)]))
  assert.equal(r.cuts[0].info.name, 'четырёхугольник')
  assert.ok(Math.abs(r.cuts[0].info.tilt - 90) < 1e-9)
  assert.ok(Math.abs(area(r.cuts[0].poly) - 1.6 * 1.6 * Math.SQRT2) < 1e-9)
})

test('плоскость по грани и точки на одной прямой', () => {
  const face = drawSolid(state('cube', [edge('cube', 'AB'), edge('cube', 'BC'), edge('cube', 'CD')]))
  assert.equal(face.cuts[0].info.name, 'четырёхугольник')
  assert.ok(face.cuts[0].info.tilt < 1e-6)
  assert.equal(drawSolid(state('cube', [edge('cube', 'AB', 0), edge('cube', 'AB', 0.5), edge('cube', 'AB', 1)])).flat.length, 1)
})

test('горизонтальные и наклонные сечения круглых тел', () => {
  const m = makeMesh('cylinder', defaults('cylinder'))
  const side = (i, v) => ({f: 2 + i, k: 1, u: 0, v}) // точка на образующей
  assert.ok(pointAt(m, side(0, 0.5)))
  assert.equal(drawSolid(state('cylinder', [side(0, 0.5), side(24, 0.5), side(48, 0.5)])).cuts[0].info.name, 'круг')
  assert.equal(drawSolid(state('cylinder', [side(0, 0.4), side(24, 0.5), side(48, 0.6)])).cuts[0].info.name, 'эллипс')
  const ball = drawSolid(state('sphere', [{f: 5, k: 1, u: 0.2, v: 0.2}, {f: 700, k: 1, u: 0.2, v: 0.2}, {f: 1500, k: 1, u: 0.2, v: 0.2}]))
  assert.equal(ball.cuts[0].info.name, 'круг')
})

test('все фигуры рисуются с любых сторон, числа конечны', () => {
  for (const type of Object.keys(FIGURES)) for (const yaw of [0, 0.7, 2, 4]) for (const pitch of [-1.5, 0, 0.5, 1.5]) for (const cut of [0, 1, -1]) {
    const s = state(type, [], {yaw, pitch, axis: true})
    const spots = []
    for (const [x, y] of [[0, 0], [0.35, 0.1], [-0.2, 0.3], [0.1, -0.35], [-0.4, -0.1]]) { const q = pick(s, x, y, 200); if (q) spots.push(q) }
    assert.ok(spots.length >= 3, `${type}: клик мимо`)
    const r = drawSolid({...s, items: through(spots.slice(0, 3), 'p', cut)})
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
  const at = h => pointAt(makeMesh('pyramid', {n: 4, h}), s.items[0].q)[2]
  assert.notEqual(at(1), at(2))
})

// ---------- Построения ----------

const at = (mesh, name) => `v${mesh.names.indexOf(name)}`
const side = (mesh, name) => `e${mesh.edges.findIndex(e => [mesh.names[e.a] + mesh.names[e.b], mesh.names[e.b] + mesh.names[e.a]].includes(name))}`
const build = (type, make, params = defaults(type)) => {
  const mesh = makeMesh(type, params)
  return sceneOf({type, params, items: make(mesh)})
}
const dist = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]))

test('высота, медиана и биссектриса треугольника', () => {
  const s = build('tri', m => [
    {id: 'h-', k: 'alt', a: at(m, 'C'), to: side(m, 'AB'), n: 'H'},
    {id: 'm-', k: 'med', a: at(m, 'B'), to: side(m, 'AC'), n: 'M'},
    {id: 'l-', k: 'bis', a: at(m, 'A'), to: side(m, 'BC'), n: 'L'}
  ])
  const [A, B, C] = s.mesh.v
  assert.ok(near(s.pts.get('h-').p, [C[0], A[1], 0]))
  assert.ok(near(s.pts.get('m-').p, A.map((x, i) => (x + C[i]) / 2)))
  // Биссектриса делит сторону в отношении прилежащих сторон.
  const L = s.pts.get('l-').p
  assert.ok(Math.abs(dist(B, L) / dist(L, C) - dist(A, B) / dist(A, C)) < 1e-9)
  assert.equal(textOf(s, s.items[0]), 'Высота CH к AB')
})

test('три высоты, медианы и биссектрисы сходятся в одной точке', () => {
  for (const k of ['alt', 'med', 'bis']) {
    const s = build('tri', m => [['A', 'BC'], ['B', 'AC'], ['C', 'AB']].map(([p, to], i) => ({id: `q${i}-`, k, a: at(m, p), to: side(m, to), n: 'X'}))
      .concat([{id: 'i0-', k: 'pt', n: 'K', q: {i: ['q0-', 'q1-']}}, {id: 'i1-', k: 'pt', n: 'L', q: {i: ['q1-', 'q2-']}}]))
    assert.ok(near(s.pts.get('i0-').p, s.pts.get('i1-').p), k)
  }
})

test('высота тупоугольного треугольника падает на продолжение стороны', () => {
  const s = build('tri', m => [{id: 'h-', k: 'alt', a: at(m, 'C'), to: side(m, 'AB'), n: 'H'}], {x0: 0, y0: 0, x1: 1, y1: 0, x2: -1, y2: 1})
  assert.ok(near(s.pts.get('h-').p, [-1, 0, 0]))
  assert.ok(!/null|NaN/.test(JSON.stringify(drawSolid({...state('tri'), params: {x0: 0, y0: 0, x1: 1, y1: 0, x2: -1, y2: 1}, items: s.items}).list)))
})

test('биссектриса угла четырёхугольника берёт угол самой фигуры', () => {
  const s = build('rect', m => [{id: 'l-', k: 'bis', a: at(m, 'A'), to: side(m, 'CD'), n: 'L'}])
  const [A, , , D] = s.mesh.v
  assert.ok(near(s.pts.get('l-').p, [A[0] + D[1] - A[1], D[1], 0]))
})

test('биссектриса угла по трём точкам в объёме', () => {
  const s = build('pyramid', m => [
    {id: 'b-', k: 'bis', p: [at(m, 'A'), at(m, 'S'), at(m, 'B')], n: 'L'},
    {id: 'd-', k: 'bis', p: [at(m, 'A'), at(m, 'B'), at(m, 'C')], n: 'L'},
    {id: 'x-', k: 'bis', p: [at(m, 'A'), at(m, 'A'), at(m, 'C')], n: 'L'}
  ])
  const v = n => s.mesh.v[s.mesh.names.indexOf(n)]
  const cos = (a, p, b) => { const [u, w] = [a, b].map(q => q.map((x, i) => x - p[i])); return u.reduce((t, x, i) => t + x * w[i], 0) / Math.hypot(...u) / Math.hypot(...w) }
  for (const [id, a, p, b] of [['b-', 'A', 'S', 'B'], ['d-', 'A', 'B', 'C']]) {
    const L = s.pts.get(id).p
    assert.ok(Math.abs(cos(v(a), v(p), L) - cos(v(b), v(p), L)) < 1e-9)
  }
  assert.equal(s.drops.has('x-'), false)
  assert.equal(textOf(s, s.items[0]), 'Биссектриса SL угла ASB')
  assert.ok(!/null|NaN/.test(JSON.stringify(drawSolid({...state('pyramid'), items: s.items}).list)))
})

test('биссектриса — луч: за сторону идёт, назад нет', () => {
  const s = build('tri', m => [
    {id: 'l-', k: 'bis', a: at(m, 'A'), to: side(m, 'BC'), n: 'L'},
    {id: 'p-', k: 'pt', n: 'P', q: {s: 'l-', t: 1.5}}, {id: 'q-', k: 'pt', n: 'Q', q: {s: 'l-', t: -0.5}},
    {id: 'x-', k: 'pt', n: 'X', q: {x: 0, y: -3}},
    {id: 'a-', k: 'line', a: 'p-', b: 'x-'}, {id: 'b-', k: 'line', a: 'q-', b: 'x-'},
    {id: 'i-', k: 'pt', n: 'I', q: {i: ['l-', 'a-']}}, {id: 'j-', k: 'pt', n: 'J', q: {i: ['l-', 'b-']}}
  ])
  assert.ok(near(s.pts.get('i-').p, s.pts.get('p-').p))
  assert.equal(s.pts.has('j-'), false)
})

test('центр шара виден и годится для построений', () => {
  const items = [{id: 'p-', k: 'pt', n: 'K', q: {f: 300, k: 1, u: 0.3, v: 0.3}}, {id: 'a-', k: 'seg', a: 'c', b: 'p-'}]
  const s = {...state('sphere'), axis: false, items}
  const drawn = drawSolid(s)
  assert.ok(drawn.list.some(o => o.k === 't' && o.v === 'O'))
  assert.equal(pointNear(s, drawn, 0, 0, 200), 'c')
  assert.equal(textOf(drawn, items[1]), 'Отрезок OK')
})

test('точки, где линии проходят сквозь поверхность', () => {
  for (const type of ['sphere', 'cube', 'cylinder', 'pyramid']) {
    const s = sceneOf({type, params: defaults(type), items: [
      {id: 'p-', k: 'pt', n: 'K', q: {f: type === 'sphere' ? 300 : 3, k: 1, u: 0.3, v: 0.3}}, {id: 'q-', k: 'pt', n: 'M', q: {f: type === 'sphere' ? 1200 : 5, k: 1, u: 0.2, v: 0.3}},
      {id: 'r-', k: 'pt', n: 'N', q: {f: type === 'sphere' ? 700 : 0, k: 1, u: 0.3, v: 0.3}},
      {id: 'b-', k: 'bis', p: ['p-', 'r-', 'q-'], n: 'L'}, {id: 'x-', k: 'pt', n: 'X', q: {i: ['b-', 'body'], w: 1}}
    ].filter(o => type !== 'pyramid' || o.id !== 'q-' || (o.q = {f: 1, k: 1, u: 0.2, v: 0.3}))})
    const x = s.pts.get('x-')?.p
    assert.ok(x, type)
    // Точка на поверхности и дальше основания биссектрисы.
    assert.ok(Math.abs(Math.max(...s.mesh.faces.map(f => f.n.reduce((t, n, i) => t + n * x[i], 0) - f.k))) < 1e-9)
    assert.ok(contacts(s).some(p => near(p, x)))
    assert.equal(textOf(s, s.items.at(-1)), 'X = NL ∩ поверхность')
  }
})

test('копия повторяет исходные точки', () => {
  const make = m => [{id: 'h-', k: 'alt', a: at(m, 'C'), to: side(m, 'AB'), n: 'H'}, {id: 'c-', k: 'copy', p: [at(m, 'A'), 'h-', at(m, 'C')], x: 4, y: 0}]
  for (const params of [defaults('tri'), {...defaults('tri'), x2: 0.7, y2: 1.5}]) {
    const s = build('tri', make, params)
    const want = [s.mesh.v[0], s.pts.get('h-').p, s.mesh.v[2]].map(p => [p[0] + 4, p[1], 0])
    s.copies[0].poly.forEach((p, i) => assert.ok(near(p, want[i])))
    assert.equal(textOf(s, s.items[1]), 'Копия AHC')
  }
})

test('окружность, пересечения и касательные', () => {
  const s = build('tri', m => [
    {id: 'k-', k: 'pt', n: 'K', q: {x: 0, y: 0}}, {id: 'p-', k: 'pt', n: 'P', q: {x: 2, y: 0}}, {id: 'i-', k: 'pt', n: 'I', q: {x: 0.2, y: 0}},
    {id: 'o-', k: 'circ', a: 'k-', r: 1}, {id: 'v-', k: 'circ', a: 'k-', b: at(m, 'A'), r: 1},
    {id: 't-', k: 'tan', a: 'p-', to: 'o-', w: 0, n: 'N'}, {id: 'u-', k: 'tan', a: 'p-', to: 'o-', w: 1, n: 'Q'}, {id: 'z-', k: 'tan', a: 'i-', to: 'o-', w: 0, n: 'R'},
    {id: 'e-', k: 'pt', n: 'E', q: {o: 'o-', t: 1}}, {id: 'g-', k: 'tan', a: 'e-', to: 'o-', w: 0},
    {id: 'l-', k: 'line', a: 'k-', b: 'p-'}, {id: 'x-', k: 'pt', n: 'X', q: {i: ['l-', 'o-'], w: 1}}
  ])
  assert.ok(near(s.pts.get('t-').p, [0.5, Math.sqrt(3) / 2, 0]))
  assert.ok(near(s.pts.get('u-').p, [0.5, -Math.sqrt(3) / 2, 0]))
  assert.equal(s.lines.has('z-'), false)
  const g = s.lines.get('g-')
  assert.ok(Math.abs((g.b[0] - g.a[0]) * Math.cos(1) + (g.b[1] - g.a[1]) * Math.sin(1)) < 1e-9)
  assert.ok(near(s.pts.get('x-').p, [-1, 0, 0]))
  assert.ok(Math.abs(s.circles.get('v-').r - Math.hypot(1.3, 0.9)) < 1e-9)
  assert.deepEqual(['v-', 't-', 'g-', 'x-'].map(id => textOf(s, s.items.find(o => o.id === id))), ['Окружность с центром K через A', 'Касательная PN', 'Касательная в точке E', 'X = KP ∩ окружность'])
  assert.ok(!/null|NaN/.test(JSON.stringify(drawSolid({...state('tri'), items: s.items}).list)))
})

test('окружность касается стороны и других окружностей, точки отмечены', () => {
  const s = build('rect', m => [
    {id: 'k-', k: 'pt', n: 'K', q: {x: 0, y: 0}}, {id: 'o-', k: 'circ', a: 'k-', to: side(m, 'AB'), r: 9},
    {id: 'p-', k: 'pt', n: 'P', q: {x: 1.7, y: 0}}, {id: 'u-', k: 'circ', a: 'p-', r: 0.85}
  ], {a: 3.4, b: 1.7})
  assert.ok(Math.abs(s.circles.get('o-').r - 0.85) < 1e-9)
  const all = contacts(s)
  // Низ, верх, касание окружностей, вторая окружность со сторонами в трёх точках.
  for (const p of [[0, -0.85, 0], [0, 0.85, 0], [0.85, 0, 0], [1.7, 0.85, 0], [1.7, -0.85, 0]]) assert.ok(all.some(q => dist(p, q) < 1e-3), String(p))
  assert.equal(all.length, 5)
  assert.equal(textOf(s, s.items[1]), 'Окружность с центром K, касается AB')
})

test('невидимая часть отрезка находится точно', () => {
  // Диагональ куба вся внутри, отрезок из видимой вершины наружу весь снаружи.
  const s = build('cube', m => [{id: 'a-', k: 'seg', a: at(m, 'A'), b: at(m, 'C₁')}])
  for (const type of ['cube', 'sphere', 'cylinder']) for (const yaw of [0.3, 1.2, 2.7, 4]) {
    const items = type === 'cube' ? s.items : [{id: 'p-', k: 'pt', n: 'K', q: {f: 3, k: 1, u: 0.3, v: 0.3}}, {id: 'q-', k: 'pt', n: 'L', q: {f: 40, k: 1, u: 0.3, v: 0.3}}, {id: 'a-', k: 'seg', a: 'p-', b: 'q-'}]
    const view = {...state(type), items, yaw, pitch: 0.4}
    const drawn = drawSolid(view)
    const inside = drawn.list.slice(drawn.base.length).filter(o => o.k === 'l' && o.dash)
    assert.equal(inside.length, 1, `${type} ${yaw}`)
  }
})

test('высота пирамиды: к основанию и к ребру', () => {
  const s = build('pyramid', m => [
    {id: 'h-', k: 'alt', a: at(m, 'S'), to: 'f0', n: 'H'},
    {id: 'k-', k: 'alt', a: at(m, 'S'), to: side(m, 'AB'), n: 'H'},
    {id: 'c-', k: 'cut', p: ['h-', 'k-', at(m, 'S')], h: 0, cut: 0}
  ])
  assert.ok(near(s.pts.get('h-').p, s.mesh.center))
  const [A, B] = ['A', 'B'].map(n => s.mesh.v[s.mesh.names.indexOf(n)])
  assert.ok(near(s.pts.get('k-').p, A.map((x, i) => (x + B[i]) / 2)))
  assert.equal(textOf(s, s.items[0]), 'Высота SH к ABCD')
  // Сечение через основания высот: осевое, перпендикулярно основанию.
  assert.ok(Math.abs(s.cuts[0].plane.n[2]) < 1e-9)
})

test('медиана тетраэдра приходит в точку пересечения медиан грани', () => {
  const s = build('tetra', m => [{id: 'm-', k: 'med', a: at(m, 'S'), to: 'f0', n: 'M'}, {id: 'h-', k: 'alt', a: at(m, 'S'), to: 'f0', n: 'H'}])
  assert.ok(near(s.pts.get('m-').p, s.pts.get('h-').p))
})

test('диагонали куба пересекаются, скрещивающиеся прямые нет', () => {
  const s = build('cube', m => [
    {id: 'a-', k: 'seg', a: at(m, 'A'), b: at(m, 'C₁')}, {id: 'b-', k: 'seg', a: at(m, 'B'), b: at(m, 'D₁')}, {id: 'c-', k: 'line', a: at(m, 'A'), b: at(m, 'C')},
    {id: 'x-', k: 'pt', n: 'K', q: {i: ['a-', 'b-']}}, {id: 'y-', k: 'pt', n: 'L', q: {i: ['b-', 'c-']}}
  ])
  assert.ok(near(s.pts.get('x-').p, [0, 0, 0]))
  assert.equal(s.pts.has('y-'), false)
})

test('несколько сечений: каждое на месте, отрезанное пропадает', () => {
  const horizontal = (z, name, cut, h) => through(['AA₁', 'BB₁', 'CC₁'].map(n => edge('cube', n, z)), name, cut, h)
  const slant = [edge('cube', 'AB', 0), edge('cube', 'BB₁', 1), edge('cube', 'DD₁', 1)]
  for (const cut of [0, 1, -1]) for (const yaw of [0.3, 2, 4]) {
    const items = [...horizontal(0.25, 'a', 0, 0), ...horizontal(0.75, 'b', cut, 1), ...through(slant, 'c', 0, 2)]
    const r = drawSolid({...state('cube'), yaw, items})
    assert.deepEqual(r.cuts.map(c => c.info.name), ['четырёхугольник', 'четырёхугольник', 'треугольник'])
    assert.ok(!/null|NaN/.test(JSON.stringify(r.list)))
    // Без отрезанной части ничего не рисуется по ту сторону плоскости.
    const top = r.cuts[1].plane
    if (cut) assert.ok(r.gone(r.mesh.v[r.mesh.names.indexOf(top.n[2] * cut > 0 ? 'A₁' : 'A')]))
  }
  // Шесть плоскостей сразу рисуются быстро.
  const many = Array.from({length: MAX_CUTS}, (_, i) => through([edge('cube', 'AA₁', 0.1 + i * 0.13), edge('cube', 'BB₁', 0.9 - i * 0.12), edge('cube', 'CC₁', 0.2 + i * 0.1)], `m${i}`, 0, i)).flat()
  const start = performance.now()
  for (let i = 0; i < 20; i++) drawSolid({...state('cube'), yaw: i, items: many})
  assert.ok((performance.now() - start) / 20 < 16, `кадр ${(performance.now() - start) / 20} мс`)
})

test('секущая делит плоскую фигуру', () => {
  const s = state('rect', [edge('rect', 'AB', 0.5), edge('rect', 'CD', 0.5)])
  assert.equal(drawSolid(s).cuts[0].info.name, 'площади частей 1 : 1')
  for (const type of Object.keys(FLAT)) for (const cut of [0, 1, -1]) {
    const q = [pick(state(type), -0.3, 0.1, 200), pick(state(type), 0.5, -0.2, 200)]
    const r = drawSolid({...state(type), axis: true, items: through(q, 'p', cut)})
    assert.ok(r.cuts[0].info && !/null|NaN/.test(JSON.stringify(r.list)), type)
  }
})

test('вершину плоской фигуры можно тянуть, вывернуть нельзя', () => {
  for (const type of ['tri', 'right', 'iso', 'rect', 'para', 'rhomb', 'trap', 'quad']) {
    const {v} = makeMesh(type, defaults(type))
    const start = [...v]
    start.forEach(([x, y], i) => {
      const next = pullVertex(type, defaults(type), i, x * 1.06, y * 1.06)
      assert.ok(next, `${type} ${i}`)
      const now = makeMesh(type, next).v[i]
      assert.ok(Math.hypot(now[0] - x * 1.06, now[1] - y * 1.06) < 0.02, `${type} ${i}: ${now} вместо ${x * 1.06}, ${y * 1.06}`)
    })
  }
  assert.equal(pullVertex('tri', defaults('tri'), 2, 0, -0.9), null)
})

test('цель высоты: из вершины пирамиды сквозь стенку видно основание', () => {
  const s = {...state('pyramid'), pitch: 0.36}
  const scene = sceneOf(s)
  const [x, y] = camera(s.yaw, s.pitch).xy(scene.mesh.center)
  assert.equal(targetAt(s, scene, x, y, 200, at(scene.mesh, 'S'), 'alt'), 'f0')
  // На плоскости хватает щелчка внутри треугольника.
  const flat = state('tri')
  const f = sceneOf(flat)
  assert.equal(targetAt(flat, f, -0.2, 0.7, 200, at(f.mesh, 'C'), 'alt'), side(f.mesh, 'AB'))
})

test('точка прилипает к пересечению и едет по отрезку', () => {
  const s = {...state('tri')}
  const m = makeMesh('tri', s.params)
  s.items = [{id: 'h-', k: 'alt', a: at(m, 'C'), to: side(m, 'AB'), n: 'H'}, {id: 'm-', k: 'med', a: at(m, 'B'), to: side(m, 'AC'), n: 'M'}]
  const scene = sceneOf({...s, items: [...s.items, {id: 'x-', k: 'pt', n: 'K', q: {i: ['h-', 'm-']}}]})
  const [x, y] = scene.pts.get('x-').p
  assert.deepEqual(spotAt(s, sceneOf(s), x + 0.01, -y, 200).q, {i: ['h-', 'm-']})
  assert.equal(spotAt(s, sceneOf(s), -0.4, 0.75, 200).q.s, 'h-')
  assert.deepEqual(withHeirs(scene.items, 'h-').sort(), ['h-', 'x-'])
})

test('отмена и возврат, частые правки одним шагом', () => {
  const store = new Store('я', () => {})
  const history = new History(store)
  const pt = t => ({id: 'p-1', t: 'geo', on: 'solid', k: 'pt', n: 'K', q: {e: 1, t}, z: 5})
  history.commit([pt(0.1)])
  for (const t of [0.2, 0.3, 0.4]) history.commit([pt(t)], [], 'тянут')
  history.seal()
  history.commit([], ['p-1'])
  assert.equal(store.get('p-1'), undefined)
  history.undo()
  assert.equal(store.get('p-1').q.t, 0.4)
  history.undo()
  assert.equal(store.get('p-1').q.t, 0.1)
  history.undo()
  assert.equal(store.get('p-1'), undefined)
  history.redo(); history.redo()
  assert.equal(store.get('p-1').q.t, 0.4)
  store.flush()
})

test('чужие построения с мусором очищаются', () => {
  assert.equal(cleanObject({id: 'x', t: 'geo', k: 'evil'}), null)
  const o = cleanObject({id: 'x', t: 'geo', k: 'cut', p: ['<b>', 5, null, 7], h: 99, cut: 50, on: 'x'})
  assert.deepEqual([o.p.length, o.p[0], o.h, o.cut, o.on], [3, '-', MAX_CUTS - 1, 1, 'solid'])
  const junk = ['pt', 'seg', 'line', 'alt', 'bis', 'med', 'cut', 'copy', 'circ', 'tan'].map((k, i) => cleanObject({id: `j${i}-`, t: 'geo', k, a: `j${i}-`, to: 'e999', b: 'v999', p: ['f1'], q: {i: ['j0-', 'j0-']}, n: '<b>'}))
  assert.ok(drawSolid({...state('cube'), items: junk}).list.length)
})

test('биссектриса угла на плоскости: делит угол и доходит до стороны', () => {
  const half = (s, id) => { const {rays, p, foot} = s.drops.get(id); const d = foot.map((x, i) => x - p[i]); const [u, w] = rays.map(q => q.reduce((t, x, i) => t + x * d[i], 0)); return Math.abs(u - w) < 1e-9 }
  const onSide = (mesh, p) => mesh.edges.some(e => { const [a, b] = [mesh.v[e.a], mesh.v[e.b]]; return Math.abs(Math.hypot(a[0] - p[0], a[1] - p[1]) + Math.hypot(b[0] - p[0], b[1] - p[1]) - Math.hypot(a[0] - b[0], a[1] - b[1])) < 1e-6 })
  for (const type of Object.keys(FLAT).filter(t => t !== 'circle')) {
    const {v} = makeMesh(type, defaults(type))
    v.forEach((_, i) => {
      const s = build(type, () => [{id: 'l-', k: 'bis', p: [`v${(i + v.length - 1) % v.length}`, `v${i}`, `v${(i + 1) % v.length}`], n: 'L'}])
      assert.ok(half(s, 'l-') && onSide(s.mesh, s.pts.get('l-').p), `${type} ${i}`)
    })
  }
  // Точки на сторонах взяты не в вершинах: конец всё равно на стороне AC, а не посреди фигуры.
  const near3 = build('tri', m => [{id: 'k-', k: 'pt', n: 'K', q: {e: 0, t: 0.5}}, {id: 'l-', k: 'bis', p: ['k-', at(m, 'B'), at(m, 'C')], n: 'L'}])
  assert.ok(half(near3, 'l-') && onSide(near3.mesh, near3.pts.get('l-').p))
  // Между точками угла есть своя линия: конец на ней.
  const own = build('quad', m => [{id: 'd-', k: 'seg', a: at(m, 'A'), b: at(m, 'C')}, {id: 'l-', k: 'bis', p: [at(m, 'A'), at(m, 'B'), at(m, 'C')], n: 'L'}])
  const [A, , C] = own.mesh.v
  const L = own.pts.get('l-').p
  assert.ok(Math.abs((C[0] - A[0]) * (L[1] - A[1]) - (C[1] - A[1]) * (L[0] - A[0])) < 1e-9)
  // Угол в центре окружности и угол снаружи фигуры.
  const round = build('circle', () => [{id: 'k-', k: 'pt', n: 'K', q: {o: 'o', t: 0}}, {id: 'm-', k: 'pt', n: 'M', q: {o: 'o', t: 1}}, {id: 'l-', k: 'bis', p: ['k-', 'c', 'm-'], n: 'L'},
    {id: 'x-', k: 'pt', n: 'X', q: {x: 4, y: 0}}, {id: 'y-', k: 'bis', p: ['k-', 'x-', 'm-'], n: 'Y'}])
  assert.ok(half(round, 'l-') && Math.abs(Math.hypot(...round.pts.get('l-').p) - 1.35) < 1e-9)
  assert.ok(half(round, 'y-'))
  assert.ok(!/null|NaN/.test(JSON.stringify(drawSolid({...state('circle'), items: round.items}).list)))
})

test('названия вершин', () => {
  const s = sceneOf({type: 'cube', params: {}, names: {v0: 'M', c: 'Q'}, items: [{id: 's-', k: 'seg', a: 'v0', b: 'v1'}]})
  assert.equal(textOf(s, s.items[0]), 'Отрезок MB')
  assert.equal(s.pts.get('c').name, 'Q')
  assert.equal(freeName('med', usedNames(s.mesh, [])), 'M₁')
  assert.equal(makeMesh('sphere', {}, {v5: 'Z'}).names[5], '')
  assert.deepEqual(['a1', " b' ", 'ж', '1a', '<b>', 'ABCDE', 'A₁'].map(nameFrom), ['A₁', 'B′', 'Ж', null, null, null, 'A₁'])
  const clean = cleanObject({id: 'solid', t: 'solid', type: 'cube', names: {v0: 'M', v1: '<b>', __proto__x: 'A', c: 5}})
  assert.deepEqual(clean.names, {v0: 'M'})
  assert.deepEqual(cleanObject({id: 'solid', t: 'solid', type: 'cube'}).names, {})
})
