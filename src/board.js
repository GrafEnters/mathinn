import {boxOf, flatBox, hit, inkPath, moved, paint, rotated, spin, textSize, whenPictureLoads} from './paint.js'
import {onBoard} from './store.js'

const CELL = 32
const COLORS = ['#1d0c4a', '#ff4d42', '#2f7bff', '#14a86a', '#a34dff', '#ff8a1f']
const WIDTHS = [3, 6, 12]
const TOOLS = {
  select: ['V', 'Выбрать и двигать', '<path d="M6 3l13 8-6 1.5-3 6z"/>'],
  hand: ['H', 'Двигать доску', '<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>'],
  pen: ['P', 'Рисовать', '<path d="M4 20l1-5L16 4l4 4L9 19z"/>'],
  erase: ['E', 'Стереть', '<path d="M8 19l-4-4L14 5l6 6-8 8zM9 10l6 6M12 19h8"/>'],
  text: ['T', 'Текст и формулы', '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'],
  line: ['L', 'Отрезок', '<path d="M5 19 19 5"/>'],
  arrow: ['A', 'Стрелка', '<path d="M5 19 19 5M11 5h8v8"/>'],
  rect: ['R', 'Прямоугольник', '<rect x="4" y="6" width="16" height="12"/>'],
  tri: ['G', 'Треугольник', '<path d="M12 5l9 14H3z"/>'],
  oval: ['O', 'Окружность', '<circle cx="12" cy="12" r="8"/>'],
  image: ['', 'Вставить картинку', '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 16 5-5 4 4 3-3 6 5"/>']
}
const SYMBOLS = [...'√²³₁₂·±≤≥≠≈πα' + 'βγφ°∠⊥∥△∈∞⇒']
const LOCK = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'
const UNLOCK = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.500-2"/>'.replace('.500', '.5')
const LOCK_MARK = new Path2D('M-6-1h12v8h-12zM-3.5-1v-3a3.5 3.5 0 0 1 7 0v3')
const GAP = 10 // от объекта до рамки выделения, в пикселях
const SHAPES = ['line', 'arrow', 'rect', 'tri', 'oval']
const newId = () => crypto.randomUUID().slice(0, 13)
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}
const svg = inner => `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`

/**
 * Бесконечная доска в клетку. Два холста: нижний перерисовывается, только когда меняется содержимое или вид,
 * верхний показывает то, что происходит прямо сейчас: линии в процессе, выделение, курсор собеседника.
 */
export class Board {
  view = {x: -400, y: -300, k: 1}
  tool = 'pen'
  color = COLORS[0]
  width = WIDTHS[0]
  #sel = new Set()
  #undo = []
  #redo = []
  #live = new Map() // линии собеседника, которые он ещё ведёт
  #cursors = new Map()
  #touches = new Map()
  #action = null
  #dirty = 3
  #frame = 0
  #space = false
  #penSeen = false
  #lastCursor = 0
  #people = new Map() // кто сейчас на уроке
  #followers = new Set()
  #following = null
  #leaderView = null
  #hop = 0 // сколько человек между мной и тем, кто на самом деле ведёт
  #viewTimer = null

