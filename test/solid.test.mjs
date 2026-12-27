import assert from 'node:assert/strict'
import {test} from 'node:test'
import {MAX_CUTS, pointAt, sceneOf, textOf, withHeirs} from '../src/build.js'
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
  const junk = ['pt', 'seg', 'line', 'alt', 'bis', 'med', 'cut'].map((k, i) => cleanObject({id: `j${i}-`, t: 'geo', k, a: `j${i}-`, to: 'e999', b: 'v999', p: ['f1'], q: {i: ['j0-', 'j0-']}, n: '<b>'}))
  assert.ok(drawSolid({...state('cube'), items: junk}).list.length)
})
