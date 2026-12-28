// Скорость построений: npm run build && npm run test:speed. Тянет вершину или точку при большом числе построений.
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4185)
const server = process.env.SITE ? null : await preview({preview: {port, strictPort: true}})
const base = `${process.env.SITE ?? `http://localhost:${port}/`}?debug`
const launch = () => chromium.launch({channel: process.env.CHANNEL ?? 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio']})
const browsers = [await launch(), await launch()]
const open = async (browser, name, url) => {
  const page = await (await browser.newContext({viewport: {width: 1440, height: 860}, permissions: ['microphone', 'camera']})).newPage()
  page.on('pageerror', e => console.log(`[${name}]`, e.stack))
  await page.goto(url)
  await page.fill('#name', name)
  await page.click('#enter')
  await page.waitForFunction(() => globalThis.mathinn?.mesh)
  return page
}
// Точки на рёбрах и грани, между ними отрезки, высоты, сечения: как в долгом уроке, только всё сразу.
const fill = (page, on, type, n) => page.evaluate(([on, type, n]) => {
  const {store} = mathinn.lesson
  store.remove(...store.all().filter(o => o.t === 'geo').map(o => o.id))
  store.put({id: on, t: on, type, params: {}, cut: false, pts: []})
  const edges = mathinn.lesson[on].scene.mesh.edges.length
  const items = []
  const add = o => { items.push({t: 'geo', on, z: items.length + 1, id: `x${items.length}`, ...o}); return items.at(-1).id }
  const pts = Array.from({length: n}, (_, i) => add({k: 'pt', n: 'K', q: i % 3 ? {e: i % edges, t: (i * 0.37) % 1} : on === 'flat' ? {x: Math.sin(i) * 1.2, y: Math.cos(i * 2)} : {f: i % 5, k: 1, u: 0.3, v: (i % 7) / 10}}))
  for (let i = 0; i < n; i++) add({k: i % 4 ? 'seg' : 'line', a: pts[i], b: pts[(i * 7 + 3) % n]})
  for (let i = 0; i < n / 4; i++) add({k: 'alt', a: pts[i], to: `e${i % edges}`, n: 'H'})
  for (let i = 0; i < 3; i++) add(on === 'flat' ? {k: 'cut', p: [pts[i], pts[i + 5]], h: i, cut: 0} : {k: 'cut', p: [pts[i], pts[i + 4], pts[i + 8]], h: i, cut: 0})
  store.put(...items)
  return items.length
}, [on, type, n])

const run = async (a, b, on, type, n) => {
  await a.click(`[data-tab=${on}]`)
  const total = await fill(a, on, type, n)
  await a.waitForTimeout(700)
  await a.click(`#${on} [data-tool=select]`)
  const from = await a.evaluate(([on]) => {
    const f = mathinn.lesson[on]
    const p = [...f.scene.pts].find(([ref]) => ref === 'x1')[1].name
    f.scene.pts.get('x1').name = 'ZZ'
    const at = f.spot('ZZ')
    f.scene.pts.get('x1').name = p
    return at
  }, [on])
  const start = p => p.evaluate(on => {
    const w = globalThis.probe = {frames: 0, moves: 0, long: 0, busy: 0, stop: false, last: performance.now(), worst: 0, start: performance.now()}
    const tick = t => { if (w.stop) return; w.frames++; w.worst = Math.max(w.worst, performance.now() - w.last); w.last = performance.now(); requestAnimationFrame(tick) }
    requestAnimationFrame(tick)
    w.on = e => { if (e.detail.remote) w.moves++ }
    mathinn.lesson.store.addEventListener('change', w.on)
  }, on)
  const stop = p => p.evaluate(() => { const w = probe; w.stop = true; mathinn.lesson.store.removeEventListener('change', w.on); const s = (performance.now() - w.start) / 1000; return {fps: Math.round(w.frames / s), worst: Math.round(w.worst), moves: Math.round(w.moves / s)} })
  const cdp = await Promise.all([a, b].map(async p => { const c = await p.context().newCDPSession(p); await c.send('Performance.enable'); return c }))
  const busy = async c => (await c.send('Performance.getMetrics')).metrics.find(m => m.name === 'TaskDuration').value
  await a.mouse.move(...from)
  await a.mouse.down()
  await start(a); await start(b)
  const was = await Promise.all(cdp.map(busy))
  const t0 = Date.now()
  // Мышь шлёт события сама, без ожидания: как настоящая, 125 раз в секунду.
  const c = cdp[0]
  for (let i = 0; Date.now() - t0 < 3000; i++) {
    c.send('Input.dispatchMouseEvent', {type: 'mouseMoved', x: from[0] + Math.sin(i / 25) * 60, y: from[1] + Math.cos(i / 25) * 30, button: 'left', buttons: 1}).catch(() => {})
    await new Promise(r => setTimeout(r, 8))
  }
  const s = (Date.now() - t0) / 1000
  const now = await Promise.all(cdp.map(busy))
  const [x, y] = [await stop(a), await stop(b)]
  await a.mouse.up()
  const load = now.map((v, i) => Math.round((v - was[i]) / s * 100))
  console.log(`${on} ${type}, построений ${total}: у себя ${x.fps} к/с, худший кадр ${x.worst} мс, поток занят ${load[0]}% | у собеседника ${y.fps} к/с, обновлений ${y.moves}/с, поток ${load[1]}%`)
}
try {
  const a = await open(browsers[0], 'Аня', base)
  const b = await open(browsers[1], 'Боря', base + new URL(a.url()).hash)
  await a.waitForFunction(() => mathinn.mesh.peers.size === 1, null, {timeout: 45000})
  for (const [on, type, n] of [['flat', 'quad', 10], ['flat', 'quad', 60], ['solid', 'cube', 60], ['solid', 'sphere', 40], ['solid', 'cylinder', 40]]) await run(a, b, on, type, n)
} finally {
  await Promise.all(browsers.map(b => b.close()))
  server?.httpServer.close()
}
process.exit(0)
