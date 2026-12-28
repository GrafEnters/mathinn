import {DROPS, MAX_CUTS, angleOn, freeName, isAngle, nameFrom, sceneOf, textOf, touchOf, within, usedNames, withHeirs} from './build.js'
import {History} from './history.js'
import {paint, paintSolid, readPicture, whenPictureLoads} from './paint.js'
import {FIGURES, FLAT, defaults, paramsOf, pullVertex} from './shapes.js'
import {HUES, cameraOf, circleNear, copyAt, drawSolid, inPoly, lineNear, pick, pointNear, spotAt, targetAt} from './solid.js'
import {add, along, cross, dot, far, len, lerp, sub} from './vec.js'

// Независимые части: пока один строит, другой крутит фигуру или меняет прозрачность, и правки не спорят.
const SPACES = {
  solid: {
    title: 'Стереометрия', figures: FIGURES, need: 3,
    parts: {
      solid: ['solid', {type: 'cube', params: {}, names: {}, cut: false, pts: []}],
      turn: ['turn', {yaw: -1.25, pitch: 0.36, zoom: 1}],
      look: ['look', {faces: 0.35, plane: 0.35, section: 0.6, axis: false}]
    },
    see: {faces: 'Стенки', plane: 'Плоскость', section: 'Сечение внутри'},
    axis: 'Показать высоту'
  },
  flat: {
    title: 'Планиметрия', figures: FLAT, need: 2,
    parts: {
      flat: ['flat', {type: 'tri', params: {}, names: {}}],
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
  circ: ['O', 'Окружность', '<circle cx="12" cy="12" r="9"/><path d="m12 12 6.4-6.4"/><circle cx="12" cy="12" r="2" fill="currentColor"/>'],
  alt: ['H', 'Высота', DROP_ICON.alt],
  bis: ['B', 'Биссектриса', DROP_ICON.bis],
  med: ['N', 'Медиана', DROP_ICON.med],
  tan: ['T', 'Касательная', '<circle cx="10" cy="15" r="6.5"/><path d="M2 8.5h20"/><circle cx="10" cy="8.5" r="2.2" fill="currentColor"/>'],
  copy: ['C', 'Копия фигуры', '<path d="M3 15 8 4l6 11z"/><path d="m10 20 5-11 6 11z" fill="currentColor"/>']
}
const FLAT_ONLY = ['circ', 'tan', 'copy']
const MAX_CORNERS = 24
const WHOSE = {alt: 'высоту', med: 'медиану'}

const newId = () => crypto.randomUUID().slice(0, 13)
const svg = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
const PICTURE = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 5"/>'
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
  #items = null
  #shots = null
  #naming = null // поле, в котором меняют название точки
  #state = null
  #scene = null
  #stale = true // список и ползунки отстали от данных, обновятся вместе с кадром
  #listed = 0
  #later = null
  #layer = {canvas: document.createElement('canvas')}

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
    listen('dragover', e => e.preventDefault())
    listen('drop', e => { e.preventDefault(); this.addImages(e.dataTransfer.files, this.#at(e)) })
    this.offPictures = whenPictureLoads(() => { this.#layer.shots = null; this.redraw() })
    const mine = o => o.del || o.on === on || Object.hasOwn(this.space.parts, o.id)
    store.addEventListener('change', ({detail}) => {
      if (!detail.items.some(mine)) return
      this.#shots = null
      // Картинку двигают, а построения те же: пересчитывать их незачем.
      if (detail.items.some(o => o.t !== 'shot')) this.#items = this.#state = this.#scene = null
      this.#stale = true
      this.redraw()
    }, {signal: this.off.signal})
    this.setTool(this.flat ? 'select' : 'cut')
    this.#refresh()
    this.redraw()
  }

  destroy() {
    this.off.abort()
    this.offPictures()
    this.resizer.disconnect()
    clearTimeout(this.#later)
    cancelAnimationFrame(this.#frame)
    this.root.replaceChildren()
  }

  get items() {
    return this.#items ??= this.store.all().filter(o => o.t === 'geo' && o.on === this.on)
  }

  /** Картинки под чертежом */
  get shots() {
    return this.#shots ??= this.store.all().filter(o => o.t === 'shot' && o.on === this.on)
  }

  get state() {
    return this.#state ??= Object.assign({}, ...Object.entries(this.space.parts).map(([id, [, start]]) => this.store.get(id) ?? start), {items: this.items})
  }

  get scene() {
    if (!this.#scene) {
      this.#scene = sceneOf(this.state)
      this.#picked = this.#picked.filter(({ref}) => this.#scene.pts.has(ref))
    }
    return this.#scene
  }

  /** Биссектриса: угол задают три точки, вершина вторая */
  get #byAngle() {
    return this.tool === 'bis'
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
    // Новую фигуру видно целиком, даже если прошлый чертёж отдаляли и сдвигали.
    if (fresh && this.flat) this.set({x: 0, y: 0, zoom: 1})
    this.history.commit([this.#part(this.on, fresh ? {...patch, names: {}} : patch)], fresh ? this.items.map(o => o.id) : [], key)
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
      if (FLAT_ONLY.includes(name) && !this.flat) continue
      const text = name === 'cut' && this.flat ? 'Секущая' : title
      const button = el('button', {title: `${text} (${key})`, ariaLabel: text, innerHTML: svg(icon), onclick: () => this.setTool(name)})
      button.dataset.tool = name
      this.buttons[name] = button
      bar.append(button)
      if (name === 'cut' || name === (this.flat ? 'circ' : 'line')) bar.append(el('hr'))
    }
    this.file = el('input', {type: 'file', accept: 'image/*', multiple: true, hidden: true, className: 'shot-file'})
    this.file.onchange = () => { const files = [...this.file.files]; this.file.value = ''; this.addImages(files) }
    const button = (title, icon, onclick, className) => el('button', {title, ariaLabel: title.replace(/ \(.*/, ''), innerHTML: svg(icon), onclick, className})
    this.undoButton = button('Отменить (Ctrl+Z)', '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>', () => this.undo(), 'undo')
    this.redoButton = button('Вернуть (Ctrl+Shift+Z)', '<path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h3"/>', () => this.redo(), 'redo')
    bar.append(el('hr'), button('Вставить картинку (Ctrl+V)', PICTURE, () => this.file.click(), 'shot'), this.file, this.undoButton, this.redoButton,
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
      this.history.commit([], [...this.items, ...this.shots].map(o => o.id))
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
    this.#stale = false
    this.#listed = performance.now()
    const {state, scene} = this
    if (this.#sel && !this.#exists(this.#sel) && !scene.pts.has(this.#sel)) this.#sel = null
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
    this.axis.row.hidden = !scene.mesh.center || Boolean(scene.mesh.r)
    this.wipe.hidden = this.builtHead.hidden = !state.items.length && !this.shots.length
    this.#list()
    this.#sync()
  }

  // Строки остаются на месте, пока точку тянут: меняется только текст.
  #list() {
    const old = new Map([...this.built.children].map(row => [row.dataset.id, row]))
    // Сначала построенное, потом точки, на которых оно стоит.
    const order = [...this.scene.items.filter(o => o.k !== 'pt'), ...this.scene.items.filter(o => o.k === 'pt'), ...this.shots]
    this.rows = order.map(o => {
      const row = old.get(o.id) ?? this.#row(o)
      const text = o.t === 'shot' ? 'Картинка' : textOf(this.scene, o)
      if (row.shown !== text) row.text.textContent = row.shown = text
      row.classList.toggle('lost', o.t !== 'shot' && !(this.scene.pts.has(o.id) || this.scene.lines.has(o.id) || this.scene.circles.has(o.id) || [...this.scene.cuts, ...this.scene.copies].some(c => c.id === o.id)))
      row.classList.toggle('chosen', this.#sel === o.id)
      if (row.scissors) row.scissors.ariaPressed = String(Boolean(o.cut))
      return row
    })
    if (this.rows.some((row, i) => this.built.children[i] !== row) || this.rows.length !== this.built.children.length) this.built.replaceChildren(...this.rows)
  }

  #row(o) {
    const row = el('li')
    row.dataset.id = o.id
    row.dataset.kind = o.k ?? o.t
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
    let {list} = drawSolid(this.state)
    const short = v => Math.round(v * 1000) / 1000
    let w = 520 * Math.min(1.5, Math.max(0.6, this.state.zoom))
    let h = w * (this.flat ? 0.95 : 0.9)
    let wide = {}
    const all = list.flatMap(o => o.d?.flat() ?? [o.x, o.y])
    if (all.some((v, i) => Math.abs(v) > (i % 2 ? 1.75 : 1.9))) {
      // С прямыми, копиями и окружностями чертёж шире обычного: рамка растёт, а толщина линий и подписи остаются.
      const [x1, x2, y1, y2] = [0, 1].flatMap(i => { const v = all.filter((_, j) => j % 2 === i); return [v.reduce((a, b) => Math.min(a, b)) - 0.3, v.reduce((a, b) => Math.max(a, b)) + 0.3] })
      const [cx, cy, u] = [(x1 + x2) / 2, (y1 + y2) / 2, Math.max(4, x2 - x1)]
      list = list.map(o => (o.d ? {...o, d: o.d.map(p => p.map((v, i) => v - (i % 2 ? cy : cx)))} : {...o, x: o.x - cx, y: o.y - cy}))
      h = w / 4 * (y2 - y1)
      w *= u / 4
      wide = {u}
    }
    this.toBoard({
      t: 'pic', w, h, ...wide,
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
    if (!this.#exists(id)) return
    this.#lit = null
    this.history.commit([], withHeirs(this.items, id))
    this.#sync()
  }

  #exists(id) {
    return this.scene.items.some(o => o.id === id) || this.shots.some(o => o.id === id)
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
      const point = pointNear(state, scene, x, y, scale, reach)
      const again = point && point === this.#sel
      this.#sel = point ?? lineNear(state, scene, x, y, scale, {reach})?.ref ?? this.#cutNear(x, y) ?? circleNear(scene, x, y, scale, reach) ?? copyAt(scene, x, y) ?? this.#shotAt(x, y)?.id ?? null
      if (again) this.#rename(point)
      this.#list()
      return this.redraw()
    }
    if (this.#full()) return
    if (tool === 'circ') return this.#tell('Нажми на центр и, не отпуская, тяни в сторону.')
    if (tool === 'tan') return this.#tangent(x, y)
    if (DROPS.includes(tool) && !this.#byAngle && this.#picked.length) return this.#drop(x, y)
    const spot = spotAt(state, scene, x, y, scale, this.#touch ? 22 : 15)
    if (!spot) return this.#tell('Мимо фигуры. Щёлкни по вершине, ребру или грани.')
    if (tool === 'pt') {
      if (spot.ref) this.#tell('Здесь уже есть точка.')
      else this.#take(spot)
      return this.#sync()
    }
    if (tool === 'cut' && scene.items.filter(o => o.k === 'cut').length >= MAX_CUTS) return this.#tell(`Больше ${MAX_CUTS} сечений сразу не разобрать. Убери лишнее.`)
    if (tool === 'copy') return this.#corner(spot)
    if (this.#picked.some(({ref}) => ref === spot.ref)) return
    if (this.#byAngle && this.#picked.length === 2) {
      const [a, p] = this.#picked.map(({ref}) => scene.pts.get(ref).p)
      if (!isAngle(a, p, this.#place(spot))) return this.#tell('Эти три точки на одной прямой, угла нет. Выбери третью в стороне.')
    }
    const need = tool === 'cut' ? this.space.need : this.#byAngle ? 3 : DROPS.includes(tool) ? 1 : 2
    if (tool === 'cut' && need === 3 && this.#picked.length === 2) {
      const [a, b] = this.#picked.map(({ref}) => scene.pts.get(ref).p)
      const c = this.#place(spot)
      if (len(cross(sub(b, a), sub(c, a))) < 1e-4) return this.#tell('Три точки на одной прямой плоскость не задают. Выбери третью в стороне.')
    }
    this.#picked = [...this.#picked, this.#take(spot)]
    if (this.#picked.length < need || (DROPS.includes(tool) && !this.#byAngle)) { this.#sync(); return this.redraw() }
    const refs = this.#picked.map(({ref}) => ref)
    this.#picked = []
    const hues = new Set(this.items.filter(o => o.k === 'cut').map(o => o.h))
    this.history.commit([this.#geo(tool === 'cut'
      ? {k: 'cut', p: refs, h: HUES.findIndex((_, i) => !hues.has(i)), cut: 0}
      : tool === 'bis' ? {k: 'bis', p: refs, n: this.#name('bis')}
      : {k: tool, a: refs[0], b: refs[1]})])
    this.#sync()
  }

  #full() {
    if (this.items.length < 300) return false
    this.toast('Построений уже очень много. Убери лишние.')
    return true
  }

  /** Радиус под мышкой: до готовой точки, до касания с линией или другой окружностью, иначе свободный. Годится построенное раньше. */
  #radius(circle, c, x, y) {
    const {scene, state, items} = this
    const place = items.findIndex(o => o.id === circle.id)
    const older = ref => {
      const i = items.findIndex(o => o.id === ref)
      return i < 0 || place < 0 || i < place
    }
    const b = pointNear(state, scene, x, y, this.scale, 13, ref => ref === circle.a || !older(ref) || far(scene.pts.get(ref).p, c) < 0.02)
    const {b: _, to: __, ...rest} = circle
    const r = Math.hypot(x - c[0], -y - c[1])
    if (b) return {...rest, r, b}
    const {mesh, lines, circles} = scene
    const touch = []
    const put = (size, ref) => size > 0.02 && Math.abs(size - r) * this.scale < 8 && touch.push({r: size, ...(ref ? {to: ref} : {})})
    for (const [ref, line] of [...(mesh.round ? [] : mesh.edges.map((e, i) => [`e${i}`, {a: mesh.v[e.a], b: mesh.v[e.b]}])), ...lines]) {
      const {a, b} = line
      const t = along(a, b, c)
      if (older(ref) && within(line, t)) put(far(c, lerp(a, b, t)), ref)
    }
    for (const [ref, other] of circles) if (ref !== circle.id) for (const size of [far(c, other.c) + other.r, Math.abs(far(c, other.c) - other.r)]) put(size)
    return {...rest, r, ...touch.sort((p, q) => Math.abs(p.r - r) - Math.abs(q.r - r))[0]}
  }

  #grow(a, x, y) {
    if (!a.circle) {
      const point = a.spot.ref ? null : this.#geo({k: 'pt', q: a.spot.q, n: this.#name('pt')})
      a.centre = this.#place(a.spot)
      a.circle = this.#geo({k: 'circ', a: point?.id ?? a.spot.ref})
      if (point) { a.circle.z = point.z + 1; a.extra = [point] }
    }
    a.circle = this.#radius(a.circle, a.centre, x, y)
    this.history.commit([...(a.extra ?? []), a.circle], [], `circ-${a.circle.id}`)
    a.extra = null
    this.#sync()
  }

  /** Касательные из точки p: по две на каждую окружность, снаружи которой она лежит */
  #tangentsFrom(p) {
    return [...this.scene.circles].flatMap(([to, circle]) => [0, 1].map(w => ({to, w, ...touchOf(circle, p, w)})).filter(t => t.touch))
  }

  /** Касательная, которую строит щелчок в (x, y): в точке окружности сразу, иначе вторым щелчком с нужной стороны. */
  #tangentAt(x, y) {
    const {scene, state, scale} = this
    const from = this.#picked[0]?.ref
    if (from) {
      const all = this.#tangentsFrom(scene.pts.get(from).p).map(t => ({...t, miss: Math.hypot(t.touch[0] - x, t.touch[1] + y)}))
      const best = all.sort((a, b) => a.miss - b.miss)[0]
      return best && {to: best.to, w: best.w, a: from, ...(best.on ? {} : {n: this.#name('mark')})}
    }
    const spot = spotAt(state, scene, x, y, scale, this.#touch ? 22 : 15)
    if (!spot) return null
    const on = this.#tangentsFrom(this.#place(spot)).find(t => t.on)
    return {spot, ...(on ? {to: on.to, w: 0} : {})}
  }

  #tangent(x, y) {
    const {scene} = this
    if (!scene.circles.size) return this.#tell('Касаться нечего: сначала нарисуй окружность (клавиша O).')
    const {spot, ...plan} = this.#tangentAt(x, y) ?? {}
    if (spot && !plan.to && !this.#tangentsFrom(this.#place(spot)).length) return this.#tell('Эта точка внутри окружности, касательную из неё не провести.')
    if (spot) {
      const taken = this.#take(spot)
      if (!plan.to) {
        this.#picked = [taken]
        this.#sync()
        return this.redraw()
      }
      plan.a = taken.ref
    }
    if (!plan.a) return this.#tell('Мимо. Щёлкни по окружности или по точке рядом с ней.')
    if (this.items.some(o => o.k === 'tan' && o.a === plan.a && o.to === plan.to && o.w === plan.w)) return this.#tell('Эта касательная уже проведена.')
    this.#picked = []
    this.history.commit([this.#geo({k: 'tan', ...plan})])
    this.#sync()
  }

  /** Очередной угол копии. Щелчок по первой точке замыкает фигуру. */
  #corner(spot) {
    const {pts} = this.scene
    const refs = this.#picked.map(({ref}) => ref)
    if (!refs.length || !refs.includes(spot.ref)) {
      if (refs.length === MAX_CORNERS) return this.#tell(`Хватит точек. Замкни фигуру: щёлкни ${pts.get(refs[0]).name}.`)
      this.#picked = [...this.#picked, this.#take(spot)]
      this.#sync()
      return this.redraw()
    }
    if (refs.length > 1 && spot.ref !== refs[0]) return this.#tell(`Эта точка уже взята. Чтобы замкнуть фигуру, щёлкни ${pts.get(refs[0]).name}.`)
    if (refs.length < 3) return this.#tell('Для фигуры нужны хотя бы три точки.')
    const from = refs.map(ref => pts.get(ref).p)
    if (!from.some((p, i) => i && from.some(q => len(cross(sub(p, from[0]), sub(q, from[0]))) > 1e-3))) return this.#tell('Все точки на одной прямой, фигуры не вышло. Добавь точку в стороне.')
    this.#picked = []
    this.history.commit([this.#geo({k: 'copy', p: refs, ...this.#beside(from)})])
    this.#sync()
  }

  /** Свободное место рядом с чертежом: справа или снизу, где всё останется крупнее. Не влезло — отдаляем. */
  #beside(poly) {
    const {scene, state, w, h} = this
    const boxOf = p => [0, 1].flatMap(i => [Math.min(...p.map(q => q[i])), Math.max(...p.map(q => q[i]))])
    const old = [...scene.mesh.v, ...[...scene.pts.values()].map(q => q.p), ...scene.copies.flatMap(c => c.poly),
      ...[...scene.circles.values()].flatMap(({c, r}) => [add(c, [r, r, 0]), add(c, [-r, -r, 0])])]
    const [, right, bottom] = boxOf(old)
    const [left, , , top] = boxOf(poly)
    // Поля: на узком экране панель инструментов сверху, на широком слева.
    const [pl, pr, pt, pb] = w < 600 ? [35, 35, 85, 70] : [100, 45, 45, 75]
    const unit = Math.min(w, h) / 3.7
    const views = [[right + 0.6 - left, 0, 0], [0, bottom - 0.6 - top, 0]].map(d => {
      const box = boxOf([...old, ...poly.map(p => add(p, d))])
      return {d, box, zoom: Math.min((w - pl - pr) / (box[1] - box[0]), (h - pt - pb) / (box[3] - box[2])) / unit}
    })
    const {d: [x, y], box, zoom} = views[views[1].zoom > views[0].zoom * 1.1 ? 1 : 0]
    const [mx, my] = this.middle
    const shown = mx + box[0] * this.scale > pl && mx + box[1] * this.scale < w - pr && my - box[3] * this.scale > pt && my - box[2] * this.scale < h - pb
    if (!shown) {
      const next = clampZoom(Math.min(state.zoom, zoom))
      this.set({zoom: next, x: (pl - pr) / 2 / unit / next - (box[0] + box[1]) / 2, y: (pt - pb) / 2 / unit / next + (box[2] + box[3]) / 2})
    }
    return {x, y}
  }

  #drop(x, y) {
    const {state, scene, scale, tool} = this
    const from = this.#picked[0].ref
    const to = targetAt(state, scene, x, y, scale, from, tool, this.drawn?.cuts)
    if (!to) return this.#tell('Сюда не провести. Щёлкни по стороне, отрезку или грани, где этой точки нет.')
    const o = this.#geo({k: tool, a: from, to, n: this.#name(tool)})
    if (!sceneOf({...state, items: [...state.items, o]}).drops.has(o.id)) {
      return this.#tell('Точка уже лежит здесь.')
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

  // ---------- Названия точек ----------

  /** Поле прямо у точки. Enter или щелчок мимо сохраняет, Esc бросает. */
  #rename(ref) {
    this.#naming?.close()
    const {name} = this.scene.pts.get(ref)
    const input = el('input', {className: 'naming-point', value: name, maxLength: 4, ariaLabel: `Название точки ${name}`, autocomplete: 'off', spellcheck: false})
    const close = save => {
      if (this.#naming?.input !== input) return
      this.#naming = null
      if (save) this.#setName(ref, input.value)
      input.remove()
      this.redraw()
    }
    this.#naming = {ref, input, close}
    input.onkeydown = e => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      close(e.key === 'Enter')
      this.canvas.focus({preventScroll: true})
    }
    input.onblur = () => close(true)
    this.view.append(input)
    this.#placeNaming()
    input.focus({preventScroll: true})
    input.select()
  }

  #placeNaming() {
    const {ref, input, close} = this.#naming
    const point = this.scene.pts.get(ref)
    if (!point) return close(false)
    const [x, y] = cameraOf(this.scene.mesh, this.state).xy(point.p)
    const [mx, my] = this.middle
    input.style.left = `${Math.min(this.w - 45, Math.max(45, mx + x * this.scale))}px`
    input.style.top = `${Math.min(this.h - 25, Math.max(25, my + y * this.scale))}px`
  }

  #setName(ref, text) {
    const {scene, state} = this
    const {mesh, pts} = scene
    if (!pts.has(ref)) return
    const base = pts.get(ref).item ? null : ref === 'c' ? 'O' : mesh.own[ref.slice(1)]
    const now = pts.get(ref).name
    // Пустое поле возвращает вершине её обычную букву.
    const name = text.trim() ? nameFrom(text) : base ?? now
    if (!name) return this.toast('Название начинается с буквы, всего до четырёх знаков: A, B₁, M′.')
    if (name === now) return
    const names = {...state.names}
    const changed = []
    const put = (id, v) => {
      const item = scene.items.find(o => o.id === id)
      if (item) changed.push({...item, n: v})
      else names[id] = v
    }
    // Две одинаковые буквы путали бы: занятая достаётся точке, которую переименовали, а её прежняя уходит второй.
    const other = [...pts].find(([id, p]) => id !== ref && p.name === name)?.[0] ?? scene.items.find(o => o.id !== ref && o.n === name)?.id
    put(ref, name)
    if (other) {
      put(other, now)
      this.toast(`${name} и ${now} поменялись местами.`)
    }
    this.history.commit([this.#part(this.on, {names}), ...changed])
    this.#sync()
  }

  // ---------- Картинки ----------

  #shotAt(x, y) {
    return this.shots.findLast(o => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.h)
  }

  /** Угол выбранной картинки под мышкой: {shot, ox, oy}, где (ox, oy) противоположный угол */
  #cornerAt(x, y, reach) {
    const shot = this.tool === 'select' && this.shots.find(o => o.id === this.#sel)
    if (!shot) return null
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      if (Math.hypot(shot.x + i * shot.w - x, shot.y + j * shot.h - y) * this.scale < reach) return {shot, ox: shot.x + (1 - i) * shot.w, oy: shot.y + (1 - j) * shot.h}
    }
    return null
  }

  /** Картинка, за которую берутся. Сквозь фигуру — только выбранная, иначе фигуру было бы не покрутить. */
  #shotGrip(x, y) {
    if (this.tool !== 'select') return null
    const shot = this.#shotAt(x, y)
    if (!shot || shot.id === this.#sel) return shot
    const {mesh} = this.scene
    return (this.flat ? inPoly(mesh.v, x, -y) : pick(this.state, x, y, this.scale)) ? null : shot
  }

  async addImages(files, at) {
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const {src, ...size} = await readPicture(file)
        if (this.off.signal.aborted) return
        const {w: vw, h: vh, scale} = this
        const [mx, my] = this.middle
        const k = Math.min(1, vw * 0.42 / size.w, vh * 0.5 / size.h) / scale
        const [w, h] = [size.w * k, size.h * k]
        // Без указанного места — в правый верхний угол: там картинка меньше всего мешает фигуре.
        const step = this.shots.length % 5 * 24
        const [x, y] = at ? [at[0] - w / 2, at[1] - h / 2] : [(vw - 16 - step - mx) / scale - w, ((vw < 600 ? 60 : 16) + step - my) / scale]
        const id = newId()
        this.history.commit([{id, t: 'shot', on: this.on, x, y, w, h, src}])
        this.setTool('select')
        this.#sel = id
        this.#sync()
        this.redraw()
      } catch (error) {
        console.warn(error)
        this.toast(`Картинка «${file.name}» не открылась`)
      }
    }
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
    if (tool === 'copy' || this.#byAngle) return this.#trace()
    if (!h || tool === 'select') return {}
    if (tool === 'tan') {
      const {spot, ...plan} = this.#tangentAt(h.x, h.y) ?? {}
      const point = spot && !spot.ref && this.#geo({id: 'ghost-pt', k: 'pt', q: spot.q, n: this.#name('pt')})
      const a = plan.a ?? spot?.ref ?? 'ghost-pt'
      return {glow: spot?.ref ? [spot.ref] : [], ghosts: [...(point ? [point] : []), ...(plan.to ? [this.#geo({id: 'ghost', k: 'tan', ...plan, a})] : [])]}
    }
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

  /** Обход по точкам: пройденный путь виден и без мышки, на телефоне. */
  #trace() {
    const h = this.#hover
    const {scene, state} = this
    const refs = this.#picked.map(({ref}) => ref)
    const spot = h && spotAt(state, scene, h.x, h.y, this.scale)
    const ghosts = []
    if (spot && !spot.ref) ghosts.push({id: 'ghost-pt', t: 'geo', k: 'pt', q: spot.q, n: this.#name('pt')})
    const path = spot ? [...refs, spot.ref ?? 'ghost-pt'] : refs
    path.forEach((ref, i) => i && ghosts.push({id: `ghost-${i}`, t: 'geo', k: 'seg', a: path[i - 1], b: ref}))
    if (this.#byAngle && path.length === 3) ghosts.push({id: 'ghost', t: 'geo', k: 'bis', p: path, n: this.#name('bis')})
    return {glow: spot?.ref ? [spot.ref] : [], ghosts}
  }

  #draw() {
    this.#frame = 0
    if (this.root.hidden) return
    if (this.#stale) {
      // Рисунок идёт на каждый кадр, а подписям в списке хватает 15 раз в секунду.
      const wait = this.#listed + 60 - performance.now()
      if (wait <= 0) this.#refresh()
      else this.#later ??= setTimeout(() => { this.#later = null; this.redraw() }, wait)
    }
    if (!this.w) return
    const {ctx, w, h, dpr, state, scale} = this
    const [mx, my] = this.middle
    const {glow = [], ghosts = []} = this.#preview()
    const drawn = this.drawn = drawSolid(state, {ghosts, glow: [...glow, ...this.#picked.map(({ref}) => ref), this.#sel, this.#lit].filter(Boolean)})
    // Тело фигуры лежит готовой картинкой: пока оно не изменилось, перерисовываются только построения.
    const {canvas} = this.#layer
    const pose = [mx, my, scale, w, h, dpr].join()
    if (this.#layer.base !== drawn.base || this.#layer.pose !== pose || this.#layer.shots !== this.shots) {
      canvas.width = this.canvas.width
      canvas.height = this.canvas.height
      const under = canvas.getContext('2d')
      under.setTransform(dpr, 0, 0, dpr, 0, 0)
      for (const o of this.shots) paint(under, {t: 'img', x: mx + o.x * scale, y: my + o.y * scale, w: o.w * scale, h: o.h * scale, src: o.src})
      paintSolid(under, drawn.base, mx, my, scale)
      Object.assign(this.#layer, {base: drawn.base, pose, shots: this.shots})
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (canvas.width && canvas.height) ctx.drawImage(canvas, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paintSolid(ctx, drawn.list.slice(drawn.base.length), mx, my, scale)
    for (const o of this.shots) if (o.id === this.#sel || o.id === this.#lit) {
      const [x, y, r, b] = [o.x, o.y, o.x + o.w, o.y + o.h]
      paintSolid(ctx, [{k: 'l', d: [[x, y, r, y, r, b, x, b, x, y]], c: '#43229a', w: 2.5}, ...(o.id === this.#sel ? [[x, y], [r, y], [x, b], [r, b]].map(([x, y]) => ({k: 'o', x, y, r: 6, c: '#ffd83d'})) : [])], mx, my, scale)
    }
    if (this.#naming) this.#placeNaming()
    for (const {x, y, color, at} of this.#pointers.values()) {
      if (performance.now() - at < 6000) paintSolid(ctx, [{k: 'o', x, y, r: 9, c: color}], mx, my, scale)
    }
    const say = (node, text) => { if (node.textContent !== text) node.textContent = text }
    for (const row of this.rows) if (row.info) say(row.info, drawn.cuts.find(c => c.id === row.dataset.id)?.info?.[this.flat ? 'name' : 'text'] ?? '')
    say(this.hint, this.#note || (drawn.flat.length ? 'Три точки сечения на одной прямой: через них проходит много плоскостей. Сдвинь одну.' : this.#advice()))
  }

  #advice() {
    const {tool, flat} = this
    const n = this.#picked.length
    const empty = !this.scene.items.length
    if (tool === 'select') {
      const [point, extra] = [this.scene.pts.has(this.#sel), !this.#touch && this.#exists(this.#sel)]
      if (this.#sel) return [point && 'Щёлкни ещё раз, чтобы переименовать точку.', extra && 'Delete убирает выбранное.'].filter(Boolean).join(' ')
      return !empty ? '' : `${flat && /tri|quad/.test(this.state.type) ? 'Потяни вершину, чтобы изменить фигуру. ' : ''}Двойной щелчок по вершине меняет её название.`
    }
    if (tool === 'pt') return 'Щёлкни, где поставить точку.'
    if (tool === 'cut') {
      if (flat) return n ? 'Секущая: ещё 1 точка.' : 'Секущая: щёлкни 2 точки.'
      // Подсказка про поворот нужна только новичку, пока на фигуре пусто.
      return n ? `Сечение: ещё ${n === 1 ? '2 точки' : '1 точка'}.` : `${this.scene.cuts.length ? 'Ещё одно сечение' : 'Сечение'}: щёлкни 3 точки на рёбрах или гранях.${empty ? ' Потяни фон, чтобы повернуть.' : ''}`
    }
    if (tool === 'circ') return 'Окружность: нажми на центр и тяни.'
    if (tool === 'tan') return n ? 'Щёлкни с той стороны, где она коснётся окружности.' : 'Касательная: щёлкни точку на окружности или снаружи.'
    if (tool === 'copy') return !n ? 'Копия: обойди фигуру или её часть по точкам.' : n < 3 ? 'Следующая точка.' : `Щёлкни ${this.scene.pts.get(this.#picked[0].ref).name} ещё раз, чтобы замкнуть, или веди дальше.`
    if (this.#byAngle) return ['Биссектриса угла: щёлкни точку на одной его стороне.', 'Теперь вершину угла.', 'Теперь точку на другой стороне.'][n]
    if (DROPS.includes(tool)) {
      if (!n) return `Откуда провести ${WHOSE[tool]}? Выбери точку.`
      return flat ? 'Теперь сторона или отрезок.' : 'Теперь ребро, отрезок или грань.'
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
    if (this.tool === 'circ' && e.button === 0) {
      const spot = spotAt(this.state, this.scene, x, y, this.scale, this.#touch ? 22 : 15)
      if (spot && !this.#full()) {
        this.#note = ''
        this.#action = {type: 'circ', spot, sx: e.clientX, sy: e.clientY, far: false}
        return
      }
    }
    const corner = e.button === 0 && this.#cornerAt(x, y, this.#touch ? 24 : 13)
    if (corner) {
      this.#action = {type: 'size', ...corner, from: Math.hypot(x - corner.ox, y - corner.oy) || 1, sx: e.clientX, sy: e.clientY, far: false}
      return
    }
    const ref = e.button === 0 && this.#grip(x, y, this.#touch ? 24 : 15)
    const ring = e.button === 0 && !ref && this.tool === 'select' && this.scene.circles.get(circleNear(this.scene, x, y, this.scale, this.#touch ? 20 : 10))
    const copy = e.button === 0 && !ref && !ring && this.scene.copies.find(c => c.id === copyAt(this.scene, x, y))?.item
    const shot = e.button === 0 && !ref && !ring && !copy && this.#shotGrip(x, y)
    const {yaw, pitch, x: px, y: py} = this.state
    this.#action = {type: ref ? 'point' : ring ? 'ring' : copy ? 'copy' : shot ? 'shot' : 'turn', ref, copy, shot, circle: ring?.item, centre: ring?.c, x, y, sx: e.clientX, sy: e.clientY, yaw, pitch, px, py, far: false}
  }

  #spread() {
    const [p, q] = [...this.#touches.values()]
    return Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY) || 1
  }

  #move(e) {
    const [x, y] = this.#at(e)
    const now = performance.now()
    if (now - this.#lastCursor > 15) {
      this.#lastCursor = now
      this.send({c: [x, y].map(v => Math.round(v * 1000) / 1000), on: this.on}, undefined, true)
    }
    if (this.#touches.has(e.pointerId)) this.#touches.set(e.pointerId, e)
    const a = this.#action
    if (!a) {
      this.canvas.style.cursor = this.#cornerAt(x, y, 13) ? 'nwse-resize' : this.#grip(x, y, 15) || this.#shotGrip(x, y) || (this.tool === 'select' && circleNear(this.scene, x, y, this.scale, 10)) || copyAt(this.scene, x, y) ? 'grab' : this.tool === 'select' ? 'default' : ''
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
    if (a.type === 'circ') return this.#grow(a, x, y)
    if (a.type === 'ring') {
      if (this.#exists(a.circle.id)) this.history.commit([this.#radius(a.circle, a.centre, x, y)], [], `circ-${a.circle.id}`)
      return this.#sync()
    }
    if (a.type === 'copy') {
      // Копию можно только переставить, форма у неё всегда как у оригинала.
      if (this.#exists(a.copy.id)) this.history.commit([{...a.copy, x: a.copy.x + x - a.x, y: a.copy.y - y + a.y}], [], `pull-${a.copy.id}`)
      return this.#sync()
    }
    if (a.type === 'shot' || a.type === 'size') {
      const {shot} = a
      const k = a.type === 'size' && Math.max(0.3 / Math.max(shot.w, shot.h), Math.hypot(x - a.ox, y - a.oy) / a.from)
      const next = k ? {x: a.ox + (shot.x - a.ox) * k, y: a.oy + (shot.y - a.oy) * k, w: shot.w * k, h: shot.h * k} : {x: shot.x + x - a.x, y: shot.y + y - a.y}
      if (this.#exists(shot.id)) this.history.commit([{...shot, ...next}], [], `shot-${shot.id}`)
      this.#sel = shot.id
      return this.#sync()
    }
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
    if (item.q.o) q = {o: item.q.o, t: angleOn(scene.circles.get(item.q.o), [x, -y])}
    else if (item.q.s) {
      // Точка на отрезке ездит только по нему.
      const line = scene.lines.get(item.q.s)
      const {xy} = cameraOf(scene.mesh, state)
      const [[ax, ay], [bx, by]] = [xy(line.a), xy(line.b)]
      const t = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2 || 1)
      q = {s: item.q.s, t: Math.min(line.inf || line.ray ? 9 : 1, Math.max(line.inf ? -9 : 0, t))}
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
    const tool = Object.entries(TOOLS).find(([name, [key]]) => this.buttons[name] && e.code === `Key${key}`)?.[0]
    if (tool) this.setTool(tool)
    return Boolean(tool)
  }
}
