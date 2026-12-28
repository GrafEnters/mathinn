import '@fontsource/dela-gothic-one/cyrillic-400.css'
import '@fontsource/dela-gothic-one/latin-400.css'
import '@fontsource-variable/golos-text'
import {AudioEngine} from './audio.js'
import {SCREEN_PRESETS} from './config.js'
import {checkNetwork, linkStats} from './diag.js'
import {cheer, colorOf, drawFace, lookAt, openMouth} from './face.js'
import {burst, icon} from './icons.js'
import {Lesson} from './lesson.js'
import {findOldLessons, forget, hasWork, pastLesson, pastLessons, remember, when} from './past.js'
import {codecOrder} from './codecs.js'
import {setTrackProfile} from './rtc.js'
import {addSound, builtinSounds, removeSound, savedSounds} from './sounds.js'

// Сетевая часть тяжёлая: грузится параллельно и не задерживает показ страницы.
const network$ = import('./mesh.js')
network$.catch(() => {})

const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

// ---------- Настройки ----------

const DEFAULTS = {
  name: '', mic: '', cam: '', out: '', noise: true, echo: true, gain: true,
  pad: 0.6, preset: 'normal', turn: null, relayOnly: false, volumes: {}
}
const settings = (() => {
  try {
    return {...DEFAULTS, ...JSON.parse(localStorage.getItem('mathinn'))}
  } catch {
    return {...DEFAULTS}
  }
})()
const save = patch => {
  Object.assign(settings, patch)
  try { localStorage.setItem('mathinn', JSON.stringify(settings)) } catch {}
}

const parseTurn = (urls, username, credential) => {
  const list = urls.split(',').map(u => u.trim()).filter(Boolean)
  if (!list.length) return null
  if (list.some(u => !/^turns?:[^\s]+$/i.test(u))) throw new Error('Адрес TURN должен начинаться с turn: или turns:')
  if (!username || !credential) throw new Error('Для TURN нужны логин и пароль')
  return {urls: list, username, credential}
}

// ---------- Комната и ссылка ----------
// Всё после # браузер не отправляет на сервер: ключ комнаты знают только те, у кого есть ссылка.

const random = length => Array.from(crypto.getRandomValues(new Uint8Array(length)), n => (n % 32).toString(32)).join('')
const newRoom = () => `${random(8)}.${random(24)}`

function readLink() {
  const [room, ...rest] = location.hash.slice(1).split('&')
  if (!/^\w{8}\.\w{24}$/.test(room)) return {}
  try {
    const packed = rest.find(p => p.startsWith('t='))?.slice(2)
    if (!packed) return {room}
    const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
    const [urls, user, pass] = JSON.parse(new TextDecoder().decode(bytes))
    return {room, turn: parseTurn(String(urls), String(user), String(pass))}
  } catch {
    return {room}
  }
}

let link = readLink()
let fresh = false // комната создана сейчас, а не открыта по ссылке
const turnServer = () => settings.turn ?? link.turn ?? null

function inviteUrl() {
  const turn = turnServer()
  const url = `${location.origin}${location.pathname}#${link.room}`
  if (!turn) return url
  const bytes = new TextEncoder().encode(JSON.stringify([turn.urls.join(','), turn.username, turn.credential]))
  return `${url}&t=${btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`
}

// ---------- Мелочи интерфейса ----------

let toastTimer
function toast(message, ms = 5000) {
  $('toast').textContent = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { $('toast').textContent = '' }, ms)
}

async function copy(value, message) {
  try {
    await navigator.clipboard.writeText(value)
    toast(message)
  } catch {
    prompt('Скопируй отсюда:', value)
  }
}

const mediaError = (error, what) => ({
  NotAllowedError: `${what}: доступ запрещён. Разреши его в значке слева от адреса страницы.`,
  NotFoundError: `${what}: устройство не найдено.`,
  NotReadableError: `${what}: устройство занято другой программой.`
})[error?.name] ?? `${what}: не получилось включить (${error?.message ?? error}).`

// ---------- Плитки ----------

const tiles = new Map() // ключ -> {root, video, ...}

function makeTile(key, {kind, self}) {
  const root = el('article', {className: `tile ${kind} ${self ? 'self' : ''}`})
  const video = el('video', {autoplay: true, playsInline: true, muted: true, hidden: true})
  const avatar = el('div', {className: 'avatar'})
  const title = el('b')
  const note = el('small')
  const controls = el('div', {className: 'controls'})
  const tile = {root, video, avatar, title, note, kind, self}
  if (!self) {
    const range = el('input', {type: 'range', min: 0, max: 2, step: 0.05, title: 'Громкость. Двойной щелчок вернёт 100%'})
    const output = el('output')
    const box = el('label', {}, range, output)
    const show = () => { output.textContent = `${Math.round(range.value * 100)}%` }
    tile.setVolume = value => { range.value = value; show() }
    tile.onVolume = () => {}
    range.oninput = () => { show(); tile.onVolume(Number(range.value)) }
    range.ondblclick = () => { range.value = 1; range.oninput() }
    tile.volumeBox = box
    tile.range = range
    controls.append(box)
  }
  const full = el('button', {title: 'На весь экран', ariaLabel: 'На весь экран'})
  full.innerHTML = '<svg><use href="#i-full"/></svg>'
  full.onclick = event => {
    event.stopPropagation()
    if (document.fullscreenElement) document.exitFullscreen()
    else if (root.requestFullscreen) root.requestFullscreen().catch(() => {})
    else video.webkitEnterFullscreen?.() // iPhone разворачивает только само видео
  }
  tile.full = full
  full.hidden = true
  controls.append(full)
  controls.ondblclick = event => event.stopPropagation()
  if (!self) {
    sizes.observe(video)
    video.onresize = shareViews
  }
  root.append(video, avatar, el('div', {className: 'who'}, title, note), controls)
  root.ondblclick = () => { if (!full.hidden) full.click() }
  tiles.set(key, tile)
  $(kind === 'screen' && !self ? 'screens' : 'stage').append(root)
  layout()
  return tile
}

