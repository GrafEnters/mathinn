/** Отмена своих действий: помнит, какими были объекты до правки и после. Чужие правки не трогает. */
export class History {
  #undo = []
  #redo = []

  constructor(store) {
    this.store = store
  }

  get canUndo() { return this.#undo.length > 0 }
  get canRedo() { return this.#redo.length > 0 }

  /** Частые правки с одинаковым key (тянут точку или ползунок) складываются в один шаг. */
  commit(objects, gone = [], key = null) {
    const ids = [...new Set([...objects.map(o => o.id), ...gone])]
    const before = new Map(ids.map(id => [id, this.store.get(id)]))
    this.store.remove(...gone)
    if (objects.length) this.store.put(...objects)
    const after = new Map(ids.map(id => [id, this.store.get(id)]))
    const last = this.#undo.at(-1)
    this.#redo = []
    if (key && last?.key === key && performance.now() - last.at < 1500) {
      for (const id of ids) {
        if (!last.before.has(id)) last.before.set(id, before.get(id))
        last.after.set(id, after.get(id))
      }
      last.at = performance.now()
      return
    }
    this.#undo.push({before, after, key, at: performance.now()})
    if (this.#undo.length > 200) this.#undo.shift()
  }

  /** Жест закончен: следующая правка — уже новый шаг */
  seal() {
    const last = this.#undo.at(-1)
    if (last) last.key = null
  }

  #restore(states) {
    this.store.remove(...[...states].filter(([, o]) => !o).map(([id]) => id))
    const back = [...states.values()].filter(Boolean)
    if (back.length) this.store.put(...back)
  }

  undo() {
    const step = this.#undo.pop()
    if (!step) return false
    this.#redo.push(step)
    this.#restore(step.before)
    return true
  }

  redo() {
    const step = this.#redo.pop()
    if (!step) return false
    this.#undo.push(step)
    this.#restore(step.after)
    return true
  }
}
