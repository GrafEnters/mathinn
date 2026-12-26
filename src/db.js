// Хранилище браузера: свои звуки и доски уроков.

export const done = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

let database
export async function table(name, mode = 'readonly') {
  database ??= (() => {
    const request = indexedDB.open('mathinn', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('sounds', {keyPath: 'id'})
      request.result.createObjectStore('boards', {keyPath: 'room'})
    }
    return done(request)
  })()
  return (await database).transaction(name, mode).objectStore(name)
}