function dropTile(key) {
  const tile = tiles.get(key)
  if (!tile) return
  sizes.unobserve(tile.video)
  tile.video.srcObject = null
  tile.root.remove()
  tiles.delete(key)
  layout()
  if (!tile.self) shareViews()
}

function showVideo(tile, stream) {
  if (tile.video.srcObject !== stream) tile.video.srcObject = stream
  tile.video.hidden = tile.full.hidden = !stream
  tile.root.classList.toggle('has-video', Boolean(stream))
  if (stream) tile.video.play().catch(() => {})
}

function nameTile(tile, name) {
  tile.title.textContent = tile.kind === 'screen' ? `Экран: ${name}` : name
  if (tile.range) tile.range.ariaLabel = `Громкость: ${tile.title.textContent}`
  if (tile.kind === 'screen') return
  drawFace(tile.avatar, name)
  tile.root.style.setProperty('--person', colorOf(name))
}

function mood(tile, {muted, deaf}) {
  tile.root.classList.toggle('muted', Boolean(muted))
  tile.root.classList.toggle('deaf', Boolean(deaf))
}


function layout() {
  lesson?.setScreen([...tiles.values()].some(t => t.kind === 'screen' && !t.self))
}

/** Рассказываем собеседнику, какого размера его картинки у нас, чтобы он не слал лишнего. */
let viewTimer
const sizes = new ResizeObserver(entries => {
  clearTimeout(viewTimer)
  // Вернулись на вкладку с экраном: просим картинку сразу, а не ждём конца перетаскивания.
  const back = entries.some(e => e.target.clientHeight && viewOf(e.target) === 0)
  viewTimer = setTimeout(shareViews, back ? 0 : 400)
})

function viewOf(video) {
  const entry = [...tiles].find(([, tile]) => tile.video === video)
  return entry && me.views?.[entry[0].split(':')[0]]?.[entry[1].kind]
}

function shareViews() {
  if (!mesh || document.hidden) return
  const views = {}
  for (const [key, {kind, self, video}] of tiles) {
    if (self || video.hidden) continue
    const {clientWidth: w, clientHeight: h, videoWidth, videoHeight} = video
    const ratio = videoWidth ? videoHeight / videoWidth : 9 / 16
    const fit = getComputedStyle(video).objectFit === 'cover' ? Math.max : Math.min
    const [id] = key.split(':')
    // Первый кадр нужен и скрытой вкладке, после него ноль: пока не смотрим, не слать совсем.
    const height = Math.ceil(fit(h, w * ratio) * devicePixelRatio) || (videoWidth ? 0 : 1)
    views[id] = {...views[id], [kind]: height}
  }
  if (JSON.stringify(views) !== JSON.stringify(me.views ?? {})) update({views})
}

// ---------- Звонок ----------

let engine = null
let mesh = null
let lesson = null
let me = {}
let timers = []
let wakeLock = null
let sounds = []

const processing = () => ({echo: settings.echo, noise: settings.noise, gain: settings.gain})

async function startMic() {
  try {
    const stream = await engine.setMic(settings.mic, processing())
    stream.getAudioTracks()[0].onended = () => {
      engine?.dropMic()
      setMuted(true)
      toast('Микрофон отключился. Выбери другой в настройках.')
    }
    return true
  } catch (error) {
    toast(mediaError(error, 'Микрофон'), 9000)
    return false
  }
}

function update(patch) {
  Object.assign(me, patch)
  mesh?.setState(me)
  renderMe()
}

function renderMe() {
  const button = (id, className, active, label) => {
    $(id).classList.toggle(className, active)
    $(id).ariaPressed = String(active)
    $(id).querySelector('span').textContent = label
  }
  button('b-mic', 'off', me.muted, me.muted ? 'Микрофон выкл.' : 'Микрофон')
  button('b-deaf', 'off', me.deaf, me.deaf ? 'Звук выкл.' : 'Звук')
  button('b-cam', 'on', me.cam, me.cam ? 'Камера вкл.' : 'Камера')
  button('b-screen', 'on', me.screen, me.screen ? 'Остановить' : 'Экран')
  const tile = tiles.get('me')
  if (tile) {
    nameTile(tile, me.name)
    tile.title.textContent = `${me.name} (ты)`
    mood(tile, me)
    tile.note.textContent = [me.muted && 'микрофон выключен', me.deaf && 'звук выключен'].filter(Boolean).join(', ')
  }
}

