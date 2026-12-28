// Названия точек, картинки у фигур и стёрка: npm run build && npm run test:names
// NET=mqtt, SITE=https://адрес/ работают так же, как в call.mjs
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4191)
const OUT = 'test/out/names'
await mkdir(OUT, {recursive: true})
const server = process.env.SITE ? null : await preview({preview: {port, strictPort: true}})
const base = `${process.env.SITE ?? `http://localhost:${port}/`}?debug${process.env.NET ? `&net=${process.env.NET}` : ''}`
const launch = () => chromium.launch({channel: process.env.CHANNEL ?? 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio']})
const browsers = [await launch(), await launch()]
let failed = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++ }
const until = async (page, fn, arg, timeout = 6000) => {
  try { await page.waitForFunction(fn, arg, {timeout, polling: 100}); return true } catch { return false }
}
const open = async (browser, name, url, viewport = {width: 1440, height: 860}) => {
  const context = await browser.newContext({viewport, permissions: ['microphone', 'camera'], hasTouch: viewport.width < 500})
  const page = await context.newPage()
  page.on('pageerror', e => { console.log(`[${name}] ошибка страницы:`, e.stack); failed++ })
  page.on('console', m => ['error', 'warning'].includes(m.type()) && console.log(`[${name}]`, m.text().slice(0, 200)))
  await page.goto(url)
  await page.fill('#name', name)
  return page
}
const same = async (a, b) => {
  for (let i = 0; i < 30; i++) {
    const dump = p => p.evaluate(() => JSON.stringify([...mathinn.lesson.store.items.values()].sort((x, y) => (x.id < y.id ? -1 : 1)).map(o => Object.entries(o).sort())))
    if (await dump(a) === await dump(b)) return true
    await a.waitForTimeout(100)
  }
  return false
}
const drag = async (page, points, steps = 8) => {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const p of points.slice(1)) await page.mouse.move(...p, {steps})
  await page.mouse.up()
}

const names = (page, on) => page.evaluate(on => [...document.querySelectorAll(`#${on} .built .text`)].map(n => n.textContent), on)
const has = (page, on, text) => until(page, ([on, text]) => [...document.querySelectorAll(`#${on} .built .text`)].some(n => n.textContent === text), [on, text])
const rows = (page, on, n) => until(page, ([on, n]) => document.querySelectorAll(`#${on} .built li`).length === n, [on, n])
// Экранное место точки по имени или доли ребра
const spot = (page, on, name, t) => page.evaluate(([on, name, t]) => mathinn.lesson[on].spot(name, t ?? undefined), [on, name, t])
const click = async (page, on, name, t) => page.mouse.click(...await spot(page, on, name, t))

const px = (page, on, x, y) => page.evaluate(([on, x, y]) => { const f = mathinn.lesson[on]; const r = f.canvas.getBoundingClientRect(); const [mx, my] = f.middle; return [r.left + mx + x * f.scale, r.top + my + y * f.scale] }, [on, x, y])
const shots = (page, on) => page.evaluate(on => mathinn.lesson[on].shots.map(({src, ...o}) => o), on)
const rename = async (page, on, name, to) => {
  const [x, y] = await spot(page, on, name)
  await page.mouse.dblclick(x, y)
  await page.waitForSelector(`#${on} .naming-point`, {timeout: 3000})
  await page.keyboard.type(to)
  await page.keyboard.press('Enter')
}
const vertices = (page, on) => page.evaluate(on => mathinn.lesson[on].scene.mesh.names.join(' '), on)
const called = (page, on, want) => until(page, ([on, want]) => mathinn.lesson[on].scene.mesh.names.join(' ') === want, [on, want])