  constructor(root, store, {send, toast, help}) {
    this.root = root
    this.store = store
    this.send = send
    this.toast = toast
    this.help = help
    this.off = new AbortController()
    const on = (target, type, handler, more) => target.addEventListener(type, handler, {signal: this.off.signal, ...more})

    this.base = el('canvas', {className: 'layer'})
    this.top = el('canvas', {className: 'layer', tabIndex: 0, ariaLabel: 'Доска'})
    root.replaceChildren(this.base, this.top, this.#tools(), this.#style(), this.#corner(), this.#picked(), this.follows = el('div', {className: 'follows'}))
    this.ctx = this.base.getContext('2d')
    // Без desynchronized: с ним Chrome на части видеокарт теряет прозрачность, и слой закрывает доску чёрным.
    this.over = this.top.getContext('2d')

    this.resizer = new ResizeObserver(() => this.#resize())
    this.resizer.observe(root)
    whenPictureLoads(() => this.#redraw(1))
    document.fonts?.ready.then(() => this.#redraw(1))
    on(store, 'change', ({detail}) => this.#onChange(detail))
    on(this.top, 'pointerdown', e => this.#down(e))
    on(this.top, 'pointermove', e => this.#move(e))
    on(this.top, 'pointerup', e => this.#up(e))
    on(this.top, 'pointercancel', e => this.#up(e, true))
    on(this.top, 'wheel', e => this.#wheel(e), {passive: false})
    on(this.top, 'contextmenu', e => e.preventDefault())
    on(this.top, 'dblclick', e => this.#editAt(e))
    on(root, 'dragover', e => e.preventDefault())
    on(root, 'drop', e => { e.preventDefault(); this.addImages(e.dataTransfer.files, this.#world(e)) })
    this.setTool('pen')
  }

  destroy() {
    this.#finishText?.()
    this.off.abort()
    this.resizer.disconnect()
    cancelAnimationFrame(this.#frame)
    clearTimeout(this.#viewTimer)
    this.root.replaceChildren()
  }

  // ---------- Панели ----------

  #tools() {
    const bar = el('div', {className: 'tools', role: 'toolbar', ariaLabel: 'Инструменты'})
    this.buttons = {}
    for (const [name, [key, title, icon]] of Object.entries(TOOLS)) {
      const button = el('button', {title: key ? `${title} (${key})` : title, ariaLabel: title, innerHTML: svg(icon)})
      button.dataset.tool = name
      button.onclick = () => (name === 'image' ? this.file.click() : this.setTool(name))
      this.buttons[name] = button
      bar.append(button)
    }
    this.file = el('input', {type: 'file', accept: 'image/*', multiple: true, hidden: true, id: 'image-file'})
    this.file.onchange = () => { const files = [...this.file.files]; this.file.value = ''; this.addImages(files) }
    bar.append(this.file)
    return bar
  }

  #style() {
    const bar = el('div', {className: 'style'})
    this.dots = COLORS.map((c, i) => {
      const dot = el('button', {className: 'dot', ariaLabel: `Цвет ${i + 1}`})
      dot.style.setProperty('--c', c)
      dot.onclick = () => {
        this.color = c
        this.#restyle({c})
        this.#sync()
      }
      return dot
    })
    this.sizes = WIDTHS.map((w, i) => {
      const size = el('button', {className: 'size', title: ['Тонко', 'Средне', 'Толсто'][i], ariaLabel: ['Тонко', 'Средне', 'Толсто'][i], innerHTML: `<i style="--w:${w}px"></i>`})
      size.onclick = () => {
        this.width = w
        this.#restyle({w})
        this.#sync()
      }
      return size
    })
    bar.append(...this.dots, el('hr'), ...this.sizes)
    return bar
  }

  #corner() {
    const button = (title, icon, onclick, id) => el('button', {title, ariaLabel: title, innerHTML: svg(icon), onclick, id: id ?? ''})
    this.undoButton = button('Отменить (Ctrl+Z)', '<path d="M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3"/>', () => this.undo(), 'undo')
    this.redoButton = button('Вернуть (Ctrl+Shift+Z)', '<path d="m16 5 4 4-4 4M20 9H10a5 5 0 0 0 0 10h3"/>', () => this.redo(), 'redo')
    return el('div', {className: 'corner'},
      this.undoButton, this.redoButton,
      button('Показать всё', '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', () => this.fit()),
      button('Позвать к себе: собеседник начнёт следить за тобой', '<circle cx="12" cy="12" r="3"/><path d="M2 12c5-9 15-9 20 0-5 9-15 9-20 0z"/>', () => this.call(), 'call-here'),
      button('Скачать доску картинкой', '<path d="M12 4v11m-4-4 4 4 4-4M5 20h14"/>', () => this.download()),
      button('Очистить доску', '<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13"/>', () => this.clear(), 'clear'),
      button('Горячие клавиши (?)', '<path d="M8.5 9a3.5 3.5 0 1 1 5 3.2c-1 .5-1.5 1.2-1.5 2.3M12 18.5v.1"/>', () => this.help(), 'help'))
  }

  #picked() {
    this.lockButton = el('button', {id: 'lock', onclick: () => this.toggleLock()})
    this.pickedBar = el('div', {className: 'picked', hidden: true}, this.lockButton)
    return this.pickedBar
  }

  #sync() {
    for (const [name, button] of Object.entries(this.buttons)) button.ariaPressed = String(name === this.tool)
    this.dots.forEach((d, i) => { d.ariaPressed = String(COLORS[i] === this.color) })
    this.sizes.forEach((d, i) => { d.ariaPressed = String(WIDTHS[i] === this.width) })
    this.undoButton.disabled = !this.#undo.length
    this.redoButton.disabled = !this.#redo.length
    this.top.dataset.tool = this.#space ? 'hand' : this.tool
  }

  setTool(name) {
    this.#finishText?.()
    this.tool = name
    if (name !== 'select') this.#sel.clear()
    this.#sync()
    this.#redraw(2)
  }

  // ---------- Вид ----------

  #resize() {
    const {clientWidth: w, clientHeight: h} = this.root
    if (!w || !h) return
    const dpr = Math.min(2, devicePixelRatio || 1)
    // Середина доски остаётся на месте при изменении окна.
    if (this.w) { this.view.x += (this.w - w) / 2 / this.view.k; this.view.y += (this.h - h) / 2 / this.view.k }
    else { this.view.x = -w / 2; this.view.y = -h / 2 }
    Object.assign(this, {w, h, dpr})
    if (this.#leaderView) this.#showLeader()
    else this.#shareView()
    for (const canvas of [this.base, this.top]) { canvas.width = w * dpr; canvas.height = h * dpr }
    this.#draw(3)
  }

  #world(e) {
    const r = this.top.getBoundingClientRect()
    return [(e.clientX - r.left) / this.view.k + this.view.x, (e.clientY - r.top) / this.view.k + this.view.y]
  }

  #setView(view, leader = false) {
    // Сам подвинул доску: значит, дальше смотрит своё.
    if (!leader && this.#following) this.follow(null)
    this.view = {x: view.x, y: view.y, k: Math.min(6, Math.max(0.08, view.k))}
    this.#shareView()
    this.#placeText?.()
    this.#redraw(3)
  }

  #zoom(e, factor) {
    const [x, y] = this.#world(e)
    const k = Math.min(6, Math.max(0.08, this.view.k * factor))
    this.#setView({x: x - (x - this.view.x) * this.view.k / k, y: y - (y - this.view.y) * this.view.k / k, k})
  }

  #wheel(e) {
    e.preventDefault()
    // Колесо мыши и щипок масштабируют, два пальца на тачпаде двигают.
    const pad = !e.ctrlKey && e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 40)
    if (pad) this.#setView({x: this.view.x + e.deltaX / this.view.k, y: this.view.y + e.deltaY / this.view.k, k: this.view.k})
    else this.#zoom(e, Math.exp(-Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * (e.deltaMode ? 16 : 1), 100) / (e.ctrlKey && Math.abs(e.deltaY) < 40 ? 100 : 500)))
  }

  #bounds(items = this.#items()) {
    return items.map(boxOf).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])], [Infinity, Infinity, -Infinity, -Infinity])
  }

  show([x1, y1, x2, y2], limit = 1.5, leader = false) {
    if (!this.w || !(x2 >= x1)) return
    const k = Math.min(limit, this.w / Math.max(1, x2 - x1), this.h / Math.max(1, y2 - y1))
    this.#setView({k, x: (x1 + x2) / 2 - this.w / 2 / k, y: (y1 + y2) / 2 - this.h / 2 / k}, leader)
  }

  fit() {
    const b = this.#bounds()
    const pad = 80
    this.show([b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad])
  }

  call() {
    if (!this.#people.size) return this.toast('Пока звать некого: на уроке только ты')
    this.follow(null)
    this.send({v: this.#area(), h: 0, pull: 1})
  }

  // ---------- Слежение ----------

  #area() {
    const {x, y, k} = this.view
    return [x, y, x + this.w / k, y + this.h / k]
  }

  #shareView() {
    if (!this.#followers.size || !this.w) return
    this.#viewTimer ??= setTimeout(() => {
      this.#viewTimer = null
      for (const id of this.#followers) this.send({v: this.#area(), h: this.#hop}, id)
    }, 16)
  }

  #showLeader() {
    this.show(this.#leaderView, 6, true)
  }

  /** id собеседника или null, чтобы перестать */
  follow(id) {
    if (id === this.#following) return
    if (this.#following) this.send({f: 0}, this.#following)
    this.#following = id
    this.#leaderView = null
    this.#hop = 0
    if (id) this.send({f: 1}, id)
    this.#renderFollows()
  }

  /** Собеседник начал или перестал следить за мной */
  followed(id, on) {
    // Следить друг за другом нельзя: ведёт тот, за кем пошли последним.
    if (on && this.#following === id) this.follow(null)
    if (on) this.#followers.add(id)
    else this.#followers.delete(id)
    this.#shareView()
    this.#renderFollows()
  }

  leaderView(peer, area, hop, pull) {
    if (pull && this.#following !== peer.id) {
      this.follow(peer.id)
      this.toast(`${peer.name} зовёт к себе. Подвинь доску, чтобы смотреть самостоятельно.`)
    }
    if (this.#following !== peer.id) return
    // Втроём можно пойти друг за другом по кругу: разрываем.
    if (hop > 3) return this.follow(null)
    this.#hop = hop + 1
    this.#leaderView = area
    this.#showLeader()
  }

  /** Собеседник пришёл, сменил имя или переподключился */
  meet(peer) {
    this.#people.set(peer.id, peer)
    if (this.#following === peer.id) this.send({f: 1}, peer.id)
    this.#renderFollows()
  }

  #renderFollows() {
    const eye = svg('<circle cx="12" cy="12" r="3"/><path d="M2 12c5-9 15-9 20 0-5 9-15 9-20 0z"/>')
    const pill = (tag, className, person, text) => {
      const node = el(tag, {className, innerHTML: eye}, el('span', {textContent: text}))
      node.style.setProperty('--person', person.color)
      return node
    }
    const nodes = []
    for (const id of this.#followers) {
      const person = this.#people.get(id)
      if (person) nodes.push(pill('p', 'watcher', person, `${person.name} следит за тобой`))
    }
    for (const person of this.#people.values()) {
      const on = person.id === this.#following
      const button = pill('button', 'watch', person, on ? `Следишь: ${person.name}` : `Следить: ${person.name}`)
      button.ariaPressed = String(on)
      button.title = on ? 'Перестать следить' : 'Двигаться по доске вместе с собеседником'
      if (on) button.append(el('b', {textContent: '×'}))
      button.onclick = () => this.follow(on ? null : person.id)
      nodes.push(button)
    }
    this.follows.replaceChildren(...nodes)
    const leader = this.#people.get(this.#following)
    this.root.classList.toggle('following', Boolean(leader))
    this.root.style.setProperty('--leader', leader?.color ?? '')
    this.root.querySelector('#call-here').ariaPressed = String(this.#followers.size > 0)
  }

  // ---------- Рисование ----------

  #items() {
    return this.store.all().filter(onBoard)
  }

  #redraw(layers) {
    this.#dirty |= layers
    this.#frame ||= requestAnimationFrame(() => this.#draw(0))
  }

  #draw(extra) {
    const dirty = this.#dirty | extra
    this.#frame = 0
    if (!this.w || this.root.hidden) { this.#dirty = dirty; return }
    this.#dirty = 0
    if (dirty & 1) this.#drawBase()
    if (dirty & 2) this.#drawTop()
  }

  #transform(ctx) {
    const s = this.view.k * this.dpr
    ctx.setTransform(s, 0, 0, s, -this.view.x * s, -this.view.y * s)
  }

  #drawBase() {
    const {ctx, view, w, h} = this
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.fillStyle = '#fbf8ff'
    ctx.fillRect(0, 0, w, h)
    let step = CELL * view.k
    while (step < 14) step *= 4
    ctx.beginPath()
    for (let x = -(view.x * view.k) % step; x < w; x += step) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, h) }
    for (let y = -(view.y * view.k) % step; y < h; y += step) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(w, Math.round(y) + 0.5) }
    ctx.strokeStyle = '#e9e1fa'
    ctx.lineWidth = 1
    ctx.stroke()
    this.#transform(ctx)
    const [x2, y2] = [view.x + w / view.k, view.y + h / view.k]
    for (const o of this.#items()) {
      const b = boxOf(o)
      if (o.id !== this.editing && b[2] >= view.x && b[3] >= view.y && b[0] <= x2 && b[1] <= y2) paint(ctx, o)
    }
  }

  #drawTop() {
    const {over: ctx, view} = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, this.top.width, this.top.height)
    this.#transform(ctx)
    const ink = o => {
      ctx.strokeStyle = o.c
      ctx.lineWidth = o.w
      ctx.lineCap = ctx.lineJoin = 'round'
      ctx.stroke(inkPath(o.p))
    }
    for (const o of this.#live.values()) ink(o)
    const a = this.#action
    if (a?.type === 'pen') ink(a.o)
    if (a?.type === 'shape') paint(ctx, a.o)
    ctx.lineWidth = 2 / view.k
    ctx.strokeStyle = '#43229a'
    if (a?.type === 'marquee') {
      ctx.setLineDash([6 / view.k, 5 / view.k])
      ctx.strokeRect(a.x, a.y, a.x2 - a.x, a.y2 - a.y)
      ctx.setLineDash([])
    }
    if (this.tool === 'select') this.#drawLocks(ctx)
    const f = this.#selFrame()
    if (f) {
      const c = f.corners
      ctx.setLineDash(f.locked ? [6 / view.k, 5 / view.k] : [])
      ctx.beginPath()
      c.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      ctx.closePath()
      ctx.stroke()
      ctx.setLineDash([])
      // Белые углы меняют размер, жёлтый поворачивает.
      if (!f.locked) c.forEach(([x, y], i) => {
        const s = 6 / view.k
        ctx.fillStyle = i === 2 ? '#ffd83d' : '#fff'
        ctx.beginPath()
        if (i === 2) ctx.arc(x, y, 9 / view.k, 0, 7)
        else ctx.rect(x - s, y - s, s * 2, s * 2)
        ctx.fill()
        ctx.stroke()
      })
      if (a?.type === 'rotate') this.#drawAngle(ctx, c[2], f.r)
    }
    this.#placePicked(f)
    for (const {x, y, color, name, at} of this.#cursors.values()) {
      if (performance.now() - at > 6000) continue
      const s = 1 / view.k
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(s, s)
      ctx.fillStyle = color
      ctx.strokeStyle = '#1d0c4a'
      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      const arrow = new Path2D('M0 0 15 9 7 11 3 19z')
      ctx.fill(arrow)
      ctx.stroke(arrow)
      ctx.font = "600 13px 'Golos Text Variable', sans-serif"
      const w = ctx.measureText(name).width + 14
      ctx.beginPath()
      ctx.roundRect(12, 18, w, 22, 11)
      ctx.fill()
      ctx.fillStyle = '#1d0c4a'
      ctx.textBaseline = 'middle'
      ctx.fillText(name, 19, 29.5)
      ctx.restore()
    }
  }

