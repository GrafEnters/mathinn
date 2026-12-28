import {Board} from './board.js'
import {done, table} from './db.js'
import {Figures} from './figures.js'
import {Store} from './store.js'

const $ = id => document.getElementById(id)
const finite = list => Array.isArray(list) && list.every(Number.isFinite)

/** Общее рабочее место: доска, фигуры и экран собеседника. Доска хранится в браузере по ключу комнаты. */
export class Lesson {
  tab = 'board'
  #saver = null
  #screen = false

  constructor({room, me, toast, help, send}) {
    this.room = room
    this.store = new Store(me, send)
    const live = (data, to, loose) => send(data, to, loose)
    this.board = new Board($('board'), this.store, {send: live, toast, help})
    const toBoard = pic => {
      this.open('board')
      const [x, y] = this.board.middle()
      this.board.add({...pic, x: x - pic.w / 2, y: y - pic.h / 2}, true)
    }
    const figures = on => new Figures($(on), this.store, {on, send: live, toBoard, toast, help})
    this.solid = figures('solid')
    this.flat = figures('flat')
    this.store.addEventListener('change', ({detail}) => {
      const tab = detail.remote && detail.items.find(o => o.id === 'tab' && o.t === 'tab')
      if (tab && this.tab !== 'screen') this.#show(tab.v)
      this.#saver ??= setTimeout(() => this.save(), 1500)
    })
    for (const button of $('tabs').children) button.onclick = () => this.open(button.dataset.tab)
    this.#show('board')
  }

  async load() {
    try {
      const saved = await done((await table('boards')).get(this.room))
      if (saved) this.store.merge(saved.items)
      this.solid.adopt()
      const tab = this.store.get('tab')
      if (tab) this.#show(tab.v)
      if (saved?.items.length) this.board.fit()
    } catch (error) {
      console.warn('Доска не загрузилась', error)
    }
  }

  async save() {
    clearTimeout(this.#saver)
    this.#saver = null
    try {
      await done((await table('boards', 'readwrite')).put({room: this.room, at: Date.now(), items: [...this.store.items.values()]}))
    } catch (error) {
      console.warn('Доска не сохранилась', error)
    }
  }

  /** Раздел открывается сразу у обоих. Экран — исключение: его смотрит только тот, кому показывают. */
  open(tab) {
    this.#show(tab)
    if (tab !== 'screen') this.store.put({id: 'tab', t: 'tab', v: tab})
  }

  #show(tab) {
    this.tab = tab
    for (const name of ['board', 'flat', 'solid', 'screens']) $(name).hidden = name !== (tab === 'screen' ? 'screens' : tab)
    for (const button of $('tabs').children) button.ariaSelected = String(button.dataset.tab === tab)
    this.board.setTool(this.board.tool)
    this.solid.redraw()
    this.flat.redraw()
  }

  setScreen(on) {
    if (on === this.#screen) return
    this.#screen = on
    $('tab-screen').hidden = !on
    if (on) this.#show('screen')
    else if (this.tab === 'screen') this.#show(this.store.get('tab')?.v ?? 'board')
  }

  receive(peer, data) {
    if (!data || typeof data !== 'object') return
    if (data.o) this.store.merge(data.o)
    if (data.d) {
      this.store.answer(data.d, peer.id)
      // У собеседника есть то, чего нет у нас: просим прислать.
      const missing = Array.isArray(data.d) && data.d.some(e => Array.isArray(e) && (this.store.items.get(e[0])?.rev ?? -1) < e[1])
      if (missing && !data.again) this.store.hello(peer.id, 1)
    }
    if (finite(data.c) && data.c.length === 2) (data.on === 'solid' ? this.solid : data.on === 'flat' ? this.flat : this.board).cursor(peer, ...data.c)
    if (finite(data.v) && data.v.length === 4) {
      if (data.pull) this.#show('board')
      this.board.leaderView(peer, data.v, Number(data.h) || 0, Boolean(data.pull))
    }
    if (data.f === 0 || data.f === 1) this.board.followed(peer.id, data.f === 1)
    const ink = data.i
    if (ink && /^[\w-]{1,40}$/.test(ink.id) && (ink.stop || (finite(ink.p) && ink.p.length < 5000 && ink.at >= 0 && ink.at < 40000 && /^#[0-9a-f]{6}$/i.test(ink.c) && ink.w > 0 && ink.w <= 60))) this.board.ink(ink)
  }

  key(event) {
    return this.tab !== 'screen' && this[this.tab].key(event)
  }

  paste(event) {
    if (this.tab === 'screen') return false
    const files = [...event.clipboardData?.files ?? []].filter(f => f.type.startsWith('image/'))
    const text = event.clipboardData?.getData('text/plain').trim()
    if (!files.length && !text) return false
    // Картинка встаёт туда, где работают: на доску или рядом с фигурой.
    if (files.length) this[this.tab].addImages(files)
    else {
      this.open('board')
      const [x, y] = this.board.middle()
      this.board.add({t: 'text', x: x - 150, y: y - 30, s: 30, c: this.board.color, v: text.slice(0, 4000)}, true)
    }
    return true
  }

  meet(peer) {
    this.board.meet(peer)
  }

  forget(peerId) {
    this.board.forget(peerId)
    this.solid.forget(peerId)
    this.flat.forget(peerId)
  }

  destroy() {
    this.store.flush()
    this.save()
    this.board.destroy()
    this.solid.destroy()
    this.flat.destroy()
  }
}
