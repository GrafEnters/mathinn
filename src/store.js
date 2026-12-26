import {FIGURES, cleanParams} from './solid.js'

// Общие данные урока: объекты доски, фигура, открытый раздел. Побеждает более поздняя правка,
// поэтому неважно, в каком порядке сообщения дошли и сколько раз: у обоих получится одно и то же.

const num = (v, min = -1e6, max = 1e6) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : 0)
const color = c => (/^#[0-9a-f]{6}$/i.test(c) ? c : '#1d0c4a')
const list = (raw, max) => (Array.isArray(raw) ? raw.slice(0, max) : [])
const numbers = (raw, max) => list(raw, max).map(v => num(v))
const str = (v, max) => String(v ?? '').slice(0, max)

const PRIMITIVE = {
  f: o => ({k: 'f', d: list(o.d, 4000).map(p => numbers(p, 2000)), c: color(o.c), a: num(o.a, 0, 1), eo: o.eo ? 1 : 0}),
  l: o => ({k: 'l', d: list(o.d, 2000).map(p => numbers(p, 2000)), c: color(o.c), w: num(o.w, 0, 20), dash: o.dash ? 1 : 0, a: o.a === undefined ? 1 : num(o.a, 0, 1)}),
  o: o => ({k: 'o', x: num(o.x), y: num(o.y), r: num(o.r, 0, 40), c: color(o.c)}),
  t: o => ({k: 't', x: num(o.x), y: num(o.y), dx: num(o.dx, -1, 1), dy: num(o.dy, -1, 1), v: str(o.v, 8), c: color(o.c)})
}
const twoCorners = o => ({c: color(o.c), w: num(o.w, 1, 60), a: [0, 1, 2, 3].map(i => num(o.a?.[i]))})
const box = o => ({x: num(o.x), y: num(o.y), w: num(o.w, 1, 1e5), h: num(o.h, 1, 1e5)})

// Всё, что пришло от собеседника, собирается заново из известных полей.
const CLEAN = {
  pen: o => ({c: color(o.c), w: num(o.w, 1, 60), p: numbers(o.p, 40000)}),
  line: twoCorners, arrow: twoCorners, rect: twoCorners, oval: twoCorners, tri: twoCorners,
  text: o => ({x: num(o.x), y: num(o.y), s: num(o.s, 4, 800), c: color(o.c), v: str(o.v, 4000)}),
  img: o => (/^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/.test(o.src) ? {...box(o), src: o.src} : null),
  pic: o => ({...box(o), d: list(o.d, 3000).map(q => PRIMITIVE[q?.k]?.(q)).filter(Boolean)}),
  solid: o => {
    const type = Object.hasOwn(FIGURES, o.type) ? o.type : 'cube'
    return {
      type, params: cleanParams(type, o.params), cut: Boolean(o.cut),
      pts: list(o.pts, 3).map(q => (Number.isInteger(q?.e)
        ? {e: q.e, t: num(q.t, 0, 1)}
        : {f: num(q?.f, 0, 1e5) | 0, k: num(q?.k, 1, 1e3) | 0, u: num(q?.u, 0, 1), v: num(q?.v, 0, 1)}))
    }
  },
  turn: o => ({yaw: num(o.yaw), pitch: num(o.pitch, -1.5708, 1.5708), zoom: num(o.zoom, 0.4, 3) || 1}),
  look: o => ({faces: num(o.faces, 0, 1), plane: num(o.plane, 0, 1), section: num(o.section, 0, 1), axis: Boolean(o.axis)}),
  tab: o => ({v: o.v === 'solid' ? 'solid' : 'board'})
}

/** Лежит на доске, а не относится к фигуре или разделам */
export const onBoard = o => !['solid', 'turn', 'look', 'tab'].includes(o.t)

export function cleanObject(raw) {
  if (!raw || typeof raw !== 'object' || !/^[\w-]{1,40}$/.test(raw.id)) return null
  const base = {id: raw.id, rev: num(raw.rev, 0, 1e12), by: str(raw.by, 64), z: num(raw.z, 0, 1e13)}
  const extra = {...(num(raw.r) ? {r: num(raw.r, -7, 7)} : {}), ...(raw.lock ? {lock: 1} : {})}
  if (raw.del) return {...base, del: 1}
  if (!Object.hasOwn(CLEAN, raw.t)) return null
  const fields = CLEAN[raw.t](raw)
  return fields && {...base, t: raw.t, ...extra, ...fields}
}

const newer = (a, b) => !b || a.rev > b.rev || (a.rev === b.rev && a.by > b.by)

/** События: change (объекты, пришли ли со стороны). send(данные, id собеседника или ничего) отдаёт наружу. */
export class Store extends EventTarget {
  items = new Map()
  #clock = 0
  #outbox = new Set()
  #timer = null

  constructor(me, send) {
    super()
    this.me = me
    this.send = send
  }

  get(id) {
    const item = this.items.get(id)
    return item?.del ? undefined : item
  }

  all() {
    return [...this.items.values()].filter(o => !o.del).sort((a, b) => a.z - b.z || (a.id < b.id ? -1 : 1))
  }

  /** Своя правка. Частые правки одного объекта (перетаскивание) уходят не чаще 30 раз в секунду. */
  put(...objects) {
    const changed = objects.map(o => {
      this.#clock++
      // Та же очистка, что и у собеседника: иначе копии отличались бы мелочами.
      const item = cleanObject({...o, rev: this.#clock, by: this.me, z: o.z ?? Date.now()})
      if (!item) throw new Error(`Объект не подходит: ${o.t}`)
      this.items.set(item.id, item)
      this.#outbox.add(item.id)
      return item
    })
    this.#timer ??= setTimeout(() => this.flush(), 33)
    this.#changed(changed, false)
  }

  remove(...ids) {
    this.put(...ids.filter(id => this.get(id)).map(id => ({id, z: this.items.get(id).z, del: 1})))
  }

  flush() {
    clearTimeout(this.#timer)
    this.#timer = null
    const items = [...this.#outbox].map(id => this.items.get(id))
    this.#outbox.clear()
    this.#sendItems(items)
  }

  #sendItems(items, to) {
    // Картинки тяжёлые: режем на порции, чтобы рисование не ждало их.
    let pack = []
    let size = 0
    for (const item of items) {
      const weight = item.src?.length ?? item.p?.length * 6 ?? 200
      if (pack.length && size + weight > 200_000) { this.send({o: pack}, to); pack = []; size = 0 }
      pack.push(item)
      size += weight
    }
    if (pack.length) this.send({o: pack}, to)
  }

  merge(raws) {
    const changed = []
    for (const raw of list(raws, 20000)) {
      const item = cleanObject(raw)
      if (!item) continue
      this.#clock = Math.max(this.#clock, item.rev)
      if (!newer(item, this.items.get(item.id))) continue
      this.items.set(item.id, item)
      changed.push(item)
    }
    if (changed.length) this.#changed(changed, true)
  }

  #changed(items, remote) {
    this.dispatchEvent(new CustomEvent('change', {detail: {items, remote}}))
  }

  // При каждом новом соединении стороны сверяют оглавления и досылают друг другу недостающее.
  hello(to, again = 0) {
    this.send({d: [...this.items.values()].map(o => [o.id, o.rev, o.by]), again}, to)
  }

  answer(digest, to) {
    const known = new Map(list(digest, 20000).filter(Array.isArray).map(([id, rev, by]) => [id, {rev: num(rev, 0, 1e12), by: String(by)}]))
    this.#sendItems([...this.items.values()].filter(o => newer(o, known.get(o.id))), to)
  }
}