async function setMuted(muted) {
  if (!muted && !engine.micStream && !await startMic()) return
  engine.setMuted(muted)
  update({muted})
}

function setDeaf(deaf) {
  engine.setDeaf(deaf)
  update({deaf})
}

async function toggleCam() {
  const current = mesh.streams.get('cam')
  if (current) {
    mesh.unpublish('cam')
    current.getTracks().forEach(t => t.stop())
    showVideo(tiles.get('me'), null)
    return update({cam: false})
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {...(settings.cam ? {deviceId: {ideal: settings.cam}} : {}), width: {ideal: 1280}, height: {ideal: 720}, frameRate: {ideal: 30}}
    })
    const [track] = stream.getVideoTracks()
    const codecs = await codecOrder('motion')
    if (!mesh) return stream.getTracks().forEach(t => t.stop())
    setTrackProfile(track, {maxBitrate: 1_000_000, priority: 'low', codecs})
    track.onended = () => mesh?.streams.get('cam') === stream && toggleCam()
    mesh.publish('cam', stream)
    showVideo(tiles.get('me'), stream)
    update({cam: true})
  } catch (error) {
    toast(mediaError(error, 'Камера'), 9000)
  }
}

function stopScreen() {
  const stream = mesh?.streams.get('screen')
  if (!stream) return
  mesh.unpublish('screen')
  stream.getTracks().forEach(t => t.stop())
  dropTile('me:screen')
  update({screen: false})
}

async function startScreen(presetName) {
  const preset = SCREEN_PRESETS[presetName] ?? SCREEN_PRESETS.normal
  let stream
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: {height: {ideal: preset.height}, frameRate: {ideal: preset.fps}},
      audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true},
      systemAudio: 'include',
      windowAudio: 'window',
      surfaceSwitching: 'include',
      selfBrowserSurface: 'exclude'
    })
  } catch (error) {
    if (error.name !== 'NotAllowedError') toast(mediaError(error, 'Экран'))
    return
  }
  const codecs = await codecOrder(preset.hint)
  if (!mesh) return stream.getTracks().forEach(t => t.stop())
  stopScreen()
  const [video] = stream.getVideoTracks()
  const [audio] = stream.getAudioTracks()
  video.contentHint = preset.hint
  setTrackProfile(video, {
    maxBitrate: preset.bitrate,
    priority: 'low', // при нехватке канала первым уступает стрим, а не голос
    codecs,
    degradation: preset.hint === 'motion' ? 'maintain-framerate' : 'maintain-resolution'
  })
  if (audio) setTrackProfile(audio, {maxBitrate: 192_000, priority: 'medium'})
  video.onended = stopScreen
  mesh.publish('screen', stream)
  const tile = makeTile('me:screen', {kind: 'screen', self: true})
  nameTile(tile, me.name)
  tile.avatar.textContent = 'Твой экран виден'
  tile.note.textContent = audio ? 'со звуком' : 'без звука'
  update({screen: true})
}

// Громкость запоминается по имени друга: идентификаторы каждый раз новые.
function bindVolume(tile, peer, kind) {
  const audioKey = `${peer.id}:${kind}`
  const saveKey = `${kind}:${peer.state.name}`
  const value = settings.volumes[saveKey] ?? 1
  tile.setVolume(value)
  tile.onVolume = next => {
    engine.setVolume(audioKey, next)
    save({volumes: {...settings.volumes, [saveKey]: next}})
  }
  return value
}

function renderPeer(peer) {
  const {state} = peer
  const tile = tiles.get(peer.id)
  if (!tile) return
  nameTile(tile, state.name)
  mood(tile, state)
  showVideo(tile, state.cam ? peer.cam ?? null : null)
  const flags = [state.muted && 'микрофон выключен', state.deaf && 'не слышит'].filter(Boolean).join(', ')
  tile.note.textContent = flags || (peer.info ? `${peer.info.relay ? 'через TURN, ' : ''}${peer.info.ping ?? '…'} мс` : 'соединяемся')

  const key = `${peer.id}:screen`
  if (state.screen && peer.screen) {
    let screen = tiles.get(key)
    if (!screen) {
      screen = makeTile(key, {kind: 'screen'})
      engine.attach(key, peer.screen, bindVolume(screen, peer, 'screen'))
      screen.volumeBox.hidden = !peer.screen.getAudioTracks().length
      nameTile(screen, state.name)
    } else if (screen.video.srcObject !== peer.screen) {
      engine.attach(key, peer.screen, Number(screen.range.value))
      screen.volumeBox.hidden = !peer.screen.getAudioTracks().length
    }
    showVideo(screen, peer.screen)
    screen.note.textContent = peer.info?.video ?? ''
  } else {
    if (!state.screen) peer.screen = null
    engine.detach(key)
    dropTile(key)
  }
}

function renderStatus() {
  const count = mesh?.peers.size ?? 0
  $('status').textContent = count ? count === 1 ? 'Урок идёт' : `На уроке: ${count + 1}` : 'Ждём второго'
  $('status').classList.toggle('ok', count > 0)
}

