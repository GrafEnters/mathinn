import {DROPS, MAX_CUTS, freeName, sceneOf, textOf, usedNames, withHeirs} from './build.js'
import {History} from './history.js'
import {paintSolid} from './paint.js'
import {FIGURES, FLAT, defaults, paramsOf, pullVertex} from './shapes.js'
import {HUES, cameraOf, drawSolid, lineNear, pick, pointNear, spotAt, targetAt} from './solid.js'
import {dot, len, cross, sub} from './vec.js'

// Независимые части: пока один строит, другой крутит фигуру или меняет прозрачность, и правки не спорят.
const SPACES = {
  solid: {
    title: 'Стереометрия', figures: FIGURES, need: 3,
    parts: {
      solid: ['solid', {type: 'cube', params: {}, cut: false, pts: []}],
      turn: ['turn', {yaw: -1.25, pitch: 0.36, zoom: 1}],
      look: ['look', {faces: 0.35, plane: 0.35, section: 0.6, axis: false}]
    },
    see: {faces: 'Стенки', plane: 'Плоскость', section: 'Сечение внутри'},
    axis: 'Показать высоту'
  },
  flat: {
    title: 'Планиметрия', figures: FLAT, need: 2,
    parts: {
      flat: ['flat', {type: 'tri', params: {}}],
      pan: ['pan', {x: 0, y: 0, zoom: 1}],
      look2: ['look', {faces: 0.35, plane: 0.35, section: 0.5, axis: true}]
    },
    see: {faces: 'Заливка', section: 'Часть за секущей'},
    axis: 'Показать центр'
  }
}

const DROP_ICON = {
  alt: '<path d="M4 20h16M12 20V4M12 15h5v5"/>',
  bis: '<path d="M20 5 4 19h17M4 19l15-6"/>',
  med: '<path d="M3 20h18L8 4zM8 4l4 16"/><circle cx="12" cy="20" r="2.2" fill="currentColor"/>'
}
// Инструмент: [клавиша, название, значок]. Клавиши M и D заняты микрофоном и звуком.
const TOOLS = {
  select: ['V', 'Выбрать и двигать', '<path d="M6 3l13 8-6 1.5-3 6z"/>'],
  pt: ['P', 'Точка', '<circle cx="12" cy="12" r="3.5" fill="currentColor"/>'],
  cut: ['S', 'Сечение', '<path d="M3 15 9 7h12l-6 8zM12 3v8M12 15v6"/>'],
  seg: ['L', 'Отрезок', '<path d="M6 18 18 6"/><circle cx="5" cy="19" r="2" fill="currentColor"/><circle cx="19" cy="5" r="2" fill="currentColor"/>'],
  line: ['I', 'Прямая', '<path d="M2 22 22 2"/><circle cx="8.5" cy="15.5" r="2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="2" fill="currentColor"/>'],
  alt: ['H', 'Высота', DROP_ICON.alt],
  bis: ['B', 'Биссектриса', DROP_ICON.bis],
  med: ['N', 'Медиана', DROP_ICON.med]
}
const WHOSE = {alt: 'высоту', bis: 'биссектрису', med: 'медиану'}

const newId = () => crypto.randomUUID().slice(0, 13)
const svg = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
const clampZoom = v => Math.min(3, Math.max(0.4, v))

/** Одна общая фигура на двоих: поворот, построения и прозрачность видны обоим. on: 'solid' объёмные, 'flat' плоские. */
export class Figures {
  tool = 'select'
  #frame = 0
  #action = null
  #picked = [] // точки, уже выбранные для текущего построения: {ref, made}
  #hover = null
  #sel = null
  #lit = null
  #note = ''
  #pointers = new Map()
  #touches = new Map()
  #lastCursor = 0
  #touch = false

