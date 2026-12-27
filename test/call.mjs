// Живой урок между двумя браузерами через настоящих публичных посредников.
// npm run build && npm run test:call  обе сети сразу
// NET=mqtt npm run test:call                только одна сеть
// SITE=https://адрес/ npm run test:call        опубликованная страница
// VOICE=речь.wav npm run test:call           вместо писка в микрофоне запись речи
// TURN=turn:адрес,логин,пароль npm run test:call   только через ретранслятор
import {mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4179)
const OUT = `test/out/${process.env.NET ?? 'all'}${process.env.TURN ? '-turn' : ''}`
await mkdir(OUT, {recursive: true})
const server = process.env.SITE ? null : await preview({preview: {port, strictPort: true}})
const query = `?debug${process.env.NET ? `&net=${process.env.NET}` : ''}`
const base = `${process.env.SITE ?? `http://localhost:${port}/`}${query}`
const launch = () => chromium.launch({
  channel: process.env.CHANNEL ?? 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--auto-select-desktop-capture-source=Entire screen', '--autoplay-policy=no-user-gesture-required', '--mute-audio', ...(process.env.VOICE ? [`--use-file-for-fake-audio-capture=${resolve(process.env.VOICE)}`] : [])]
})
const browsers = [await launch(), await launch()]
let failed = 0
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`)
  if (!ok) failed++
}
const until = async (page, fn, arg, timeout = 45_000) => {
  try { await page.waitForFunction(fn, arg, {timeout, polling: 200}); return true } catch { return false }
}

const open = async (browser, name, url, viewport = {width: 1280, height: 800}) => {
  const context = await browser.newContext({viewport, permissions: ['microphone', 'camera']})
  const page = await context.newPage()
  page.on('pageerror', e => { console.log(`[${name}] ошибка страницы:`, e.message); failed++ })
  page.on('console', m => ['error', 'warning'].includes(m.type()) && console.log(`[${name}]`, m.text().slice(0, 200)))
  await page.goto(url)
  if (process.env.TURN) {
    const [url, user, pass] = process.env.TURN.split(',')
    await page.click('[data-open=settings]')
    await page.click('#s-more summary')
    // Второму участнику адрес должен прийти из приглашения.
    if (name === 'Аня') {
      await page.fill('#s-turn', url)
      await page.fill('#s-user', user)
      await page.fill('#s-pass', pass)
    }
    await page.check('#s-relay')
    await page.click('#s-save')
  }
  await page.fill('#name', name)
  return page
}

try {
  const a = await open(browsers[0], 'Аня', base)
  await a.screenshot({path: `${OUT}/lobby.png`})
  await a.click('#enter')
  await a.waitForSelector('#call:not([hidden])')
  await a.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text } })
  const calm = () => document.querySelector('#invite').classList.contains('calm')
  check('в новой комнате приглашение яркое', !await a.evaluate(calm))
  await a.click('#invite')
  check('после нажатия приглушённое', await a.evaluate(calm))
  const hash = new URL(await a.evaluate(() => window.copied)).hash
  const b = await open(browsers[1], 'Боря', base + hash)
  check('по ссылке кнопка «Войти»', await b.textContent('#enter') === 'Войти на урок')
  const started = Date.now()
  await b.click('#enter')

  const joined = await Promise.all([a, b].map(p => until(p, () => globalThis.mathinn?.mesh.peers.size === 1)))
  check('нашли друг друга', joined.every(Boolean), `${((Date.now() - started) / 1000).toFixed(1)} с`)
  if (!joined.every(Boolean)) throw new Error('дальше проверять нечего')
  for (const [page, name] of [[a, 'Аня'], [b, 'Боря']]) {
    check(`${name} слышит голос`, await until(page, () => {
      const {mesh, engine} = mathinn
      return [...mesh.peers.keys()].some(id => engine.level(`${id}:mic`) > 0.001)
    }))
  }

  if (process.env.TURN) {
    check('идёт через TURN', await until(b, () => /через TURN/.test(document.querySelector('.tile:not(.self) small').textContent), null, 10_000))
  }
  await a.fill('#message', '<img src=x onerror=alert(1)> https://example.com')
  await a.press('#message', 'Enter')
  check('чат доходит', await until(b, () => document.querySelector('#messages a')?.href === 'https://example.com/'))
  check('HTML из чата не исполняется', await b.locator('#messages img').count() === 0)

  // Саундпад должен быть слышен другу даже при выключенном микрофоне.
  await a.keyboard.press('Escape')
  await a.evaluate(() => document.activeElement.blur())
  await a.keyboard.press('m')
  check('видно выключенный микрофон', await until(b, () => /микрофон выключен/.test(document.querySelector('.tile:not(.self) small').textContent)))
  await b.waitForTimeout(700)
  const level = () => { const {mesh, engine} = mathinn; return engine.level(`${[...mesh.peers.keys()][0]}:mic`) }
  const silence = await b.evaluate(level)
  check('при выключенном микрофоне тихо', silence < 0.003, silence.toFixed(5))
  await a.keyboard.press('1')
  check('саундпад слышен другу', await until(b, () => { const {mesh, engine} = mathinn; return engine.level(`${[...mesh.peers.keys()][0]}:mic`) > 0.02 }, null, 5000))
  await a.keyboard.press('m')

  await b.click('#b-cam')
  check('камера видна', await until(a, () => { const v = document.querySelector('.tile:not(.self) video'); return v.videoWidth > 0 && !v.hidden }))
  await a.click('#b-screen')
  await a.click('input[value=game]')
  await a.click('#screen .primary')
  check('экран виден', await until(b, () => document.querySelector('.tile.screen video')?.videoWidth > 0))
  await b.waitForTimeout(6000)
  const codecs = await a.evaluate(async () => {
    const {mesh} = mathinn
    const pc = mesh.connection([...mesh.peers.values()][0])
    const report = await pc.getStats()
    return [...report.values()].filter(s => s.type === 'outbound-rtp').map(s => {
      const c = report.get(s.codecId)
      return `${c?.mimeType} ${c?.sdpFmtpLine ?? ''} ${s.frameHeight ?? ''} ${s.framesPerSecond ?? ''} ${s.encoderImplementation ?? ''}`
    }).concat(pc.getSenders().filter(s => s.track).map(s => `${s.track.kind} maxBitrate=${s.getParameters().encodings[0]?.maxBitrate}`))
  })
  console.log('     ' + codecs.join('\n     '))
  check('звук игры в стерео, голос экономный', codecs.some(c => /stereo=1.*usedtx=0/.test(c)) && codecs.some(c => /stereo=0.*usedtx=1/.test(c)) && codecs.includes('audio maxBitrate=40000'))

  const range = b.locator('.tile:not(.self):not(.screen) input[type=range]')
  await range.evaluate(r => { r.value = 1.5; r.oninput() })
  await b.waitForTimeout(300)
  check('громкость друга меняется', await b.evaluate(() => JSON.parse(localStorage.mathinn).volumes['mic:Аня'] === 1.5))
  await a.screenshot({path: `${OUT}/call-a.png`})
  await b.screenshot({path: `${OUT}/call-b.png`})

  await b.click('#status')
  await until(b, () => /Прямой|UDP/.test(document.querySelector('#net-report').textContent) && !/Проверяем/.test(document.querySelector('#verdict').textContent), null, 20_000)
  await b.waitForTimeout(2200)
  await b.screenshot({path: `${OUT}/link.png`})
  console.log('     ' + (await b.innerText('#link')).replace(/\n+/g, ' | '))
  await b.click('[data-close]')

  // Свернул вкладку: видео ему не шлём, развернул: картинка возвращается.
  const active = () => { const {mesh} = mathinn; return mesh.connection([...mesh.peers.values()][0]).getSenders().filter(s => s.track?.kind === 'video').every(s => s.getParameters().encodings[0].active) }
  const hide = hidden => { Object.defineProperty(document, 'hidden', {value: hidden, configurable: true}); document.dispatchEvent(new Event('visibilitychange')) }
  await b.evaluate(hide, true)
  check('свернул вкладку, видео не шлётся', await until(a, `!(${active})()`, null, 9000))
  await b.evaluate(hide, false)
  check('развернул, видео снова идёт', await until(a, active, null, 5000))

  // Видео: лучший кодек, размер под окно друга, запасной кодек при отказе видеокарты.
  const screenOut = () => a.evaluate(async () => {
    const {mesh} = mathinn
    const sender = mesh.connection([...mesh.peers.values()][0]).getSenders().find(s => s.track === mesh.streams.get('screen').getVideoTracks()[0])
    const report = await sender.getStats()
    const out = [...report.values()].find(s => s.type === 'outbound-rtp')
    return {codec: report.get(out.codecId)?.mimeType, height: out.frameHeight, scale: sender.getParameters().encodings[0].scaleResolutionDownBy}
  })
  const best = await a.evaluate(async () => (await navigator.mediaCapabilities.encodingInfo({type: 'webrtc', video: {contentType: 'video/H265;level-id=156;profile-id=1;tier-flag=0;tx-mode=SRST', width: 1920, height: 1080, framerate: 60, bitrate: 6e6}})).powerEfficient ? 'video/H265' : 'video/H264')
  const big = await screenOut()
  check('видео идёт лучшим кодеком', big.codec === best, `${big.codec} ${big.height}p`)
  await b.setViewportSize({width: 500, height: 420})
  await b.waitForTimeout(3500)
  // Пока кодировщик пересоздаётся под новый размер, высоты в отчёте нет.
  let small = await screenOut()
  for (let i = 0; i < 10 && !small.height; i++) { await b.waitForTimeout(500); small = await screenOut() }
  check('маленькое окно у друга, маленький кадр', small.height < big.height && small.scale > big.scale, `${big.height}p -> ${small.height}p`)
  const shown = await b.evaluate(() => { const v = document.querySelector('.tile.screen video'); return [Math.min(v.clientHeight, v.clientWidth * v.videoHeight / v.videoWidth), v.videoHeight] })
  check('но не мельче окна', shown[1] >= shown[0] * 0.95, shown.map(Math.round).join(' и '))
  await b.setViewportSize({width: 1280, height: 800})
  await a.evaluate(() => {
    const {mesh} = mathinn
    const sender = mesh.connection([...mesh.peers.values()][0]).getSenders().find(s => s.track === mesh.streams.get('screen').getVideoTracks()[0])
    let frames = 0
    window.realStats = sender.getStats.bind(sender)
    sender.getStats = async () => new Map([[1, {type: 'media-source', frames: frames += 60}], [2, {type: 'outbound-rtp', framesEncoded: 5}]])
    setTimeout(() => { delete sender.getStats }, 5600)
  })
  await a.waitForTimeout(8000)
  const spare = await screenOut()
  check('кодировщик замер, взяли запасной', spare.codec !== big.codec || best === 'video/H264', `${big.codec} -> ${spare.codec}`)
  const time = () => document.querySelector('.tile.screen video').getVideoPlaybackQuality().totalVideoFrames
  const before = await b.evaluate(time)
  await b.waitForTimeout(1500)
  check('и картинка идёт', await b.evaluate(time) > before)

  // Ушёл с вкладки «Экран» на доску: экран ему не шлём, вернулся: снова идёт.
  const sending = () => { const {mesh} = mathinn; return mesh.connection([...mesh.peers.values()][0]).getSenders().find(s => s.track === mesh.streams.get('screen').getVideoTracks()[0]).getParameters().encodings[0].active }
  await b.click('[data-tab=board]')
  check('собеседник на доске, экран не шлётся', await until(a, `!(${sending})()`, null, 5000))
  await b.waitForTimeout(1500)
  const paused = await b.evaluate(time)
  await b.waitForTimeout(1500)
  check('и кадры правда не идут', await b.evaluate(time) === paused)
  const back = Date.now()
  await b.click('[data-tab=screen]')
  check('вернулся, экран снова идёт', await until(b, `(${time})() > ${paused}`, null, 5000), `${Date.now() - back} мс`)

  await b.click('button[data-open=settings]:visible')
  await b.selectOption('#s-noise', 'ai')
  await b.screenshot({path: `${OUT}/settings.png`})
  await b.click('#s-save')
  check('нейросеть включается', await until(b, () => performance.getEntriesByType('resource').some(e => /rnnoise.*wasm/.test(e.name)) && mathinn.engine.micStream?.getAudioTracks()[0].getSettings().noiseSuppression === false, null, 9000))
  // Писк фальшивого микрофона она вырезает как шум, поэтому речь проверяем только с записью: VOICE=речь.wav
  const heard = () => { const {mesh, engine} = mathinn; return engine.level(`${[...mesh.peers.keys()][0]}:mic`) > 0.01 }
  if (process.env.VOICE) check('речь через нейросеть проходит', await until(a, heard))
  check('связь чистая, запас снят', await until(a, () => { const {mesh} = mathinn; return mesh.connection([...mesh.peers.values()][0]).spare.depth === 0 }))

  await a.click('#b-screen')
  check('экран убирается', await until(b, () => !document.querySelector('.tile.screen')))
  await a.click('#b-screen')
  await a.click('#screen .primary')
  check('экран включается повторно', await until(b, () => document.querySelector('.tile.screen video')?.videoWidth > 0))

  // Обрываем рабочее соединение: должно подхватить запасное, а в одной сети переподключиться.
  const links = await a.evaluate(() => [...[...mathinn.mesh.peers.values()][0].links.keys()])
  console.log('     соединения:', links.join(', '))
  await b.evaluate(() => { const {mesh} = mathinn; for (const p of mesh.peers.values()) mesh.connection(p).close() })
  await b.waitForTimeout(9000)
  check('после обрыва связь вернулась', await until(b, () => {
    const {mesh, engine} = mathinn
    const [p] = mesh.peers.values()
    return p && mesh.connection(p)?.connectionState === 'connected' && engine.level(`${p.id}:mic`) > 0.001 && document.querySelector('.tile.screen video')?.videoWidth > 0
  }))
  check('и в обратную сторону', await until(a, () => {
    const {mesh, engine} = mathinn
    const [p] = mesh.peers.values()
    return p && engine.level(`${p.id}:mic`) > 0.001 && document.querySelector('.tile:not(.self) video')?.videoWidth > 0
  }))

  // Третий участник с телефона, опоздал: должен получить экран и камеру.
  const c = await open(browsers[1], 'Вася', base + hash, {width: 390, height: 780})
  await c.click('#enter')
  check('третий видит обоих и экран', await until(c, () => globalThis.mathinn?.mesh.peers.size === 2 && document.querySelector('.tile.screen video')?.videoWidth > 0))
  await c.waitForTimeout(2500)
  await c.screenshot({path: `${OUT}/phone.png`})
  await a.screenshot({path: `${OUT}/three.png`})
  await c.click('#b-leave')
  check('выход виден остальным', await until(a, () => globalThis.mathinn?.mesh.peers.size === 1, null, 15_000))
  check('у вошедшего по ссылке приглашение приглушённое', await b.evaluate(calm))

  // Логотип: на страницу создания, «Назад» возвращает к той же комнате.
  await b.click('#home')
  check('логотип ведёт на создание', await until(b, () => !document.querySelector('#lobby').hidden && !location.hash && document.querySelector('#enter').textContent === 'Создать урок'))
  check('второй видит, что ушёл', await until(a, () => globalThis.mathinn?.mesh.peers.size === 0, null, 15_000))
  await b.goBack()
  check('«Назад» возвращает ссылку', await until(b, room => location.hash === room && document.querySelector('#enter').textContent !== 'Создать урок', hash, 5000))
} catch (error) {
  console.log('FAIL', error.message)
  failed++
} finally {
  await Promise.all(browsers.map(b => b.close()))
  server?.httpServer.close()
}
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
