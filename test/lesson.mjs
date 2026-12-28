// Доска и фигуры между двумя браузерами: npm run build && npm run test:lesson
// NET=mqtt, SITE=https://адрес/ работают так же, как в call.mjs
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4180)
const OUT = 'test/out/lesson'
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
const items = page => page.evaluate(() => mathinn.lesson.store.all().filter(o => !['tab', 'solid', 'turn', 'look', 'flat', 'pan', 'geo'].includes(o.t)))
const count = (page, n) => until(page, n => mathinn.lesson.store.all().filter(o => !['tab', 'solid', 'turn', 'look', 'flat', 'pan', 'geo'].includes(o.t)).length === n, n)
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

try {
  const a = await open(browsers[0], 'Аня', base)
  await a.screenshot({path: `${OUT}/lobby.png`})
  await a.click('#enter')
  await a.waitForSelector('#call:not([hidden])')
  await a.waitForFunction(() => globalThis.mathinn?.mesh)
  // Доска до прихода ученика: должна доехать при входе.
  const area = await a.locator('#board').boundingBox()
  const at = (x, y) => [area.x + x, area.y + y]
  await drag(a, [at(150, 200), at(220, 120), at(300, 260), at(380, 140)])
  await a.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text } })
  await a.click('#invite')
  const hash = new URL(await a.evaluate(() => window.copied)).hash
  const b = await open(browsers[1], 'Боря', base + hash)
  await b.click('#enter')
  check('нашли друг друга', (await Promise.all([a, b].map(p => until(p, () => globalThis.mathinn?.mesh?.peers.size === 1, null, 45_000)))).every(Boolean))
  check('опоздавший получил доску', await count(b, 1))

  // Линия видна, пока её ещё ведут.
  await b.keyboard.press('p')
  await b.mouse.move(...at(500, 500))
  await b.mouse.down()
  await b.mouse.move(...at(700, 560), {steps: 12})
  await a.waitForTimeout(300)
  const yellow = await a.evaluate(() => { const c = document.querySelectorAll('#board canvas')[1]; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n })
  check('линия собеседника видна на лету', yellow > 300 && (await items(a)).length === 1, yellow)
  await b.mouse.up()
  check('и остаётся на доске', await count(a, 2))

  for (const [key, from, to] of [['l', [120, 330], [330, 420]], ['a', [120, 460], [330, 380]], ['r', [430, 130], [600, 250]], ['o', [640, 130], [760, 250]], ['g', [800, 130], [950, 260]]]) {
    await a.keyboard.press(key)
    await a.click('.dot >> nth=1')
    await drag(a, [at(...from), at(...to)])
  }
  check('фигуры доходят', await count(b, 7))
  await a.keyboard.press('t')
  await a.mouse.click(...at(480, 330))
  await a.waitForSelector('.writing textarea')
  await a.keyboard.type('sin2α + cos2α = 1')
  await a.click('.symbols button >> nth=0')
  await a.screenshot({path: `${OUT}/text.png`})
  await a.keyboard.press('Escape')
  check('текст доходит', await until(b, () => mathinn.lesson.store.all().some(o => o.v?.startsWith('sin2α + cos2α = 1√'))))
  await a.keyboard.press('Control+z')
  check('отмена убирает текст', await count(b, 7))
  await a.keyboard.press('Control+Shift+z')
  check('возврат возвращает', await count(b, 8))

  await a.keyboard.press('v')
  const before = (await items(a)).find(o => o.t === 'rect')
  await drag(a, [at(430, 190), at(470, 230)])
  await a.waitForTimeout(200)
  const after = (await items(b)).find(o => o.t === 'rect')
  check('перенос доходит', Math.abs(after.a[0] - before.a[0] - 40) < 1.5, `${after.a[0] - before.a[0]}`)
  await a.keyboard.press('Control+z')
  await a.waitForTimeout(150)
  check('перенос отменяется', (await items(b)).find(o => o.t === 'rect').a[0] === before.a[0])
  await b.keyboard.press('e')
  await drag(b, [at(690, 105), at(690, 145)])
  check('ластик стирает целиком', await count(a, 7))
  await b.keyboard.press('Control+z')
  check('стёртое возвращается', await count(a, 8))
  await a.setInputFiles('#image-file', {name: 'task.png', mimeType: 'image/png', buffer: await a.screenshot()})
  check('картинка доходит', await until(b, () => mathinn.lesson.store.all().some(o => o.t === 'img'), null, 15_000))
  const pic = (await items(a)).find(o => o.t === 'img')
  await a.keyboard.press('e')
  const on = await a.evaluate(o => { const {x, y, k} = mathinn.lesson.board.view; return [(o.x + o.w / 2 - x) * k, (o.y + o.h - 5 - y) * k] }, pic)
  await a.mouse.click(...at(...on))
  check('стёрка картинку не трогает и говорит, как убрать', (await items(a)).some(o => o.t === 'img') && /Delete/.test(await a.textContent('#toast')))
  await a.keyboard.press('v')
  await a.mouse.click(...at(...on))
  await a.keyboard.press('Delete')
  check('и удаляется', await until(b, () => !mathinn.lesson.store.all().some(o => o.t === 'img')))
  await a.mouse.move(...at(300, 300))
  await a.screenshot({path: `${OUT}/board-a.png`})
  await b.screenshot({path: `${OUT}/board-b.png`})
  check('доски одинаковы', await same(a, b))

  // Чужие данные с мусором не должны ничего ломать.
  await a.evaluate(() => mathinn.mesh.sync({o: [{id: 'bad1', t: 'img', src: 'https://evil.example/x.png', rev: 1e15}, {id: 'bad2', t: '__proto__'}, null, 5, {id: 'bad3', t: 'pen', p: 'x', c: 'url(x)', w: NaN, rev: 1}], d: 'x', c: ['a'], v: [1], i: {id: '<b>'}}))
  await a.waitForTimeout(400)
  check('чужая ссылка в картинке отброшена', await b.evaluate(() => !mathinn.lesson.store.items.has('bad1') && !mathinn.lesson.store.items.has('bad2')))
  await b.evaluate(() => mathinn.lesson.store.remove('bad3'))

  // Фигуры
  await a.click('[data-tab=solid]')
  check('раздел открылся у обоих', await until(b, () => !document.querySelector('#solid').hidden))
  await a.waitForTimeout(200)
  // Экранное место точки на ребре, чтобы щёлкать как человек.
  const spot = (page, name, t) => page.evaluate(([name, t]) => mathinn.lesson.solid.spot(name, t), [name, t])
  for (const name of ['AB', 'BC', 'CC₁']) await a.mouse.click(...await spot(a, name, 0.5))
  check('сечение куба: шестиугольник', await until(b, () => /^шестиугольник, угол с основанием 54,7°$/.test(document.querySelector('#built .info')?.textContent)), await b.textContent('#built .info'))
  await a.screenshot({path: `${OUT}/cube.png`})
  const p = await spot(b, 'CC₁', 0.5)
  await drag(b, [p, await spot(b, 'CC₁', 0)])
  check('ученик тянет точку, учитель видит', await until(a, () => /^четырёхугольник, угол с основанием 0°$/.test(document.querySelector('#built .info')?.textContent)), await a.textContent('#built .info'))
  await b.keyboard.press('Escape')
  await drag(b, [await spot(b, 'CC₁', 0), await spot(b, 'CC₁', 0.75)])
  const set = (page, id, v) => page.locator(id).evaluate((r, v) => { r.value = v; r.oninput() }, v)
  await set(a, '#see-faces', 0); await set(a, '#see-plane', 0.1); await set(a, '#see-section', 0.8)
  check('три прозрачности независимы', await until(b, () => { const s = mathinn.lesson.solid.state; return s.faces === 0 && s.plane === 0.1 && s.section === 0.8 }))
  // Оба меняют фигуру одновременно: ничья правка не должна пропасть.
  await Promise.all([
    a.evaluate(async () => { for (let i = 0; i <= 20; i++) { mathinn.lesson.solid.set({plane: 0.5 - i * 0.02}); await new Promise(r => setTimeout(r, 15)) } }),
    b.evaluate(async () => { for (let i = 0; i <= 20; i++) { mathinn.lesson.solid.set({zoom: 1 + i * 0.01}); await new Promise(r => setTimeout(r, 15)) } })
  ])
  await a.waitForTimeout(300)
  check('одновременные правки не затирают друг друга', (await Promise.all([a, b].map(p => p.evaluate(() => { const s = mathinn.lesson.solid.state; return Math.abs(s.plane - 0.1) < 1e-9 && Math.abs(s.zoom - 1.2) < 1e-9 })))).every(Boolean))
  await a.evaluate(() => mathinn.lesson.solid.set({zoom: 1}))
  await a.waitForTimeout(150)
  await a.screenshot({path: `${OUT}/edges.png`})
  await a.click('#built .scissors')
  await set(a, '#see-faces', 0.6)
  await a.waitForTimeout(150)
  await a.screenshot({path: `${OUT}/cut.png`})
  await a.click('#to-board')
  check('фигура переносится на доску', await until(b, () => !document.querySelector('#board').hidden && mathinn.lesson.store.all().some(o => o.t === 'pic')))
  await a.waitForTimeout(300)
  await a.screenshot({path: `${OUT}/pic.png`})
  check('всё одинаково', await same(a, b))

  for (const type of ['box', 'tetra', 'pyramid', 'prism', 'frustum', 'octa', 'cylinder', 'cone', 'conefr', 'sphere']) {
    if (type === 'box') await a.click('[data-tab=solid]')
    await a.click(`[data-figure=${type}]`)
    const v = await a.locator('#solid .solid-view').boundingBox()
    const [cx, cy, r] = [v.x + v.width / 2, v.y + v.height / 2, Math.min(v.width, v.height) / 3.7]
    for (const [x, y] of [[-0.35, 0.1], [0.4, 0.25], [0.1, -0.3]]) await a.mouse.click(cx + x * r, cy + y * r)
    const ok = await until(a, () => document.querySelector('#built .info')?.textContent, null, 1500)
    check(`${type}`, ok, await a.textContent('#built .info'))
    await a.locator('#solid .solid-view').screenshot({path: `${OUT}/f-${type}.png`})
  }

  // Доска переживает перезагрузку и разрыв.
  const total = (await items(a)).length
  await a.waitForTimeout(1800)
  await a.reload()
  await a.click('#enter')
  check('после перезагрузки доска на месте', await until(a, n => globalThis.mathinn?.lesson.store.all().filter(o => !['tab', 'solid', 'turn', 'look', 'flat', 'pan', 'geo'].includes(o.t)).length === n, total, 15_000))
  check('и урок продолжился', await until(b, () => mathinn.mesh.peers.size === 1, null, 45_000) && await until(a, () => mathinn.mesh?.peers.size === 1, null, 45_000))
  check('данные сошлись', await same(a, b))

  const phone = await open(browsers[1], 'Вася', base + hash, {width: 390, height: 800})
  await phone.click('#enter')
  await until(phone, () => globalThis.mathinn?.mesh?.peers.size === 2, null, 45_000)
  await phone.waitForTimeout(1000)
  await phone.screenshot({path: `${OUT}/phone-solid.png`})
  await phone.click('[data-tab=board]')
  await phone.waitForTimeout(400)
  await phone.screenshot({path: `${OUT}/phone-board.png`})
} catch (error) {
  console.log('FAIL', error.message)
  failed++
} finally {
  await Promise.all(browsers.map(b => b.close()))
  server?.httpServer.close()
}
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