function listen() {
  const on = (type, handler) => mesh.addEventListener(type, event => handler(event.detail))
  on('join', ({peer}) => {
    const tile = makeTile(peer.id, {kind: 'cam'})
    bindVolume(tile, peer, 'mic')
    renderPeer(peer)
    renderStatus()
    $('invite').classList.add('calm')
    engine.chime(true)
    setTimeout(measure, 1000)
    note(`${peer.state.name} на уроке`)
    // Список помнит, с кем был урок: по имени его проще узнать, чем по дате.
    const people = pastLesson(link.room)?.people ?? []
    remember(link.room, {people: [peer.state.name, ...people.filter(n => n !== peer.state.name)].slice(0, 4)})
  })
  const person = peer => ({id: peer.id, name: peer.state.name, color: colorOf(peer.state.name)})
  on('state', ({peer}) => {
    renderPeer(peer)
    lesson?.meet(person(peer))
  })
  on('stream', ({peer, kind, stream}) => {
    if (kind === 'mic') engine.attach(`${peer.id}:mic`, stream, Number(tiles.get(peer.id)?.range.value ?? 1))
    else peer[kind] = stream
    renderPeer(peer)
  })
  on('ready', ({peer}) => {
    lesson?.store.hello(peer.id)
    lesson?.meet(person(peer))
  })
  on('sync', ({peer, data}) => lesson?.receive(person(peer), data))
  on('leave', ({peer}) => {
    lesson?.forget(peer.id)
    for (const kind of ['mic', 'screen']) engine.detach(`${peer.id}:${kind}`)
    dropTile(`${peer.id}:screen`)
    dropTile(peer.id)
    renderStatus()
    engine.chime(false)
    note(`${peer.state.name} больше не на уроке`)
  })
  on('chat', ({peer, text}) => {
    message(peer.state.name, text)
    if ($('call').classList.contains('no-side')) {
      const button = $('b-side')
      button.dataset.unread = Number(button.dataset.unread ?? 0) + 1
    }
  })
  on('sound', ({peer, name}) => {
    const tile = tiles.get(peer.id)
    if (tile) { burst(tile.root, name); cheer(tile.avatar) }
  })
  on('fail', ({turn}) => {
    if (mesh.peers.size) return
    toast(turn
      ? 'Собеседник найден, но соединение не проходит даже через TURN. Проверь его адрес, логин и пароль.'
      : 'Собеседник найден, но прямое соединение не проходит. Попробуйте оба выключить VPN. Если не поможет, нужен TURN: он в экспериментальных функциях.', 20_000)
  })
}

function meters() {
  if (document.hidden) return
  const speaking = (key, tile, active) => {
    const level = active ? engine.level(key) : 0
    openMouth(tile.avatar, level)
    if (level > 0.012) tile.loudAt = performance.now()
    tile.root.classList.toggle('speaking', performance.now() - (tile.loudAt ?? -1e4) < 350)
  }
  if (tiles.has('me')) speaking('me', tiles.get('me'), !me.muted)
  for (const peer of mesh.peers.values()) {
    const tile = tiles.get(peer.id)
    if (tile) speaking(`${peer.id}:mic`, tile, !peer.state.muted)
  }
}

async function measure() {
  if (document.hidden) return
  for (const peer of [...mesh?.peers.values() ?? []]) {
    const pc = mesh?.connection(peer)
    if (!pc || pc.connectionState === 'closed') continue
    try {
      // При переходе на запасное соединение счётчики начинаются заново.
      const {next, ...info} = await linkStats(pc, peer.measured === pc ? peer.counters : {})
      if (!mesh?.peers.has(peer.id)) continue
      Object.assign(peer, {counters: next, measured: pc, info})
      renderPeer(peer)
    } catch {
      // Соединение закрылось во время замера.
    }
  }
  if ($('link').open) renderLinks()
}

