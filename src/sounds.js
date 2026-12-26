import {done, table} from './db.js'
import {BUILTIN} from './icons.js'

const files = import.meta.glob('./sounds/*.mp3', {eager: true, query: '?url', import: 'default'})

export async function builtinSounds(ctx) {
  const loaded = await Promise.allSettled(Object.entries(BUILTIN).map(async ([name, file]) => {
    const response = await fetch(files[`./sounds/${file}.mp3`])
    if (!response.ok) throw new Error(response.status)
    return {id: `builtin:${file}`, name, buffer: await ctx.decodeAudioData(await response.arrayBuffer())}
  }))
  return loaded.filter(r => r.status === 'fulfilled').map(r => r.value)
}

// Свои файлы лежат в IndexedDB этого браузера.
export async function savedSounds(ctx) {
  const rows = await done((await table('sounds')).getAll())
  rows.sort((a, b) => a.added - b.added)
  const sounds = []
  for (const row of rows) {
    try {
      sounds.push({id: row.id, name: row.name, custom: true, buffer: await ctx.decodeAudioData(await row.file.arrayBuffer())})
    } catch {
      // Файл больше не читается: пропускаем его, остальные звуки работают.
    }
  }
  return sounds
}

export async function addSound(ctx, file) {
  if (file.size > 20 * 1024 * 1024) throw new Error('файл больше 20 МБ')
  let buffer
  try {
    buffer = await ctx.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error('браузер не понимает этот формат')
  }
  const sound = {id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, '').slice(0, 40)}
  await done((await table('sounds', 'readwrite')).put({...sound, file, added: Date.now()}))
  return {...sound, custom: true, buffer}
}

export async function removeSound(id) {
  await done((await table('sounds', 'readwrite')).delete(id))
}
