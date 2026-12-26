import {paintSolid} from './paint.js'
import {FIGURES, camera, defaults, drawSolid, makeMesh, pick, pointAt, pointText} from './solid.js'

// Три независимые части: пока один тянет точку, другой крутит фигуру или меняет прозрачность, и правки не спорят.
const PARTS = {
  solid: {type: 'cube', params: {}, cut: false, pts: []},
  turn: {yaw: -1.25, pitch: 0.36, zoom: 1},
  look: {faces: 0.35, plane: 0.35, section: 0.6, axis: false}
}
const START = Object.assign({}, ...Object.values(PARTS))
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
// Ползунки: 0% не видно, 100% непрозрачно
const SEE = {faces: 'Стенки', plane: 'Плоскость', section: 'Сечение внутри'}

/** Одна общая фигура на двоих: поворот, точки и прозрачность видны обоим. */
export class Figures {
  #frame = 0
  #action = null
  #hover = null
  #pointers = new Map()
  #touches = new Map()
  #lastCursor = 0

  constructor(root, store, {send, toBoard}) {
    Object.assign(this, {root, store, send, toBoard})
    this.canvas = el('canvas', {className: 'layer', tabIndex: 0, ariaLabel: 'Фигура'})
    this.view = el('div', {className: 'solid-view'}, this.canvas, this.hint = el('p', {className: 'solid-hint'}))
    root.replaceChildren(this.#panel(), this.view)
    this.ctx = this.canvas.getContext('2d')
    this.resizer = new ResizeObserver(() => this.#resize())
    this.resizer.observe(this.view)
    document.fonts?.ready.then(() => this.redraw())
    this.off = new AbortController()
    const on = (type, handler, more) => this.canvas.addEventListener(type, handler, {signal: this.off.signal, ...more})
    on('pointerdown', e => this.#down(e))
    on('pointermove', e => this.#move(e))
    on('pointerup', e => this.#up(e))
    on('pointercancel', e => this.#up(e, true))
    on('pointerleave', () => { this.#hover = null; this.redraw() })
    on('dblclick', e => {
      const i = this.#pointNear(...this.#at(e))
      if (i >= 0) this.#removePoint(i)
    })
    on('wheel', e => {
      e.preventDefault()
      this.set({zoom: Math.min(3, Math.max(0.4, this.state.zoom * Math.exp(-Math.sign(e.deltaY) * 0.08)))})
    }, {passive: false})
    store.addEventListener('change', ({detail}) => detail.items.some(o => Object.hasOwn(PARTS, o.id)) && this.#refresh(), {signal: this.off.signal})
    this.#refresh()
  }

  destroy() {
    this.off.abort()
    this.resizer.disconnect()
    cancelAnimationFrame(this.#frame)
    this.root.replaceChildren()
  }

  get state() {
    return Object.assign({}, ...Object.entries(PARTS).map(([id, start]) => this.store.get(id) ?? start))
  }

  set(patch) {
    for (const [id, start] of Object.entries(PARTS)) {
      if (Object.keys(patch).some(key => Object.hasOwn(start, key))) {
        const next = {...start, ...this.store.get(id), id, t: id}
        for (const key of Object.keys(start)) if (Object.hasOwn(patch, key)) next[key] = patch[key]
        this.store.put(next)
      }
    }
  }

  // ---------- Панель ----------

  #slider(title, min, max, step, onInput) {
    const range = el('input', {type: 'range', min, max, step, ariaLabel: title})
    const value = el('output')
    range.oninput = () => onInput(Number(range.value))
    return {range, value, row: el('label', {className: 'knob'}, el('span', {textContent: title}), range, value)}
  }

  #check(title, onChange) {
    const input = el('input', {type: 'checkbox'})
    input.onchange = () => onChange(input.checked)
    return {input, row: el('label', {className: 'check'}, input, title)}
  }

  #panel() {
    this.kinds = Object.entries(FIGURES).map(([type, {name}]) => {
      const canvas = el('canvas', {width: 96, height: 96})
      const button = el('button', {title: name, ariaLabel: name}, canvas)
      button.dataset.figure = type
      button.onclick = () => this.set({type, params: defaults(type), pts: [], cut: false})
      const ctx = canvas.getContext('2d')
      const {list} = drawSolid({...START, type, params: defaults(type), faces: 0.5})
      paintSolid(ctx, list.filter(o => o.k !== 't').map(o => (o.dash ? {...o, a: 0.45} : o)), 48, 48, 27, 1)
      return button
    })
    this.title = el('h2')
    this.params = el('div', {className: 'knobs'})
    this.see = Object.fromEntries(Object.entries(SEE).map(([key, title]) => [key, this.#slider(title, 0, 1, 0.05, v => this.set({[key]: Math.round(v * 100) / 100}))]))
    for (const [key, s] of Object.entries(this.see)) s.range.id = `see-${key}`
    this.edges = this.#check('Только рёбра', on => this.set({faces: on ? 0 : START.faces}))
    this.axis = this.#check('Показать высоту', axis => this.set({axis}))
    this.cut = this.#check('Убрать отрезанную часть', cut => this.set({cut}))
    this.cut.input.id = 'cut'
    this.points = el('ul', {className: 'points'})
    this.info = el('p', {className: 'info', id: 'section-info'})
    this.wipe = el('button', {className: 'plain', textContent: 'Стереть точки', id: 'wipe', onclick: () => this.set({pts: [], cut: false})})
    const copy = el('button', {className: 'primary', textContent: 'Перенести на доску', id: 'to-board', onclick: () => this.#copy()})
    return el('div', {className: 'solid-panel'},
      el('div', {className: 'kinds'}, ...this.kinds),
      this.title, this.params, this.axis.row,
      el('h3', {textContent: 'Непрозрачность'}), el('div', {className: 'knobs'}, ...Object.values(this.see).map(s => s.row)), this.edges.row,
      el('div', {className: 'head'}, el('h3', {textContent: 'Сечение'}), this.wipe), this.points, this.info, this.cut.row,
      copy)
  }

  #refresh() {
    const {state} = this
    for (const button of this.kinds) button.ariaPressed = String(button.dataset.figure === state.type)
    if (this.shown !== state.type) {
      this.shown = state.type
      this.title.textContent = FIGURES[state.type].name
      this.knobs = Object.entries(FIGURES[state.type].params).map(([key, [title, min, max, step]]) => {
        // У многоугольника с другим числом сторон другие рёбра, старые точки к ним не подходят.
        const knob = this.#slider(title, min, max, step, v => this.set({params: {...defaults(state.type), ...this.state.params, [key]: v}, ...(key === 'n' ? {pts: [], cut: false} : {})}))
        return {key, ...knob}
      })
      this.params.replaceChildren(...this.knobs.map(k => k.row))
    }
    const params = {...defaults(state.type), ...state.params}
    for (const {key, range, value} of this.knobs) {
      range.value = params[key]
      value.textContent = String(Math.round(params[key] * 100) / 100).replace('.', ',')
    }
    for (const [key, {range, value}] of Object.entries(this.see)) {
      range.value = state[key]
      value.textContent = `${Math.round(state[key] * 100)}%`
    }
    this.edges.input.checked = state.faces === 0
    this.axis.input.checked = state.axis
    this.axis.row.hidden = state.type === 'sphere'
    this.points.replaceChildren(...state.pts.map((_, i) => el('li', {}, pointText(state, i),
      el('button', {textContent: '×', title: 'Убрать точку', ariaLabel: 'Убрать точку', onclick: () => this.#removePoint(i)}))))
    this.wipe.hidden = !state.pts.length
    this.redraw()
  }

  #removePoint(i) {
    this.set({pts: this.state.pts.filter((_, j) => j !== i), cut: false})
  }

  #copy() {
    const {list} = drawSolid(this.state)
    const short = v => Math.round(v * 1000) / 1000
    const w = 520 * Math.min(1.5, Math.max(0.6, this.state.zoom))
    this.toBoard({
      t: 'pic', w, h: w * 0.9,
      d: list.map(o => (o.d ? {...o, d: o.d.map(p => p.map(short))} : {...o, x: short(o.x), y: short(o.y)}))
    })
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

  redraw() {
    this.#frame ||= requestAnimationFrame(() => this.#draw())
  }

  #draw() {
    this.#frame = 0
    if (!this.w || this.root.hidden) return
    const {ctx, w, h, dpr, state, scale} = this
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    const drawn = drawSolid(state)
    paintSolid(ctx, drawn.list, w / 2, h / 2, scale)
    if (this.#hover && state.pts.length < 3) {
      const [x, y] = camera(state.yaw, state.pitch).xy(pointAt(makeMesh(state.type, state.params), this.#hover))
      ctx.globalAlpha = 0.6
      paintSolid(ctx, [{k: 'o', x, y, r: 7, c: '#ffd83d'}], w / 2, h / 2, scale)
      ctx.globalAlpha = 1
    }
    for (const {x, y, color, at} of this.#pointers.values()) {
      if (performance.now() - at < 6000) paintSolid(ctx, [{k: 'o', x, y, r: 9, c: color}], w / 2, h / 2, scale)
    }
    this.cut.row.hidden = !drawn.info
    const tilt = drawn.info && drawn.info.tilt.toFixed(1).replace('.', ',').replace(/,0$/, '')
    this.info.textContent = drawn.info ? `${drawn.info.name[0].toUpperCase()}${drawn.info.name.slice(1)}, угол с основанием ${tilt}°` : ''
    const left = 3 - state.pts.length
    this.hint.textContent = drawn.flat
      ? 'Три точки лежат на одной прямой: через них проходит много плоскостей. Сдвинь одну.'
      : left > 0 ? `Щёлкни по ребру или грани: ${left === 3 ? 'нужны 3 точки' : left === 2 ? 'ещё 2 точки' : 'ещё 1 точка'}. Потяни фон, чтобы повернуть.` : ''
  }

  /** Место на экране для точки ребра, например spot('AB', 0.5): нужно тестам */
  spot(name, t) {
    const {state} = this
    const mesh = makeMesh(state.type, state.params)
    const e = mesh.edges.findIndex(({a, b}) => mesh.names[a] + mesh.names[b] === name)
    const [x, y] = camera(state.yaw, state.pitch).xy(pointAt(mesh, {e, t}))
    const r = this.canvas.getBoundingClientRect()
    return [r.left + this.w / 2 + x * this.scale, r.top + this.h / 2 + y * this.scale]
  }

  // ---------- Мышь и пальцы ----------

  #at(e) {
    const r = this.canvas.getBoundingClientRect()
    return [(e.clientX - r.left - this.w / 2) / this.scale, (e.clientY - r.top - this.h / 2) / this.scale]
  }

  #pointNear(x, y) {
    const {state} = this
    const mesh = makeMesh(state.type, state.params)
    const {xy} = camera(state.yaw, state.pitch)
    return state.pts.findIndex(q => {
      const p = pointAt(mesh, q)
      if (!p) return false
      const [px, py] = xy(p)
      return Math.hypot(px - x, py - y) * this.scale < 15
    })
  }

  #down(e) {
    this.canvas.focus({preventScroll: true})
    this.canvas.setPointerCapture(e.pointerId)
    this.#touches.set(e.pointerId, e)
    if (this.#touches.size > 1) {
      this.#action = {type: 'pinch', d: this.#spread(), zoom: this.state.zoom}
      return
    }
    const [x, y] = this.#at(e)
    const i = this.#pointNear(x, y)
    this.#action = i >= 0
      ? {type: 'point', i}
      : {type: 'turn', sx: e.clientX, sy: e.clientY, yaw: this.state.yaw, pitch: this.state.pitch, far: false}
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
      this.send({c: [x, y].map(v => Math.round(v * 1000) / 1000), on: 'solid'})
    }
    if (this.#touches.has(e.pointerId)) this.#touches.set(e.pointerId, e)
    const a = this.#action
    const {state} = this
    if (!a) {
      const near = this.#pointNear(x, y) >= 0
      this.canvas.style.cursor = near ? 'grab' : ''
      this.#hover = state.pts.length < 3 && !near && e.pointerType === 'mouse' ? pick(state, x, y, this.scale) : null
      this.redraw()
      return
    }
    this.#hover = null
    if (a.type === 'pinch') return this.set({zoom: Math.min(3, Math.max(0.4, a.zoom * this.#spread() / a.d))})
    if (a.type === 'point') {
      const q = pick(state, x, y, this.scale)
      if (q) this.set({pts: state.pts.map((p, i) => (i === a.i ? q : p))})
      return
    }
    const [dx, dy] = [e.clientX - a.sx, e.clientY - a.sy]
    a.far ||= Math.hypot(dx, dy) > 5
    if (a.far) this.set({yaw: a.yaw - dx * 0.008, pitch: Math.max(-1.5708, Math.min(1.5708, a.pitch + dy * 0.008))})
  }

  #up(e, cancelled) {
    this.#touches.delete(e.pointerId)
    const a = this.#action
    if (a?.type === 'pinch' && this.#touches.size) return
    this.#action = null
    if (cancelled || a?.type !== 'turn' || a.far || e.button !== 0) return
    const {state} = this
    const q = state.pts.length < 3 && pick(state, ...this.#at(e), this.scale)
    if (q) this.set({pts: [...state.pts, q]})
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
}