async function enter(event) {
  event.preventDefault()
  if (mesh || engine) return
  const name = $('name').value.trim()
  if (!name) return
  const fail = message => { $('lobby-error').textContent = message }
  fail('')
  if (!globalThis.RTCPeerConnection || !navigator.mediaDevices) {
    return fail('Браузер не даёт доступ к микрофону. Открой страницу по https в свежем Chrome, Edge, Firefox или Safari.')
  }
  $('enter').disabled = true
  try {
    save({name})
    link = readLink()
    fresh = !link.room
    if (fresh) {
      link.room = newRoom()
      history.replaceState(null, '', `#${link.room}`)
    }
    engine = new AudioEngine()
    engine.onquality = () => mesh?.retune()
    await engine.load()
    await engine.ctx.resume()
    if (settings.out) await engine.setOutput(settings.out).catch(() => {})
    engine.setPadVolume(settings.pad)
    const hasMic = await startMic()
    engine.setMuted(!hasMic)
    me = {name, muted: !hasMic, deaf: false, cam: false, screen: false, watching: true}

    const {Mesh} = await network$
    // Доска хранится на этом компьютере: с той же ссылкой урок продолжается с того же места.
    $('lobby').hidden = true
    $('call').hidden = false
    $('call').classList.toggle('no-side', matchMedia('(max-width: 860px), (max-height: 500px)').matches)
    $('invite').classList.remove('calm')
    lesson = new Lesson({room: link.room, me: name + random(6), toast, help: () => $('keys').showModal(), send: (data, to, loose) => mesh?.sync(data, to, loose)})
    await lesson.load()
    const debug = new URLSearchParams(location.search)
    mesh = new Mesh({room: link.room, state: me, turn: turnServer(), relayOnly: settings.relayOnly, only: debug.get('net')})
    if (debug.has('debug')) Object.assign(window, {mathinn: {mesh, engine, lesson}})
    remember(link.room, {at: Date.now(), hash: location.hash.slice(1) || link.room})
    listen()
    mesh.publish('mic', engine.out.stream)
    makeTile('me', {kind: 'cam', self: true})
    renderMe()
    renderStatus()
    note('Отправь ученику приглашение. Ссылка одна на все уроки: доска сохранится.')
    renderPads()
    loadSounds()
    timers = [setInterval(meters, 60), setInterval(measure, 3000), setInterval(() => mesh?.adapt(), 1000)]
    keepAwake()
  } catch (error) {
    console.error(error)
    await leave()
    fail(`Не получилось войти: ${error.message}`)
  } finally {
    $('enter').disabled = false
  }
}

async function loadSounds() {
  const current = engine
  const builtin = await builtinSounds(current.ctx)
  if (engine !== current) return
  sounds = [...builtin, ...sounds.filter(s => s.custom)]
  renderPads()
  try {
    const saved = await savedSounds(current.ctx)
    if (engine !== current) return
    sounds.push(...saved.filter(s => !sounds.some(known => known.id === s.id)))
    renderPads()
  } catch {
    toast('Свои звуки не загрузились: браузер не дал доступ к хранилищу.')
  }
}

async function keepAwake() {
  if (mesh && document.visibilityState === 'visible') {
    wakeLock = await navigator.wakeLock?.request('screen').catch(() => null)
  }
}

/** Урок создали, но никого не звали и ничего не начертили: в списке он только мешал бы */
function dropEmpty() {
  if (fresh && lesson && !$('invite').classList.contains('calm') && !hasWork(lesson.store.all())) forget(link.room)
}

async function leave() {
  dropEmpty()
  timers.forEach(clearInterval)
  timers = []
  for (const kind of ['cam', 'screen']) mesh?.streams.get(kind)?.getTracks().forEach(t => t.stop())
  const [oldMesh, oldEngine] = [mesh, engine]
  lesson?.destroy()
  mesh = engine = lesson = null
  sounds = []
  wakeLock?.release().catch(() => {})
  wakeLock = null
  for (const key of [...tiles.keys()]) dropTile(key)
  $('messages').replaceChildren()
  delete $('b-side').dataset.unread
  $('call').hidden = true
  $('lobby').hidden = false
  renderLobby()
  await Promise.allSettled([oldMesh?.leave(), oldEngine?.close()])
}

function renderMyFace() {
  const name = $('name').value.trim() || 'маффин'
  drawFace($('my-face'), name)
  $('lobby').style.setProperty('--person', colorOf(name))
}

function renderLobby() {
  link = readLink()
  $('name').value ||= settings.name
  renderMyFace()
  $('enter').textContent = link.room ? 'Войти на урок' : 'Создать урок'
  const known = link.room && pastLesson(link.room)
  $('lobby-text').textContent = known
    ? `${titleOf(known)}. Войди, и урок продолжится с того же места.`
    : link.room
      ? 'Тебя ждут на уроке. Войди, и браузер попросит доступ к микрофону.'
      : 'Уроки математики один на один. Создай комнату и отправь ученику ссылку.'
  renderPast()
}

// ---------- Прошлые уроки ----------

const titleOf = past => past.title || past.people.join(', ') || 'Урок без названия'

function renderPast() {
  const list = pastLessons()
  $('past').hidden = Boolean(link.room) || !list.length
  $('all-lessons').hidden = !link.room || !list.length
  $('past-list').replaceChildren(...list.map(pastRow))
}

function pastRow(past) {
  const row = el('li')
  const show = () => {
    const open = el('button', {type: 'button', className: 'open', title: 'Войти на этот урок'}, el('b', {textContent: titleOf(past)}), el('small', {textContent: when(past.at)}))
    open.onclick = () => {
      if ($('enter').disabled || !$('join').reportValidity()) return
      // «Назад» в браузере вернёт к списку.
      history.pushState(null, '', `#${past.hash}`)
      $('join').requestSubmit()
    }
    const rename = el('button', {type: 'button', className: 'rename', title: 'Подписать', ariaLabel: `Подписать: ${titleOf(past)}`})
    rename.innerHTML = '<svg><use href="#i-pen"/></svg>'
    rename.onclick = edit
    row.replaceChildren(open, rename)
    return rename
  }
  const edit = () => {
    const input = el('input', {value: past.title, maxLength: 60, placeholder: past.people.join(', ') || 'Например, Петя, 8 класс', ariaLabel: 'Название урока'})
    const store = () => {
      past.title = input.value.trim()
      if (pastLesson(past.room)) remember(past.room, {title: past.title})
    }
    const finish = () => { store(); show().focus() }
    input.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); finish() }
      if (event.key === 'Escape') {
        input.onchange = null // исчезая, поле иначе сохранило бы отменённое
        show().focus()
      }
    }
    // Ткнули мимо — название всё равно сохранится.
    input.onchange = store
    const ready = el('button', {type: 'button', className: 'primary', textContent: 'Готово'})
    ready.onclick = finish
    const remove = el('button', {type: 'button', className: 'plain', textContent: 'Убрать из списка'})
    remove.onclick = () => {
      if (!confirm(`Убрать «${titleOf(past)}» из списка? Вернуться на этот урок можно будет только по ссылке-приглашению.`)) return
      forget(past.room)
      renderPast()
    }
    row.replaceChildren(el('div', {className: 'naming'}, input, ready, remove))
    input.focus()
  }
  show()
  return row
}