try {
  const a = await open(browsers[0], 'Аня', base)
  await a.click('#enter')
  await a.waitForFunction(() => globalThis.mathinn?.mesh)
  await a.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text } })
  await a.click('#invite')
  const b = await open(browsers[1], 'Боря', base + new URL(await a.evaluate(() => window.copied)).hash)
  await b.click('#enter')
  check('нашли друг друга', (await Promise.all([a, b].map(p => until(p, () => globalThis.mathinn?.mesh?.peers.size === 1, null, 45_000)))).every(Boolean))
  const png = await a.screenshot({clip: {x: 0, y: 0, width: 500, height: 200}})
  const paste = page => page.evaluate(async bytes => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], 'скрин.png', {type: 'image/png'}))
    document.body.dispatchEvent(new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true}))
  }, [...png])

  await a.click('[data-tab=flat]')
  await b.waitForSelector('#flat:not([hidden])')
  await a.waitForTimeout(200)
  await rename(a, 'flat', 'A', 'm1')
  check('вершина переименована у обоих', await called(b, 'flat', 'M₁ B C'), await vertices(b, 'flat'))
  await rename(a, 'flat', 'B', 'C')
  check('занятая буква меняется местами', await called(b, 'flat', 'M₁ C B'), await vertices(b, 'flat'))
  await a.keyboard.press('Control+z')
  check('отмена возвращает обе', await called(b, 'flat', 'M₁ B C'))
  await rename(a, 'flat', 'B', '7')
  check('негодное название не берёт', await vertices(a, 'flat') === 'M₁ B C' && /буквы/.test(await a.textContent('#toast')))
  await a.keyboard.press('b')
  for (const name of ['B', 'M₁', 'C']) await click(a, 'flat', name)
  check('названия видны в построениях', await has(b, 'flat', 'Биссектриса M₁L угла BM₁C'))
  await a.keyboard.press('v')
  await rename(a, 'flat', 'L', 'к')
  check('построенную точку тоже можно назвать', await has(b, 'flat', 'Биссектриса M₁К угла BM₁C'), (await names(b, 'flat')).join())
  const [cx, cy] = await spot(a, 'flat', 'C')
  await drag(a, [[cx, cy], [cx + 40, cy + 10]])
  check('вершину по-прежнему можно тянуть, название при ней', await called(b, 'flat', 'M₁ B C') && await a.locator('.naming-point').count() === 0)

  // Картинки
  await paste(a)
  check('скрин вставился в планиметрию', await until(b, () => mathinn.lesson.flat.shots.length === 1 && !document.querySelector('#flat').hidden))
  let [s] = await shots(a, 'flat')
  const from = await px(a, 'flat', s.x + s.w * 0.8, s.y + s.h / 2)
  await drag(a, [from, [from[0] - 30, from[1] + 50]])
  await a.waitForTimeout(300)
  let [t] = await shots(b, 'flat')
  check('картинка двигается', t.x < s.x - 0.05 && t.y > s.y + 0.1 && Math.abs(t.w - s.w) < 1e-9)
  const corner = await px(a, 'flat', t.x, t.y + t.h)
  await drag(a, [corner, [corner[0] + 60, corner[1] - 24]])
  await a.waitForTimeout(300)
  const [u] = await shots(b, 'flat')
  check('и меняет размер за угол, не искажаясь', u.w < t.w * 0.95 && Math.abs(u.w / u.h - t.w / t.h) < 1e-6 && Math.abs(u.x + u.w - t.x - t.w) < 1e-6)
  await a.mouse.move(5, 5)
  await a.waitForTimeout(200)
  await a.screenshot({path: `${OUT}/flat.png`})
  check('картинка нарисована и у собеседника', await b.evaluate(() => { const f = mathinn.lesson.flat; const [s] = f.shots; const [mx, my] = f.middle; const d = f.canvas.getContext('2d').getImageData((mx + (s.x + s.w / 2) * f.scale) * f.dpr, (my + (s.y + s.h / 2) * f.scale) * f.dpr, 1, 1).data; return d[3] > 200 }))
  await a.keyboard.press('Delete')
  check('Delete убирает картинку', await until(b, () => !mathinn.lesson.flat.shots.length))
  await a.keyboard.press('Control+z')
  check('отмена возвращает', await until(b, () => mathinn.lesson.flat.shots.length === 1))
  await a.click('#flat [data-figure=rect]')
  check('другая фигура: обычные буквы, картинка осталась', await called(b, 'flat', 'A B C D') && (await shots(b, 'flat')).length === 1)

  await a.click('[data-tab=solid]')
  await b.waitForSelector('#solid:not([hidden])')
  await a.waitForTimeout(200)
  await a.setInputFiles('#solid .shot-file', {name: 'task.png', mimeType: 'image/png', buffer: png})
  check('и в стереометрию через кнопку', await until(b, () => mathinn.lesson.solid.shots.length === 1))
  await rename(a, 'solid', 'A₁', 'к')
  check('вершина куба переименована', await until(b, () => mathinn.lesson.solid.scene.mesh.names[4] === 'К'), await vertices(b, 'solid'))
  const yaw = () => a.evaluate(() => mathinn.lesson.solid.state.yaw)
  const [y0, [ox, oy]] = [await yaw(), await px(a, 'solid', 0.1, 0.1)]
  await drag(a, [[ox, oy], [ox + 60, oy + 10]])
  check('фигура крутится, как раньше', Math.abs(await yaw() - y0) > 0.2)
  await a.mouse.move(5, 5)
  await a.waitForTimeout(200)
  await a.screenshot({path: `${OUT}/solid.png`})

  // Стёрка
  await a.click('#to-board')
  await b.waitForSelector('#board:not([hidden])')
  await a.waitForTimeout(300)
  const box = await a.locator('#board').boundingBox()
  const [mx, my] = [box.x + box.width / 2, box.y + box.height / 2]
  await a.keyboard.press('p')
  await drag(a, [[mx - 60, my], [mx + 60, my + 10]])
  await a.keyboard.press('e')
  await drag(a, [[mx, my - 60], [mx, my + 60]], 20)
  check('стёрка убрала пометку, а чертёж цел', await until(b, () => { const t = mathinn.lesson.board.store.all().filter(o => ['pic', 'pen'].includes(o.t)).map(o => o.t); return t.join() === 'pic' }))
  await a.keyboard.press('v')
  await a.mouse.click(mx, my)
  await a.keyboard.press('Delete')
  check('чертёж убирается через «Выбрать»', await until(b, () => !mathinn.lesson.store.all().some(o => o.t === 'pic')))
  check('всё одинаково', await same(a, b))
  await a.reload()
  await a.click('#enter')
  await a.waitForFunction(() => globalThis.mathinn?.lesson)
  check('после перезагрузки названия и картинки на месте', await until(a, () => mathinn.lesson.solid.shots.length === 1 && mathinn.lesson.solid.scene.mesh.names[4] === 'К'))
} catch (error) {
  console.log('FAIL', error.stack)
  failed++
} finally {
  await Promise.all(browsers.map(b => b.close()))
  server?.httpServer.close()
}
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
