import {table} from './db.js'
import {onBoard} from './store.js'

// Прошлые уроки этого браузера: ссылка на комнату, своё название и кто приходил.
// Сами доски лежат в IndexedDB, а здесь только лёгкий список, чтобы не читать их все ради экрана входа.

const KEY = 'mathinn-lessons'
const read = () => {
  try {
    const list = JSON.parse(localStorage.getItem(KEY))
    return Array.isArray(list) ? list.filter(l => /^\w{8}\.\w{24}$/.test(l?.room)) : []
  } catch {
    return []
  }
}
const write = list => {
  try { localStorage.setItem(KEY, JSON.stringify(list.sort((a, b) => b.at - a.at).slice(0, 300))) } catch {}
}

export const pastLessons = read
export const pastLesson = room => read().find(l => l.room === room)

/** Дополняет запись об уроке или заводит новую */
export function remember(room, patch) {
  const list = read()
  const old = list.find(l => l.room === room)
  write([{room, hash: room, title: '', people: [], at: Date.now(), ...old, ...patch}, ...list.filter(l => l !== old)])
}
export const forget = room => write(read().filter(l => l.room !== room))

export const hasWork = items => items.some(o => !o.del && (o.t === 'geo' || o.t === 'shot' || onBoard(o)))

/** Уроки, которые были до появления списка, находятся по сохранённым доскам. Один раз. */
export async function findOldLessons() {
  try {
    if (localStorage.getItem(KEY)) return false
    const found = []
    // По одной: доски с картинками тяжёлые.
    const request = (await table('boards')).openCursor()
    await new Promise((resolve, reject) => {
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const cursor = request.result
        if (!cursor) return resolve()
        const {room, at, items} = cursor.value
        if (hasWork(items)) found.push({room, hash: room, title: '', people: [], at})
        cursor.continue()
      }
    })
    const known = read()
    write([...known, ...found.filter(f => !known.some(k => k.room === f.room))])
    return found.length > 0
  } catch {
    return false
  }
}

const DAY = 86_400_000
const midnight = time => new Date(time).setHours(0, 0, 0, 0)
export function when(at) {
  const date = new Date(at)
  const time = date.toLocaleTimeString('ru', {hour: '2-digit', minute: '2-digit'})
  const days = Math.round((midnight(Date.now()) - midnight(at)) / DAY)
  if (days === 0) return `сегодня, ${time}`
  if (days === 1) return `вчера, ${time}`
  const year = date.getFullYear() === new Date().getFullYear() ? {} : {year: 'numeric'}
  return `${date.toLocaleDateString('ru', {day: 'numeric', month: 'long', ...year})}, ${time}`
}