// ---------- Чат ----------

function push(node) {
  const box = $('messages')
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60
  box.append(node)
  while (box.children.length > 500) box.firstChild.remove()
  if (atEnd) box.scrollTop = box.scrollHeight
}

const note = text => push(el('p', {className: 'note', textContent: text}))

function message(name, text, self = false) {
  const node = el('p', {className: self ? 'said self' : 'said'}, el('b', {textContent: self ? 'Ты' : name}))
  node.style.setProperty('--person', colorOf(name))
  for (const part of text.split(/(https?:\/\/[^\s<>"]+)/)) {
    node.append(/^https?:\/\//.test(part) ? el('a', {href: part, textContent: part, target: '_blank', rel: 'noopener noreferrer'}) : part)
  }
  push(node)
}

// ---------- Саундпад ----------

function playSound(sound, pad) {
  if (!engine) return
  pad.plays = (pad.plays ?? 0) + 1
  pad.classList.add('playing')
  engine.play(sound.buffer, () => {
    if (--pad.plays === 0) pad.classList.remove('playing')
  })
  mesh.sound(sound.name)
  burst(tiles.get('me').root, sound.name)
  cheer(tiles.get('me').avatar)
}

const addPad = el('div', {className: 'pad add'}, el('button', {textContent: '+', title: 'Добавить свой звук', ariaLabel: 'Добавить свой звук'}))
addPad.firstChild.onclick = () => $('sound-file').click()

function renderPads() {
  $('pads').replaceChildren(...sounds.map((sound, index) => {
    const pad = el('div', {className: 'pad'})
    const button = el('button', {title: sound.name, ariaLabel: sound.name}, icon(sound.name))
    if (sound.custom) button.append(el('span', {textContent: sound.name}))
    button.onclick = () => playSound(sound, pad)
    pad.append(button)
    if (index < 9) pad.append(el('kbd', {textContent: index + 1}))
    if (sound.custom) {
      const remove = el('button', {className: 'remove', textContent: '×', title: 'Удалить', ariaLabel: `Удалить «${sound.name}»`})
      remove.onclick = async () => {
        if (!confirm(`Удалить звук «${sound.name}»?`)) return
        await removeSound(sound.id)
        sounds = sounds.filter(s => s !== sound)
        renderPads()
      }
      pad.append(remove)
    }
    return pad
  }), addPad)
}

async function addFiles(files) {
  for (const file of files) {
    if (!engine) return
    try {
      sounds.push(await addSound(engine.ctx, file))
      renderPads()
    } catch (error) {
      toast(`«${file.name}» не добавлен: ${error.message}`)
    }
  }
}

// ---------- Настройки: окно ----------

async function fillDevices() {
  const devices = await navigator.mediaDevices?.enumerateDevices().catch(() => []) ?? []
  const fill = (id, kind, current) => {
    const list = devices.filter(d => d.kind === kind && d.deviceId && d.deviceId !== 'default')
    $(id).replaceChildren(
      el('option', {value: '', textContent: 'По умолчанию'}),
      ...list.map((d, i) => el('option', {value: d.deviceId, textContent: d.label || `Устройство ${i + 1}`}))
    )
    $(id).value = list.some(d => d.deviceId === current) ? current : ''
  }
  fill('s-mic', 'audioinput', settings.mic)
  fill('s-cam', 'videoinput', settings.cam)
  fill('s-out', 'audiooutput', settings.out)
  $('s-out-box').hidden = !('setSinkId' in AudioContext.prototype)
}

async function openSettings() {
  await fillDevices()
  for (const key of ['echo', 'gain']) $(`s-${key}`).checked = settings[key]
  $('s-noise').value = settings.noise === 'ai' ? 'ai' : settings.noise ? 'browser' : 'off'
  $('s-turn').value = settings.turn?.urls.join(', ') ?? ''
  $('s-user').value = settings.turn?.username ?? ''
  $('s-pass').value = settings.turn?.credential ?? ''
  $('s-relay').checked = settings.relayOnly
  $('s-more').open = false
  $('s-error').textContent = ''
}

async function saveSettings(event) {
  let turn
  try {
    turn = parseTurn($('s-turn').value, $('s-user').value.trim(), $('s-pass').value)
    if ($('s-relay').checked && !turn && !link.turn) throw new Error('Чтобы соединяться только через TURN, укажи его адрес')
  } catch (error) {
    event.preventDefault()
    $('s-more').open = true
    $('s-error').textContent = error.message
    return
  }
  const before = {...settings}
  save({
    turn,
    mic: $('s-mic').value, cam: $('s-cam').value, out: $('s-out').value,
    noise: {ai: 'ai', browser: true, off: false}[$('s-noise').value], echo: $('s-echo').checked, gain: $('s-gain').checked,
    relayOnly: $('s-relay').checked
  })
  if (!engine) return
  if (engine.micStream && ['mic', 'noise', 'echo', 'gain'].some(k => before[k] !== settings[k]) && !await startMic()) setMuted(true)
  if (before.out !== settings.out) await engine.setOutput(settings.out).catch(e => toast(mediaError(e, 'Вывод звука')))
  if (before.cam !== settings.cam && me.cam) {
    await toggleCam()
    await toggleCam()
  }
}

// ---------- Проверка связи: окно ----------

let network = null

const peerLines = peer => {
  const {info} = peer
  if (!info) return ['соединяемся']
  return [
    `${info.relay ? 'через TURN' : 'напрямую'} (${info.protocol.toUpperCase()}), пинг ${info.ping ?? '?'} мс, потери ${info.loss.toFixed(1)}%`,
    `приём ${info.down.toFixed(2)} Мбит/с, отправка ${info.up.toFixed(2)} Мбит/с`,
    `${info.audioPackets ? 'звук приходит' : 'звук не приходит'}${info.video ? `, видео ${info.video}` : ''}`,
    `нашлись через: ${[...peer.links.keys()].join(', ')}`
  ]
}

function renderLinks() {
  const peers = [...mesh?.peers.values() ?? []]
  $('peers-report').replaceChildren(...(peers.length
    ? peers.map(peer => el('div', {className: 'peer'}, el('b', {textContent: peer.state.name}), ...peerLines(peer).map(t => el('small', {textContent: t}))))
    : [el('p', {textContent: mesh ? 'Пока никто не подключился.' : 'Соединение с собеседником покажем во время урока. Главный ответ даёт только пробный звонок.'})]))
}

const networkRows = n => [
  ['Посредники Nostr', `${n.nostr[0]} из ${n.nostr[1]}`],
  ['Посредники MQTT', `${n.mqtt[0]} из ${n.mqtt[1]}`],
  ['Прямой трафик (UDP)', n.udp ? 'проходит' : 'не проходит'],
  ['NAT', !n.udp ? 'неизвестно' : n.strict ? 'строгий' : 'обычный'],
  ...(n.relay == null ? [] : [['TURN', n.relay ? 'работает' : 'не отвечает']])
]

function verdict(n) {
  if (!n.nostr[0] && !n.mqtt[0]) return 'Посредники недоступны: вы не найдёте друг друга. Попробуй другую сеть.'
  if (n.relay) return 'Всё готово. Если прямое соединение не пройдёт, урок пойдёт через TURN.'
  if (!n.udp) return 'Прямые соединения здесь заблокированы. Нужен TURN, лучше на порту 443.'
  if (n.strict) return 'Прямое соединение получится не с каждым. Иногда понадобится TURN.'
  return 'С этой стороны всё в порядке. Проверку должен пройти и собеседник.'
}

async function runCheck() {
  $('check').disabled = true
  $('verdict').textContent = 'Проверяем, до 10 секунд…'
  try {
    network = await checkNetwork(turnServer())
    $('net-report').replaceChildren(...networkRows(network).flatMap(([k, v]) => [el('dt', {textContent: k}), el('dd', {textContent: v})]))
    $('verdict').textContent = verdict(network)
  } catch (error) {
    $('verdict').textContent = `Проверка не удалась: ${error.message}`
  } finally {
    $('check').disabled = false
  }
}

const reportText = () => [
  `Mathinn, проверка связи, ${new Date().toLocaleString('ru')}`,
  navigator.userAgent,
  ...(network ? [...networkRows(network).map(r => r.join(': ')), verdict(network)] : ['Проверка этого компьютера не запускалась']),
  ...[...mesh?.peers.values() ?? []].flatMap(peer => [`${peer.state.name}:`, ...peerLines(peer).map(l => `  ${l}`)])
].join('\n')

// ---------- События ----------

$('join').onsubmit = enter
$('name').oninput = event => {
  renderMyFace()
  // Лицо на входе проговаривает набираемые буквы.
  const face = $('my-face')
  openMouth(face, event.data ? 0.04 + Math.random() * 0.1 : 0)
  clearTimeout(face.timer)
  face.timer = setTimeout(() => openMouth(face, 0), 140)
}
$('lobby').onpointermove = event => {
  const box = $('my-face').getBoundingClientRect()
  const dx = event.clientX - box.x - box.width / 2
  const dy = event.clientY - box.y - box.height / 2
  const far = Math.max(120, Math.hypot(dx, dy))
  lookAt($('my-face'), dx / far, dy / far)
}
$('b-leave').onclick = leave
$('all-lessons').onclick = () => { history.pushState(null, '', location.pathname + location.search); renderLobby() }
// Логотип ведёт на чистую страницу. Кнопка «Назад» в браузере вернёт прежнюю комнату.
$('home').onclick = () => {
  history.pushState(null, '', location.pathname + location.search)
  leave()
}
// Телефоны показывать экран не умеют: кнопка только занимала бы место.
$('b-screen').hidden = !navigator.mediaDevices?.getDisplayMedia
$('b-mic').onclick = () => setMuted(!me.muted)
$('b-deaf').onclick = () => setDeaf(!me.deaf)
$('b-cam').onclick = async () => {
  $('b-cam').disabled = true
  await toggleCam()
  $('b-cam').disabled = false
}
$('b-screen').onclick = () => {
  if (me.screen) return stopScreen()
  if (!navigator.mediaDevices.getDisplayMedia) return toast('Этот браузер не умеет показывать экран. Нужен компьютер.')
  $('screen').showModal()
}
$('b-side').onclick = () => {
  $('call').classList.toggle('no-side')
  delete $('b-side').dataset.unread
}
$('invite').onclick = () => {
  $('invite').classList.add('calm')
  copy(inviteUrl(), 'Приглашение скопировано. Отправляй его только своим: по ссылке войдёт любой.')
}

$('presets').replaceChildren(...Object.entries(SCREEN_PRESETS).map(([key, preset]) =>
  el('label', {className: 'check'}, el('input', {type: 'radio', name: 'preset', value: key, checked: key === settings.preset}), preset.label)))
$('screen').querySelector('form').onsubmit = event => {
  if (event.submitter?.value !== 'ok') return
  const preset = $('presets').querySelector(':checked')?.value ?? 'normal'
  save({preset})
  startScreen(preset)
}

$('chat').onsubmit = event => {
  event.preventDefault()
  const text = $('message').value.trim()
  if (!text) return
  mesh.chat(text)
  message(me.name, text, true)
  $('messages').scrollTop = $('messages').scrollHeight
  $('message').value = ''
}

$('stop').onclick = () => engine.stopSounds()
$('sound-file').onchange = async event => {
  const files = [...event.target.files]
  event.target.value = ''
  await addFiles(files)
}
$('pads-box').ondragover = event => event.preventDefault()
$('pads-box').ondrop = event => {
  event.preventDefault()
  addFiles([...event.dataTransfer.files])
}
$('pad-volume').value = settings.pad
$('pad-volume').oninput = event => {
  save({pad: Number(event.target.value)})
  engine?.setPadVolume(settings.pad)
}

for (const button of document.querySelectorAll('[data-open]')) {
  button.onclick = async () => {
    const dialog = $(button.dataset.open)
    if (dialog.open) return
    if (dialog.id === 'settings') await openSettings()
    if (dialog.id === 'link') renderLinks()
    if (!dialog.open) dialog.showModal()
    if (dialog.id === 'link' && !network) runCheck()
  }
}
document.querySelector('[data-close]').onclick = () => $('link').close()
$('s-save').onclick = saveSettings
$('check').onclick = runCheck
$('copy-report').onclick = () => copy(reportText(), 'Отчёт скопирован. IP-адресов в нём нет.')

const typing = event => document.querySelector('dialog[open]') || event.target.closest?.('input:not([type=range], [type=checkbox]), select, textarea')
  || (event.code === 'Space' && event.target.closest?.('button, input, summary'))

addEventListener('keyup', event => { if (event.code === 'Space') lesson?.key(event) })
addEventListener('paste', event => { if (lesson && !typing(event) && lesson.paste(event)) event.preventDefault() })
addEventListener('keydown', event => {
  if (!mesh || typing(event)) return
  if (event.code === 'Slash' && !event.ctrlKey && !event.metaKey) { $('keys').showModal(); return event.preventDefault() }
  if (lesson.key(event)) return event.preventDefault()
  if (event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
  if (event.code === 'KeyM') setMuted(!me.muted)
  else if (event.code === 'KeyD') setDeaf(!me.deaf)
  else if (/^Digit[1-9]$/.test(event.code)) {
    const index = Number(event.code.at(-1)) - 1
    if (sounds[index]) playSound(sounds[index], $('pads').children[index])
  }
})
addEventListener('hashchange', async () => {
  if (mesh && readLink().room !== link.room) await leave()
  else if (!mesh) renderLobby()
})
let hiddenTimer
document.addEventListener('visibilitychange', () => {
  keepAwake()
  // Вкладку свернули или закрыла игра: просим друзей не слать видео, пока его никто не видит.
  clearTimeout(hiddenTimer)
  if (!mesh) return
  if (document.hidden) hiddenTimer = setTimeout(() => mesh && update({watching: false}), 4000)
  else if (!me.watching) update({watching: true})
})
navigator.mediaDevices?.addEventListener?.('devicechange', () => $('settings').open && fillDevices())
addEventListener('pagehide', () => { dropEmpty(); lesson?.save(); mesh?.leave() })
addEventListener('beforeunload', event => { if (mesh?.peers.size) event.preventDefault() })

renderLobby()
findOldLessons().then(found => found && !mesh && renderPast())