  constructor(root, store, {on, send, toBoard, toast, help}) {
    Object.assign(this, {root, store, on, send, toBoard, toast, help, space: SPACES[on]})
    this.flat = on === 'flat'
    this.start = Object.assign({}, ...Object.values(this.space.parts).map(([, start]) => start))
    this.history = new History(store)
    this.canvas = el('canvas', {className: 'layer', tabIndex: 0, ariaLabel: this.space.title})
    this.view = el('div', {className: 'solid-view'}, this.canvas, this.#tools(), this.hint = el('p', {className: 'solid-hint'}))
    root.classList.add('figures')
    root.replaceChildren(this.#panel(), this.view)
    this.ctx = this.canvas.getContext('2d')
    this.resizer = new ResizeObserver(() => this.#resize())
    this.resizer.observe(this.view)
    document.fonts?.ready.then(() => this.redraw())
    this.off = new AbortController()
    const listen = (type, handler, more) => this.canvas.addEventListener(type, handler, {signal: this.off.signal, ...more})
    listen('pointerdown', e => this.#down(e))
    listen('pointermove', e => this.#move(e))
    listen('pointerup', e => this.#up(e))
    listen('pointercancel', e => this.#up(e, true))
    listen('pointerleave', () => { this.#hover = null; this.redraw() })
    listen('contextmenu', e => e.preventDefault())
    listen('wheel', e => {
      e.preventDefault()
      this.set({zoom: clampZoom(this.state.zoom * Math.exp(-Math.sign(e.deltaY) * 0.08))})
    }, {passive: false})
    const mine = o => o.del || o.on === on || Object.hasOwn(this.space.parts, o.id)
    store.addEventListener('change', ({detail}) => detail.items.some(mine) && this.#refresh(), {signal: this.off.signal})
    this.setTool(this.flat ? 'select' : 'cut')
    this.#refresh()
  }

  destroy() {
    this.off.abort()
    this.resizer.disconnect()
    cancelAnimationFrame(this.#frame)
    this.root.replaceChildren()
  }

  get items() {
    return this.store.all().filter(o => o.t === 'geo' && o.on === this.on)
  }

  get state() {
    return Object.assign({}, ...Object.entries(this.space.parts).map(([id, [, start]]) => this.store.get(id) ?? start), {items: this.items})
  }

  #part(id, patch) {
    const [t, start] = this.space.parts[id]
    const next = {...start, ...this.store.get(id), id, t}
    for (const key of Object.keys(start)) if (Object.hasOwn(patch, key)) next[key] = patch[key]
    return next
  }

  /** Вид: поворот, масштаб, прозрачность. Отменять их незачем. */
  set(patch) {
    for (const [id, [, start]] of Object.entries(this.space.parts)) {
      if (Object.keys(patch).some(key => Object.hasOwn(start, key))) this.store.put(this.#part(id, patch))
    }
  }

  /** Другая фигура или другое число сторон: рёбра новые, старые построения к ним не подходят. */
  #shape(patch, fresh, key) {
    if (fresh) this.#forgetPicks()
    this.history.commit([this.#part(this.on, patch)], fresh ? this.items.map(o => o.id) : [], key)
    this.#sync()
  }

  /** Уроки, начатые до построений: три точки сечения хранились в самой фигуре. */
  adopt() {
    const old = this.store.get('solid')
    if (this.flat || !old?.pts.length) return
    const ids = old.pts.map((_, i) => `old-pt-${i}`)
    this.store.put({...old, pts: [], cut: false}, ...old.pts.map((q, i) => ({id: ids[i], t: 'geo', on: 'solid', k: 'pt', q, n: 'KLM'[i], z: i + 1})),
      ...(ids.length === 3 ? [{id: 'old-cut', t: 'geo', on: 'solid', k: 'cut', p: ids, h: 0, cut: 0, z: 4}] : []))
  }

  // ---------- Панель ----------

  #slider(title, min, max, step, onInput) {
    const range = el('input', {type: 'range', min, max, step, ariaLabel: title})
    const value = el('output')
    range.oninput = () => onInput(Number(range.value))
    range.onchange = () => this.history.seal()
    return {range, value, row: el('label', {className: 'knob'}, el('span', {textContent: title}), range, value)}
  }

  #check(title, onChange) {
    const input = el('input', {type: 'checkbox'})
    input.onchange = () => onChange(input.checked)
    return {input, row: el('label', {className: 'check'}, input, title)}
  }

  #tools() {
    const bar = el('div', {className: 'tools', role: 'toolbar', ariaLabel: 'Построения'})
    this.buttons = {}
    for (const [name, [key, title, icon]] of Object.entries(TOOLS)) {
      const text = name === 'cut' && this.flat ? 'Секущая' : title
      const button = el('button', {title: `${text} (${key})`, ariaLabel: text, innerHTML: svg(icon), onclick: () => this.setTool(name)})
      button.dataset.tool = name
      this.buttons[name] = button
      bar.append(button)
      if (name === 'cut' || name === 'line') bar.append(el('hr'))
    }
    const button = (title, icon, onclick, className) => el('button', {title, ariaLabel: title.replace(/ \(.*/, ''), innerHTML: svg(icon), onclick, className})
    this.undoButton = button('Отменить (Ctrl+Z)', '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>', () => this.undo(), 'undo')
    this.redoButton = button('Вернуть (Ctrl+Shift+Z)', '<path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h3"/>', () => this.redo(), 'redo')
    bar.append(el('hr'), this.undoButton, this.redoButton,
      button('Горячие клавиши (?)', '<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.1"/>', () => this.help(), 'help'))
    return bar
  }

  #panel() {
    const {figures, see, axis} = this.space
    const id = name => (this.flat ? `flat-${name}` : name)
    this.kinds = Object.entries(figures).map(([type, {name}]) => {
      const canvas = el('canvas', {width: 96, height: 96})
      const button = el('button', {title: name, ariaLabel: name}, canvas)
      button.dataset.figure = type
      button.onclick = () => type !== this.state.type && this.#shape({type, params: defaults(type), pts: [], cut: false}, true)
      const ctx = canvas.getContext('2d')
      const {list} = drawSolid({...this.start, type, params: defaults(type), faces: this.flat ? 0.7 : 0.5, axis: false, items: []})
      paintSolid(ctx, list.filter(o => o.k !== 't').map(o => (o.dash ? {...o, a: 0.45} : o)), 48, 48, 27, 1)
      return button
    })
    this.title = el('h2')
    this.params = el('div', {className: 'knobs'})
    this.see = Object.fromEntries(Object.entries(see).map(([key, title]) => [key, this.#slider(title, 0, 1, 0.05, v => this.set({[key]: Math.round(v * 100) / 100}))]))
    for (const [key, s] of Object.entries(this.see)) s.range.id = id(`see-${key}`)
    this.edges = this.#check(this.flat ? 'Только линии' : 'Только рёбра', on => this.set({faces: on ? 0 : this.start.faces}))
    this.axis = this.#check(axis, axis => this.set({axis}))
    this.built = el('ul', {className: 'built', id: id('built')})
    this.wipe = el('button', {className: 'plain', textContent: 'Стереть всё', id: id('wipe'), onclick: () => {
      this.#forgetPicks()
      this.history.commit([], this.items.map(o => o.id))
      this.#sync()
    }})
    const copy = el('button', {className: 'primary', textContent: 'Перенести на доску', id: id('to-board'), onclick: () => this.#copy()})
    return el('div', {className: 'solid-panel'},
      el('div', {className: 'kinds'}, ...this.kinds),
      this.title, this.params,
      this.builtHead = el('div', {className: 'head'}, el('h3', {textContent: 'Построения'}), this.wipe), this.built,
      el('details', {className: 'see', open: true}, el('summary', {textContent: 'Вид'}),
        el('div', {className: 'knobs'}, ...Object.values(this.see).map(s => s.row)), this.edges.row, this.axis.row),
      copy)
  }

  #refresh() {
    const {state} = this
    this.scene = sceneOf(state)
    const {scene} = this
    if (this.#sel && !this.#exists(this.#sel)) this.#sel = null
    this.#picked = this.#picked.filter(({ref}) => scene.pts.has(ref))
    for (const button of this.kinds) button.ariaPressed = String(button.dataset.figure === state.type)
    if (this.shown !== state.type) {
      this.shown = state.type
      this.title.textContent = this.space.figures[state.type].name
      this.knobs = Object.entries(paramsOf(state.type)).filter(([, [title]]) => title).map(([key, [title, min, max, step]]) => {
        const knob = this.#slider(title, min, max, step, v => this.#shape({params: {...defaults(state.type), ...this.state.params, [key]: v}}, key === 'n', `param-${key}`))
        knob.range.dataset.param = key
        return {key, ...knob}
      })
      this.params.replaceChildren(...this.knobs.map(k => k.row))
    }
    const params = {...defaults(state.type), ...state.params}
    for (const {key, range, value} of this.knobs) {
      range.value = params[key]
      value.textContent = String(Math.round(params[key] * 100) / 100).replace('.', ',') + (key === 'w' ? '°' : '')
    }
    for (const [key, {range, value}] of Object.entries(this.see)) {
      range.value = state[key]
      value.textContent = `${Math.round(state[key] * 100)}%`
    }
    this.edges.input.checked = state.faces === 0
    this.axis.input.checked = state.axis
    this.axis.row.hidden = !scene.mesh.center
    this.wipe.hidden = this.builtHead.hidden = !state.items.length
    this.#list()
    this.#sync()
    this.redraw()
  }

  // Строки остаются на месте, пока точку тянут: меняется только текст.
  #list() {
    const old = new Map([...this.built.children].map(row => [row.dataset.id, row]))
    // Сначала построенное, потом точки, на которых оно стоит.
    const order = [...this.scene.items.filter(o => o.k !== 'pt'), ...this.scene.items.filter(o => o.k === 'pt')]
    this.rows = order.map(o => {
      const row = old.get(o.id) ?? this.#row(o)
      row.text.textContent = textOf(this.scene, o)
      row.classList.toggle('lost', !(this.scene.pts.has(o.id) || this.scene.lines.has(o.id) || this.scene.cuts.some(c => c.id === o.id)))
      row.classList.toggle('chosen', this.#sel === o.id)
      if (row.scissors) row.scissors.ariaPressed = String(Boolean(o.cut))
      return row
    })
    if (this.rows.some((row, i) => this.built.children[i] !== row) || this.rows.length !== this.built.children.length) this.built.replaceChildren(...this.rows)
  }

  #row(o) {
    const row = el('li')
    row.dataset.id = o.id
    row.dataset.kind = o.k
    row.text = el('span', {className: 'text'})
    const main = el('button', {className: 'main', onclick: () => this.#choose(this.#sel === o.id ? null : o.id)}, row.text)
    row.onpointerenter = () => { this.#lit = o.id; this.redraw() }
    row.onpointerleave = () => { this.#lit = null; this.redraw() }
    row.append(main)
    if (o.k === 'cut') {
      row.style.setProperty('--hue', HUES[o.h][1])
      row.info = el('small', {className: 'info'})
      main.append(row.info)
      const title = this.flat ? 'Убрать часть: одну, другую, вернуть' : 'Убрать отрезанную часть: ближнюю, дальнюю, вернуть'
      row.scissors = el('button', {className: 'scissors', title, ariaLabel: title, onclick: () => this.#cutOff(o.id),
        innerHTML: svg('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8 20 18M8.5 16 20 6"/>')})
      row.append(row.scissors)
    }
    row.append(el('button', {className: 'drop', textContent: '×', title: 'Убрать (Delete)', ariaLabel: 'Убрать', onclick: () => this.remove(o.id)}))
    return row
  }

  #cutOff(id) {
    const cut = this.scene.cuts.find(c => c.id === id)
    if (!cut) return
    const {toward} = cameraOf(this.scene.mesh, this.state)
    const near = this.flat || dot(cut.plane.n, toward) >= 0 ? 1 : -1
    // Первый раз уходит та часть, что закрывает сечение, второй раз — другая, третий возвращает всё.
    const was = cut.item.cut
    const next = !was ? near : this.cutFirst === `${id}${was}` ? -was : 0
    if (!was) this.cutFirst = `${id}${near}`
    this.history.commit([{...cut.item, cut: next}])
    this.#sync()
  }

  #sync() {
    for (const [name, button] of Object.entries(this.buttons)) button.ariaPressed = String(name === this.tool)
    this.undoButton.disabled = !this.history.canUndo && !this.#picked.length
    this.redoButton.disabled = !this.history.canRedo
  }

  #copy() {
    const {list} = drawSolid(this.state)
    const short = v => Math.round(v * 1000) / 1000
    const w = 520 * Math.min(1.5, Math.max(0.6, this.state.zoom))
    this.toBoard({
      t: 'pic', w, h: w * (this.flat ? 0.95 : 0.9),
      d: list.map(o => (o.d ? {...o, d: o.d.map(p => p.map(short))} : {...o, x: short(o.x), y: short(o.y)}))
    })
  }

  // ---------- Построения ----------

  setTool(name) {
    this.#forgetPicks()
    this.tool = name
    this.#hover = null
    if (name !== 'select') this.#sel = null
    this.#sync()
    if (this.scene) this.#list()
    this.redraw()
  }

  undo() {
    this.#note = ''
    // Начатое построение сначала отпускает последнюю точку.
    const last = this.#picked.pop()
    if (!last || last.made) this.history.undo()
    this.#sync()
    this.redraw()
  }

  redo() {
    this.#forgetPicks()
    this.history.redo()
    this.#sync()
  }

  remove(id) {
    if (!this.items.some(o => o.id === id)) return
    this.#lit = null
    this.history.commit([], withHeirs(this.items, id))
    this.#sync()
  }

  #exists(id) {
    return this.scene.items.some(o => o.id === id)
  }

  #choose(id) {
    this.setTool('select')
    this.#sel = id
    this.#list()
    this.redraw()
  }

  #forgetPicks() {
    this.#picked = []
    this.#note = ''
  }

  #geo(fields) {
    // Порядок построения важен: сечение обязано стоять после своих точек, даже если всё сделано за одну миллисекунду.
    const z = Math.max(Date.now(), ...this.items.map(o => o.z + 1))
    return {id: newId(), t: 'geo', on: this.on, z, ...fields}
  }

  #name(kind) {
    return freeName(kind, usedNames(this.scene.mesh, this.scene.items))
  }

  #tell(text) {
    this.#note = text
    this.redraw()
  }

  /** Готовая точка под мышкой или новая. Возвращает {ref, made} */
  #take(spot) {
    if (spot.ref) return {ref: spot.ref, made: false}
    const o = this.#geo({k: 'pt', q: spot.q, n: this.#name('pt')})
    this.history.commit([o])
    return {ref: o.id, made: true}
  }

  #click(x, y) {
    const {state, scene, scale, tool} = this
    this.#note = ''
    if (tool === 'select') {
      const reach = this.#touch ? 24 : 15
      const point = pointNear(state, scene, x, y, scale, reach, ref => !scene.pts.get(ref).item)
      this.#sel = point ?? lineNear(state, scene, x, y, scale, {reach})?.ref ?? this.#cutNear(x, y) ?? null
      this.#list()
      return this.redraw()
    }
    if (this.items.length > 150) return this.toast('Построений уже очень много. Убери лишние.')
    if (DROPS.includes(tool) && this.#picked.length) return this.#drop(x, y)
    const spot = spotAt(state, scene, x, y, scale, this.#touch ? 22 : 15)
    if (!spot) return this.#tell('Мимо фигуры. Щёлкни по вершине, ребру или грани.')
    if (tool === 'pt') {
      if (spot.ref) this.#tell('Здесь уже есть точка.')
      else this.#take(spot)
      return this.#sync()
    }
    if (tool === 'cut' && scene.items.filter(o => o.k === 'cut').length >= MAX_CUTS) return this.#tell(`Больше ${MAX_CUTS} сечений сразу не разобрать. Убери лишнее.`)
    if (this.#picked.some(({ref}) => ref === spot.ref)) return
    const need = tool === 'cut' ? this.space.need : DROPS.includes(tool) ? 1 : 2
    if (tool === 'cut' && need === 3 && this.#picked.length === 2) {
      const [a, b] = this.#picked.map(({ref}) => scene.pts.get(ref).p)
      const c = this.#place(spot)
      if (len(cross(sub(b, a), sub(c, a))) < 1e-4) return this.#tell('Три точки на одной прямой плоскость не задают. Выбери третью в стороне.')
    }
    this.#picked = [...this.#picked, this.#take(spot)]
    if (this.#picked.length < need || DROPS.includes(tool)) { this.#sync(); return this.redraw() }
    const refs = this.#picked.map(({ref}) => ref)
    this.#picked = []
    const hues = new Set(this.items.filter(o => o.k === 'cut').map(o => o.h))
    this.history.commit([this.#geo(tool === 'cut'
      ? {k: 'cut', p: refs, h: HUES.findIndex((_, i) => !hues.has(i)), cut: 0}
      : {k: tool, a: refs[0], b: refs[1]})])
    this.#sync()
  }

  #drop(x, y) {
    const {state, scene, scale, tool} = this
    const from = this.#picked[0].ref
    const to = targetAt(state, scene, x, y, scale, from, tool, this.drawn?.cuts)
    if (!to) return this.#tell(tool === 'bis' ? 'Щёлкни по стороне или отрезку, до которого вести биссектрису.' : 'Сюда не провести. Щёлкни по стороне, отрезку или грани, где этой точки нет.')
    const o = this.#geo({k: tool, a: from, to, n: this.#name(tool)})
    if (!sceneOf({...state, items: [...state.items, o]}).drops.has(o.id)) {
      return this.#tell(tool === 'bis' ? 'Биссектриса до этой стороны не доходит. Выбери другую.' : 'Точка уже лежит здесь.')
    }
    this.#picked = []
    this.history.commit([o])
    this.#sync()
  }

  #place(spot) {
    if (spot.p) return spot.p
    return sceneOf({...this.state, items: [{id: 'new', k: 'pt', q: spot.q, n: 'X'}]}).pts.get('new').p
  }

  #cutNear(x, y) {
    const {xy} = cameraOf(this.scene.mesh, this.state)
    const near = ([ax, ay], [bx, by]) => {
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2
      const t = l2 && Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2))
      return Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) * this.scale < 12
    }
    return this.drawn?.cuts.find(c => {
      const line = this.flat ? c.p : c.poly
      return line.some((p, i) => (this.flat ? i : true) && near(xy(p), xy(line[(i + 1) % line.length])))
    })?.id
  }

  // ---------- Рисование ----------

  #resize() {
    const {clientWidth: w, clientHeight: h} = this.view
    if (!w || !h) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    Object.assign(this, {w, h, dpr})
    this.canvas.width = w * dpr
    this.canvas.height = h * dpr
    this.#draw()
  }

  get scale() {
    return Math.min(this.w, this.h) / 3.7 * this.state.zoom
  }

  // Середина рисунка на холсте. Плоскую фигуру можно сдвинуть, объёмная крутится на месте.
  get middle() {
    const {x = 0, y = 0} = this.flat ? this.state : {}
    return [this.w / 2 + x * this.scale, this.h / 2 + y * this.scale]
  }

  redraw() {
    this.#frame ||= requestAnimationFrame(() => this.#draw())
  }

  /** Что получится, если щёлкнуть сейчас: точка, подсветка цели и бледное построение. */
  #preview() {
    const h = this.#hover
    const {tool, scene, state} = this
    if (!h || tool === 'select') return {}
    if (DROPS.includes(tool) && this.#picked.length) {
      const from = this.#picked[0].ref
      const to = targetAt(state, scene, h.x, h.y, this.scale, from, tool, this.drawn?.cuts)
      return to ? {glow: [to], ghosts: [this.#geo({id: 'ghost', k: tool, a: from, to, n: this.#name(tool)})]} : {}
    }
    const spot = spotAt(state, scene, h.x, h.y, this.scale)
    if (!spot) return {}
    const point = spot.ref ? null : {id: 'ghost-pt', t: 'geo', k: 'pt', q: spot.q, n: this.#name('pt')}
    const ref = spot.ref ?? 'ghost-pt'
    const ghosts = point ? [point] : []
    if (['seg', 'line'].includes(tool) && this.#picked.length && this.#picked[0].ref !== ref) ghosts.push({id: 'ghost', t: 'geo', k: tool, a: this.#picked[0].ref, b: ref})
    return {glow: spot.ref ? [spot.ref] : [], ghosts}
  }

  #draw() {
    this.#frame = 0
    if (!this.w || this.root.hidden) return
    const {ctx, w, h, dpr, state, scale} = this
    const [mx, my] = this.middle
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const {glow = [], ghosts = []} = this.#preview()
    const drawn = this.drawn = drawSolid(state, {ghosts, glow: [...glow, ...this.#picked.map(({ref}) => ref), this.#sel, this.#lit].filter(Boolean)})
    paintSolid(ctx, drawn.list, mx, my, scale)
    for (const {x, y, color, at} of this.#pointers.values()) {
      if (performance.now() - at < 6000) paintSolid(ctx, [{k: 'o', x, y, r: 9, c: color}], mx, my, scale)
    }
    for (const row of this.rows) if (row.info) row.info.textContent = drawn.cuts.find(c => c.id === row.dataset.id)?.info?.[this.flat ? 'name' : 'text'] ?? ''
    this.hint.textContent = this.#note || (drawn.flat.length ? 'Три точки сечения на одной прямой: через них проходит много плоскостей. Сдвинь одну.' : this.#advice())
  }

  #advice() {
    const {tool, flat} = this
    const n = this.#picked.length
    const empty = !this.scene.items.length
    if (tool === 'select') {
      if (this.#sel) return this.#touch ? '' : 'Delete убирает выбранное.'
      return empty && flat && /tri|quad/.test(this.state.type) ? 'Потяни вершину, чтобы изменить фигуру.' : ''
    }
    if (tool === 'pt') return 'Щёлкни, где поставить точку.'
    if (tool === 'cut') {
      if (flat) return n ? 'Секущая: ещё 1 точка.' : 'Секущая: щёлкни 2 точки.'
      // Подсказка про поворот нужна только новичку, пока на фигуре пусто.
      return n ? `Сечение: ещё ${n === 1 ? '2 точки' : '1 точка'}.` : `${this.scene.cuts.length ? 'Ещё одно сечение' : 'Сечение'}: щёлкни 3 точки на рёбрах или гранях.${empty ? ' Потяни фон, чтобы повернуть.' : ''}`
    }
    if (DROPS.includes(tool)) {
      if (!n) return `Откуда провести ${WHOSE[tool]}? Выбери точку.`
      return tool === 'bis' ? 'Теперь сторона, до которой её вести.' : flat ? 'Теперь сторона или отрезок.' : 'Теперь ребро, отрезок или грань.'
    }
    return `${tool === 'seg' ? 'Отрезок' : 'Прямая'}: ${n ? 'ещё 1 точка' : 'выбери 2 точки'}.`
  }

  /** Место на экране для точки ребра, например spot('AB', 0.5), или для точки по имени: нужно тестам */
  spot(name, t) {
    const {state, scene: {mesh, pts}} = this
    let p = [...pts.values()].find(q => q.name === name)?.p
    if (t !== undefined) {
      const {a, b} = mesh.edges.find(({a, b}) => mesh.names[a] + mesh.names[b] === name)
      p = mesh.v[a].map((v, i) => v + (mesh.v[b][i] - v) * t)
    }
    const [x, y] = cameraOf(mesh, state).xy(p)
    const r = this.canvas.getBoundingClientRect()
    const [mx, my] = this.middle
    return [r.left + mx + x * this.scale, r.top + my + y * this.scale]
  }

  // ---------- Мышь и пальцы ----------

  #at(e) {
    const r = this.canvas.getBoundingClientRect()
    const [mx, my] = this.middle
    return [(e.clientX - r.left - mx) / this.scale, (e.clientY - r.top - my) / this.scale]
  }

  /** За что можно ухватиться: своя точка или вершина плоской фигуры */
  #grip(x, y, reach) {
    const {state, scene} = this
    const loose = ref => {
      const item = scene.pts.get(ref).item
      return item ? item.k === 'pt' && !item.q.i : this.flat && ref !== 'c' && state.type !== 'reg'
    }
    return pointNear(state, scene, x, y, this.scale, reach, ref => !loose(ref))
  }

  #down(e) {
    this.canvas.focus({preventScroll: true})
    this.canvas.setPointerCapture(e.pointerId)
    this.#touch = e.pointerType === 'touch'
    this.#touches.set(e.pointerId, e)
    if (this.#touches.size > 1) {
      this.#action = {type: 'pinch', d: this.#spread(), zoom: this.state.zoom}
      return
    }
    const [x, y] = this.#at(e)
    const ref = e.button === 0 && this.#grip(x, y, this.#touch ? 24 : 15)
    const {yaw, pitch, x: px, y: py} = this.state
    this.#action = {type: ref ? 'point' : 'turn', ref, sx: e.clientX, sy: e.clientY, yaw, pitch, px, py, far: false}
  }

  #spread() {
    const [p, q] = [...this.#touches.values()]
    return Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY) || 1
  }

  #move(e) {
    const [x, y] = this.#at(e)
    const now = performance.now()
    if (now - this.#lastCursor > 40) {
      this.#lastCursor = now
      this.send({c: [x, y].map(v => Math.round(v * 1000) / 1000), on: this.on})
    }
    if (this.#touches.has(e.pointerId)) this.#touches.set(e.pointerId, e)
    const a = this.#action
    if (!a) {
      this.canvas.style.cursor = this.#grip(x, y, 15) ? 'grab' : this.tool === 'select' ? 'default' : ''
      this.#hover = e.pointerType === 'mouse' ? {x, y} : null
      this.redraw()
      return
    }
    this.#hover = null
    if (a.type === 'pinch') return this.set({zoom: clampZoom(a.zoom * this.#spread() / a.d)})
    const [dx, dy] = [e.clientX - a.sx, e.clientY - a.sy]
    a.far ||= Math.hypot(dx, dy) > (this.#touch ? 9 : 4)
    if (!a.far) return
    if (a.type === 'point') return this.#pull(a.ref, x, y)
    if (this.flat) this.set({x: a.px + dx / this.scale, y: a.py + dy / this.scale})
    else this.set({yaw: a.yaw - dx * 0.008, pitch: Math.max(-1.5708, Math.min(1.5708, a.pitch + dy * 0.008))})
  }

  #pull(ref, x, y) {
    const {state, scene} = this
    const item = scene.pts.get(ref)?.item
    if (!item) {
      const params = this.flat && pullVertex(state.type, state.params, Number(ref.slice(1)), x, -y)
      if (params) this.#shape({params}, false, `pull-${ref}`)
      return
    }
    let q
    if (item.q.s) {
      // Точка на отрезке ездит только по нему.
      const line = scene.lines.get(item.q.s)
      const {xy} = cameraOf(scene.mesh, state)
      const [[ax, ay], [bx, by]] = [xy(line.a), xy(line.b)]
      const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
      q = {s: item.q.s, t: line.inf ? Math.min(9, Math.max(-9, t)) : Math.min(1, Math.max(0, t))}
    } else q = pick(state, x, y, this.scale)
    if (q) this.history.commit([{...item, q}], [], `pull-${ref}`)
    this.#sync()
  }

  #up(e, cancelled) {
    this.#touches.delete(e.pointerId)
    const a = this.#action
    if (a?.type === 'pinch' && this.#touches.size) return
    this.#action = null
    this.history.seal()
    if (cancelled || !a || a.type === 'pinch' || a.far || e.button !== 0) return
    this.#click(...this.#at(e))
  }

  cursor(peer, x, y) {
    this.#pointers.set(peer.id, {x, y, ...peer, at: performance.now()})
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.redraw(), 6100)
    this.redraw()
  }

  forget(peerId) {
    this.#pointers.delete(peerId)
    this.redraw()
  }

  // ---------- Клавиши ----------

  /** true, если клавиша обработана */
  key(e) {
    if (e.type !== 'keydown') return false
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ') { e.shiftKey ? this.redo() : this.undo(); return true }
      if (e.code === 'KeyY') { this.redo(); return true }
      return false
    }
    if (e.altKey) return false
    if (e.code === 'Delete' || e.code === 'Backspace') { if (this.#sel) this.remove(this.#sel); return true }
    if (e.code === 'Escape') {
      // Первый Esc бросает начатое, второй возвращает к выбору.
      if (this.#picked.length || this.#note) { this.#forgetPicks(); this.#sync(); this.redraw() } else this.#choose(null)
      return true
    }
    const tool = Object.entries(TOOLS).find(([, [key]]) => e.code === `Key${key}`)?.[0]
    if (tool) this.setTool(tool)
    return Boolean(tool)
  }
}