  #drawAngle(ctx, [x, y], turn) {
    const text = `${Math.round(-turn * 180 / Math.PI) || 0}°`
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1 / this.view.k, 1 / this.view.k)
    ctx.font = "600 15px 'Golos Text Variable', sans-serif"
    const w = ctx.measureText(text).width + 18
    ctx.fillStyle = '#1d0c4a'
    ctx.beginPath()
    ctx.roundRect(16, 12, w, 28, 14)
    ctx.fill()
    ctx.fillStyle = '#ffd83d'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 25, 27)
    ctx.restore()
  }

  #lockSpot(o) {
    const b = boxOf(o)
    return [b[2], b[1]]
  }

  #drawLocks(ctx) {
    for (const o of this.#items()) {
      if (!o.lock) continue
      ctx.save()
      ctx.translate(...this.#lockSpot(o))
      ctx.scale(1 / this.view.k, 1 / this.view.k)
      ctx.beginPath()
      ctx.arc(0, 0, 13, 0, 7)
      ctx.fillStyle = '#ded3f7'
      ctx.fill()
      ctx.strokeStyle = '#1d0c4a'
      ctx.lineWidth = 2
      ctx.stroke(LOCK_MARK)
      ctx.restore()
    }
  }

  #placePicked(f) {
    const bar = this.pickedBar
    bar.hidden = !f || Boolean(this.#action)
    if (bar.hidden) return
    const label = f.locked ? 'Открепить' : 'Закрепить'
    if (this.lockButton.ariaLabel !== label) {
      Object.assign(this.lockButton, {ariaLabel: label, title: `${label} (K)`, innerHTML: `${svg(f.locked ? LOCK : UNLOCK)}<span>${label}</span>`})
      this.lockButton.ariaPressed = String(f.locked)
    }
    const {x, y, k} = this.view
    const [xs, ys] = [f.corners.map(c => (c[0] - x) * k), f.corners.map(c => (c[1] - y) * k)]
    const above = Math.min(...ys) - 58
    const top = above > 60 ? above : Math.max(...ys) + 18
    bar.style.left = `${Math.min(this.w - 80, Math.max(80, (Math.min(...xs) + Math.max(...xs)) / 2))}px`
    bar.style.top = `${Math.min(this.h - 120, Math.max(66, top))}px`
  }

  #selected() {
    for (const id of this.#sel) if (!this.store.get(id)) this.#sel.delete(id)
    return [...this.#sel].map(id => this.store.get(id))
  }

  /** Рамка выделения. У одного объекта она повёрнута вместе с ним, у нескольких ровная. */
  #selFrame() {
    const a = this.#action
    const items = this.#selected()
    if (!items.length) return null
    let f = a?.type === 'rotate' ? {...a.frame, r: a.frame.r + a.turn} : null
    if (!f) {
      const one = items.length === 1 ? items[0] : null
      f = {box: one ? flatBox(one) : this.#bounds(items), r: one?.r ?? 0}
    }
    const [x1, y1, x2, y2] = f.box
    const [cx, cy, pad] = [(x1 + x2) / 2, (y1 + y2) / 2, GAP / this.view.k]
    const around = p => [[x1 - p, y1 - p], [x2 + p, y1 - p], [x2 + p, y2 + p], [x1 - p, y2 + p]].map(([x, y]) => spin(x, y, cx, cy, f.r))
    return {...f, cx, cy, corners: around(pad), inner: around(0), locked: items.some(o => o.lock)}
  }

  toggleLock() {
    const items = this.#selected()
    if (!items.length) return
    const lock = items.some(o => o.lock) ? 0 : 1
    const next = items.map(o => ({...o, lock}))
    this.store.put(...next)
    this.#record(items.map(o => [o.id, o]), next.map(o => [o.id, o]), 'lock')
    this.#redraw(2)
  }

  // ---------- Правки ----------

  #onChange({items}) {
    if (!items.some(o => o.del || onBoard(o))) return
    for (const o of items) this.#live.delete(o.id)
    this.#redraw(3)
  }

  #record(before, after, kind) {
    this.#undo.push([before, after, kind])
    if (this.#undo.length > 200) this.#undo.shift()
    this.#redo = []
    this.#sync()
  }

  /** Правка одним шагом отмены: before и after — списки [id, объект или undefined] */
  #commit(objects) {
    const before = objects.map(o => [o.id, this.store.get(o.id)])
    this.store.put(...objects)
    this.#record(before, objects.map(o => [o.id, o]))
  }

  // Закреплённое не меняется, пока не открыт замочек, даже если его закрепил собеседник.
  #free(items) {
    const free = items.filter(o => !this.store.get(o.id)?.lock)
    if (free.length < items.length) this.toast('Объект закреплён. Выбери его и нажми «Открепить».')
    return free
  }

  #apply(states, kind) {
    if (kind === 'lock') {
      this.store.put(...states.filter(([id]) => this.store.get(id)).map(([id, o]) => ({...this.store.get(id), lock: o.lock})))
      return this.#sync()
    }
    const allowed = new Set(this.#free(states.map(([id]) => ({id}))).map(o => o.id))
    states = states.filter(([id]) => allowed.has(id))
    const back = states.filter(([, o]) => o).map(([, o]) => o)
    if (back.length) this.store.put(...back)
    this.store.remove(...states.filter(([, o]) => !o).map(([id]) => id))
    this.#sync()
    this.#redraw(3)
  }

  undo() {
    const step = this.#undo.pop()
    if (!step) return
    this.#redo.push(step)
    this.#apply(step[0], step[2])
  }

  redo() {
    const step = this.#redo.pop()
    if (!step) return
    this.#undo.push(step)
    this.#apply(step[1], step[2])
  }

  #drop(ids) {
    const before = this.#free(ids.map(id => this.store.get(id)).filter(Boolean)).map(o => [o.id, o])
    if (!before.length) return
    this.store.remove(...before.map(([id]) => id))
    this.#record(before, before.map(([id]) => [id, undefined]))
  }

  clear() {
    const items = this.#items()
    const ids = items.filter(o => !o.lock).map(o => o.id)
    if (!items.length) return
    this.#drop(ids)
    this.toast(ids.length < items.length ? 'Закреплённое осталось на доске, остальное стёрто.' : 'Доска очищена. Вернуть всё можно кнопкой «Отменить».')
  }

  #restyle(patch) {
    const items = this.#selected().filter(o => !o.lock && (patch.c ? o.c : o.w && (o.p || o.a)))
    if (items.length) this.#commit(items.map(o => ({...o, ...patch})))
  }

  add(object, focus = false) {
    const o = {id: newId(), ...object}
    this.#commit([o])
    if (focus) {
      this.setTool('select')
      this.#sel = new Set([o.id])
      this.#redraw(2)
    }
    return o.id
  }

  middle() {
    return [this.view.x + (this.w ?? 800) / 2 / this.view.k, this.view.y + (this.h ?? 600) / 2 / this.view.k]
  }

  async addImages(files, at = this.middle()) {
    for (const file of files) {
      if (!file.type.startsWith('image/')) continue
      try {
        const bitmap = await createImageBitmap(file)
        const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
        const canvas = el('canvas', {width: Math.round(bitmap.width * k), height: Math.round(bitmap.height * k)})
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        const src = canvas.toDataURL('image/webp', 0.85)
        const fit = Math.min(1, (this.w ?? 800) * 0.6 / this.view.k / canvas.width, (this.h ?? 600) * 0.7 / this.view.k / canvas.height)
        const [w, h] = [canvas.width * fit, canvas.height * fit]
        this.add({t: 'img', x: at[0] - w / 2, y: at[1] - h / 2, w, h, src}, true)
      } catch {
        this.toast(`Картинка «${file.name}» не открылась`)
      }
    }
  }

  download() {
    const items = this.#items()
    if (!items.length) return this.toast('На доске пока пусто')
    const b = this.#bounds(items)
    const [w, h] = [b[2] - b[0] + 80, b[3] - b[1] + 80]
    const k = Math.min(2, 6000 / Math.max(w, h))
    const canvas = el('canvas', {width: Math.ceil(w * k), height: Math.ceil(h * k)})
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.setTransform(k, 0, 0, k, (40 - b[0]) * k, (40 - b[1]) * k)
    for (const o of items) paint(ctx, o)
    canvas.toBlob(blob => {
      const link = el('a', {href: URL.createObjectURL(blob), download: `Mathinn ${new Date().toLocaleDateString('ru')}.png`})
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    })
  }

  // ---------- Мышь, перо, пальцы ----------

  #hitAt(x, y, r = 6 / this.view.k) {
    // Сквозь закреплённую картинку можно брать то, что под ней и на ней.
    const under = this.#items().filter(o => hit(o, x, y, r))
    return under.findLast(o => !o.lock) ?? under.at(-1)
  }

  #down(e) {
    this.#finishText?.()
    this.top.focus({preventScroll: true})
    this.top.setPointerCapture(e.pointerId)
    if (e.pointerType === 'pen') this.#penSeen = true
    if (e.pointerType === 'touch') {
      this.#touches.set(e.pointerId, e)
      if (this.#touches.size === 2) {
        // Второй палец: это жест, а не рисунок.
        this.#cancel()
        this.#action = {type: 'pinch', ...this.#pinch()}
        return
      }
    }
    if (this.#action) return
    const [x, y] = this.#world(e)
    // Пока на планшете рисуют пером, палец двигает доску, а ладонь ничего не портит.
    const pan = e.button === 1 || e.button === 2 || this.#space || this.tool === 'hand' || (this.#penSeen && e.pointerType === 'touch')
    const a = {id: e.pointerId, x, y}
    if (pan) this.#action = {...a, type: 'pan', sx: e.clientX, sy: e.clientY, view: this.view}
    else if (e.button !== 0) return
    else if (this.tool === 'pen') this.#action = {...a, type: 'pen', sent: 0, o: {id: newId(), t: 'pen', c: this.color, w: this.width, p: [x, y].map(Math.round)}}
    else if (SHAPES.includes(this.tool)) this.#action = {...a, type: 'shape', o: {id: newId(), t: this.tool, c: this.color, w: this.width, a: [x, y, x, y]}}
    else if (this.tool === 'erase') { this.#action = {...a, type: 'erase', gone: []}; this.#eraseAt(x, y) }
    else if (this.tool === 'text') {
      e.preventDefault()
      const under = this.#hitAt(x, y)
      this.#editText(under?.t === 'text' && !under.lock ? under : {t: 'text', x, y: y - this.width * 5, s: 18 + this.width * 4, c: this.color, v: ''})
    } else this.#select(e, a)
    this.#redraw(2)
  }

  #select(e, a) {
    const f = this.#selFrame()
    if (f && !f.locked) {
      const reach = (e.pointerType === 'touch' ? 24 : 13) / this.view.k
      const corner = [2, 0, 1, 3].find(i => Math.hypot(a.x - f.corners[i][0], a.y - f.corners[i][1]) < reach)
      const items = this.#selected()
      if (corner === 2) {
        this.#action = {...a, type: 'rotate', items, frame: f, turn: 0, from: Math.atan2(a.y - f.cy, a.x - f.cx)}
        return
      }
      if (corner !== undefined) {
        const [ox, oy] = f.inner[(corner + 2) % 4]
        this.#action = {...a, type: 'scale', items, ox, oy, size: Math.hypot(a.x - ox, a.y - oy) || 1}
        return
      }
    }
    const badge = this.#items().findLast(o => o.lock && Math.hypot(a.x - this.#lockSpot(o)[0], a.y - this.#lockSpot(o)[1]) < 14 / this.view.k)
    const found = badge ?? this.#hitAt(a.x, a.y)
    const under = found?.lock ? null : found
    if (under) {
      if (e.shiftKey) this.#sel.has(under.id) ? this.#sel.delete(under.id) : this.#sel.add(under.id)
      else if (!this.#sel.has(under.id)) this.#sel = new Set([under.id])
      this.#action = {...a, type: 'drag', items: this.#selected().filter(o => !o.lock)}
    } else {
      if (!e.shiftKey) this.#sel.clear()
      this.#action = {...a, type: 'marquee', x2: a.x, y2: a.y, locked: found?.id}
    }
  }

  #pinch() {
    const [p, q] = [...this.#touches.values()]
    return {cx: (p.clientX + q.clientX) / 2, cy: (p.clientY + q.clientY) / 2, d: Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY) || 1}
  }

  #eraseAt(x, y) {
    const under = this.#items().filter(o => !o.lock && hit(o, x, y, 8 / this.view.k))
    if (!under.length) return
    this.#action.gone.push(...under.map(o => [o.id, o]))
    this.store.remove(...under.map(o => o.id))
  }

  #move(e) {
    const [x, y] = this.#world(e)
    this.#tellCursor(x, y)
    const a = this.#action
    if (this.#touches.has(e.pointerId)) this.#touches.set(e.pointerId, e)
    if (!a) return
    if (a.type === 'pinch') {
      const now = this.#pinch()
      this.#setView({...this.view, x: this.view.x - (now.cx - a.cx) / this.view.k, y: this.view.y - (now.cy - a.cy) / this.view.k})
      this.#zoom({clientX: now.cx, clientY: now.cy}, now.d / a.d)
      Object.assign(a, now)
      return
    }
    if (e.pointerId !== a.id) return
    if (a.type === 'pan') this.#setView({...a.view, x: a.view.x - (e.clientX - a.sx) / a.view.k, y: a.view.y - (e.clientY - a.sy) / a.view.k})
    if (a.type === 'pen') {
      const events = e.getCoalescedEvents?.() ?? []
      for (const one of events.length ? events : [e]) {
        const [px, py] = this.#world(one).map(v => Math.round(v * 10) / 10)
        const p = a.o.p
        // Точки ближе пикселя друг к другу линию не меняют, только утяжеляют.
        if (Math.hypot(px - p[p.length - 2], py - p[p.length - 1]) * this.view.k >= 1.5) p.push(px, py)
      }
      this.#tellInk(a)
    }
    if (a.type === 'shape') {
      let [x2, y2] = [x, y]
      if (e.shiftKey) {
        const [dx, dy] = [x - a.x, y - a.y]
        if (['line', 'arrow'].includes(a.o.t)) {
          const turn = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * Math.PI / 12
          const l = Math.hypot(dx, dy)
          ;[x2, y2] = [a.x + l * Math.cos(turn), a.y + l * Math.sin(turn)]
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy))
          ;[x2, y2] = [a.x + side * (Math.sign(dx) || 1), a.y + side * (Math.sign(dy) || 1)]
        }
      }
      a.o = {...a.o, a: [a.x, a.y, x2, y2].map(v => Math.round(v * 10) / 10)}
    }
    if (a.type === 'erase') this.#eraseAt(x, y)
    if (a.type === 'drag') this.#preview(a, a.items.map(o => moved(o, x - a.x, y - a.y)))
    if (a.type === 'scale') {
      const k = Math.max(0.05, Math.hypot(x - a.ox, y - a.oy) / a.size)
      this.#preview(a, a.items.map(o => moved(o, 0, 0, k, a.ox, a.oy)))
    }
    if (a.type === 'rotate') {
      let total = a.frame.r + Math.atan2(y - a.frame.cy, x - a.frame.cx) - a.from
      // Рядом с прямым углом прилипает, с Shift идёт по 15 градусов.
      const step = e.shiftKey ? Math.PI / 12 : Math.PI / 2
      const near = Math.round(total / step) * step
      if (e.shiftKey || Math.abs(total - near) < 0.05) total = near
      a.turn = total - a.frame.r
      this.#preview(a, a.items.map(o => rotated(o, a.frame.cx, a.frame.cy, a.turn)))
    }
    if (a.type === 'marquee') Object.assign(a, {x2: x, y2: y})
    this.#redraw(2)
  }

  #preview(a, items) {
    a.now = items
    this.store.put(...items.filter(o => !this.store.get(o.id)?.lock))
  }

  #up(e, cancelled = false) {
    this.#touches.delete(e.pointerId)
    const a = this.#action
    if (!a) return
    if (a.type === 'pinch') { if (this.#touches.size === 0) this.#action = null; return }
    if (e.pointerId !== a.id) return
    if (cancelled) return this.#cancel()
    this.#action = null
    if (a.type === 'pen') this.#commit([a.o])
    if (a.type === 'shape' && Math.hypot(a.o.a[2] - a.o.a[0], a.o.a[3] - a.o.a[1]) * this.view.k > 4) this.#commit([a.o])
    if (a.type === 'erase' && a.gone.length) this.#record(a.gone, a.gone.map(([id]) => [id, undefined]))
    if (a.now) this.#record(a.items.map(o => [o.id, o]), a.now.map(o => [o.id, o]))
    if (a.locked && Math.hypot(a.x2 - a.x, a.y2 - a.y) * this.view.k < 4) this.#sel = new Set([a.locked])
    else if (a.type === 'marquee') {
      const [x1, y1, x2, y2] = [Math.min(a.x, a.x2), Math.min(a.y, a.y2), Math.max(a.x, a.x2), Math.max(a.y, a.y2)]
      for (const o of this.#items()) {
        const b = boxOf(o)
        if (!o.lock && b[0] >= x1 && b[1] >= y1 && b[2] <= x2 && b[3] <= y2) this.#sel.add(o.id)
      }
    }
    this.#redraw(2)
  }

  #cancel() {
    const a = this.#action
    this.#action = null
    if (a?.type === 'pen' && a.sent) this.send({i: {id: a.o.id, stop: 1}})
    if (a?.now) this.store.put(...a.items.filter(o => !this.store.get(o.id)?.lock))
    if (a?.gone?.length) this.#record(a.gone, a.gone.map(([id]) => [id, undefined]))
    this.#redraw(2)
  }

  // ---------- Собеседник ----------

  #tellCursor(x, y) {
    const now = performance.now()
    if (now - this.#lastCursor < 15) return
    this.#lastCursor = now
    this.send({c: [Math.round(x), Math.round(y)], on: 'board'}, undefined, true)
  }

  // Линия уходит кусочками, пока её ведут: собеседник видит движение руки.
  #tellInk(a) {
    if (a.timer) return
    a.timer = setTimeout(() => {
      a.timer = null
      if (this.#action !== a) return
      const p = a.o.p.slice(a.sent)
      if (p.length) this.send({i: {id: a.o.id, c: a.o.c, w: a.o.w, at: a.sent, p}})
      a.sent = a.o.p.length
    }, 16)
  }

  cursor(peer, x, y) {
    this.#cursors.set(peer.id, {x, y, ...peer, at: performance.now()})
    clearTimeout(this.cursorTimer)
    this.cursorTimer = setTimeout(() => this.#redraw(2), 6100)
    this.#redraw(2)
  }

  ink({id, c, w, at, p, stop}) {
    if (this.store.items.has(id)) return
    if (stop) this.#live.delete(id)
    else {
      const line = this.#live.get(id) ?? {c, w, p: []}
      for (let i = 0; i < p.length; i++) line.p[at + i] = p[i]
      if (line.p.includes(undefined)) return
      this.#live.set(id, line)
    }
    this.#redraw(2)
  }

  forget(peerId) {
    this.#cursors.delete(peerId)
    this.#people.delete(peerId)
    this.#followers.delete(peerId)
    if (this.#following === peerId) this.follow(null)
    this.#renderFollows()
    this.#live.clear()
    this.#redraw(2)
  }

  // ---------- Текст ----------

  #finishText = null
  #placeText = null

  #editAt(e) {
    const under = this.#hitAt(...this.#world(e))
    if (under?.lock) return
    if (under?.t === 'text') { this.setTool('select'); this.#editText(under) }
  }

  #editText(o) {
    const area = el('textarea', {value: o.v, spellcheck: false, ariaLabel: 'Текст на доске', maxLength: 4000})
    const keys = el('div', {className: 'symbols'}, ...SYMBOLS.map(s => el('button', {textContent: s, onpointerdown: event => {
      event.preventDefault()
      area.setRangeText(s, area.selectionStart, area.selectionEnd, 'end')
      area.oninput()
    }})))
    const box = el('div', {className: 'writing'}, area, keys)
    this.editing = o.id
    this.#placeText = () => {
      const {x, y, k} = this.view
      const [w, h] = textSize(area.value || ' ', o.s)
      box.style.left = `${(o.x - x) * k}px`
      box.style.top = `${(o.y - y) * k}px`
      Object.assign(area.style, {fontSize: `${o.s * k}px`, width: `${(w + o.s) * k}px`, height: `${h * k}px`, color: o.c})
    }
    this.#finishText = () => {
      this.#finishText = this.#placeText = null
      this.editing = null
      box.remove()
      const v = area.value.trimEnd()
      if (v && v !== o.v) this.#commit([{...o, id: o.id ?? newId(), v}])
      else if (!v && o.id) this.#drop([o.id])
      this.#redraw(3)
    }
    area.oninput = () => this.#placeText?.()
    area.onkeydown = event => {
      event.stopPropagation()
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) this.#finishText?.()
    }
    area.onblur = () => this.#finishText?.()
    this.root.append(box)
    this.#placeText()
    this.#redraw(3)
    // Холст ещё обрабатывает нажатие и забрал бы фокус обратно.
    setTimeout(() => area.focus({preventScroll: true}))
  }

  // ---------- Клавиши ----------

  /** true, если клавиша обработана */
  key(e) {
    if (e.code === 'Space') { this.#space = e.type === 'keydown'; this.#sync(); return true }
    if (e.type !== 'keydown') return false
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ') { e.shiftKey ? this.redo() : this.undo(); return true }
      if (e.code === 'KeyY') { this.redo(); return true }
      if (e.code === 'KeyA') {
        this.setTool('select')
        this.#sel = new Set(this.#items().filter(o => !o.lock).map(o => o.id))
        return true
      }
      return false
    }
    if (e.code === 'Delete' || e.code === 'Backspace') { this.#drop([...this.#sel]); this.#sel.clear(); return true }
    if (e.code === 'KeyK') { this.toggleLock(); return true }
    if (e.code === 'Escape') { this.#cancel(); this.#sel.clear(); return true }
    const tool = Object.entries(TOOLS).find(([, [key]]) => key && e.code === `Key${key}`)?.[0]
    if (tool) this.setTool(tool)
    return Boolean(tool)
  }
}
