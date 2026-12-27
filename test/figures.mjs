// Построения на фигурах между двумя браузерами: npm run build && npm run test:figures
// NET=mqtt, SITE=https://адрес/ работают так же, как в call.mjs
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4182)
const OUT = 'test/out/figures'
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

try {
  const a = await open(browsers[0], 'Аня', base)
  await a.click('#enter')
  await a.waitForFunction(() => globalThis.mathinn?.mesh)
  await a.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text } })
  await a.click('#invite')
  const b = await open(browsers[1], 'Боря', base + new URL(await a.evaluate(() => window.copied)).hash)
  await b.click('#enter')
  check('нашли друг друга', (await Promise.all([a, b].map(p => until(p, () => globalThis.mathinn?.mesh?.peers.size === 1, null, 45_000)))).every(Boolean))

  // Планиметрия
  await a.click('[data-tab=flat]')
  check('планиметрия открылась у обоих', await until(b, () => !document.querySelector('#flat').hidden))
  await a.waitForTimeout(200)
  await a.keyboard.press('h')
  await click(a, 'flat', 'C')
  await click(a, 'flat', 'AB', 0.8)
  check('высота с точкой в основании', await has(b, 'flat', 'Высота CH к AB'))
  await b.keyboard.press('b')
  await click(b, 'flat', 'A')
  await click(b, 'flat', 'BC', 0.5)
  check('биссектриса от ученика', await has(a, 'flat', 'Биссектриса AL к BC'))
  await a.keyboard.press('n')
  await click(a, 'flat', 'B')
  await click(a, 'flat', 'AC', 0.3)
  check('медиана', await has(b, 'flat', 'Медиана BM к AC'))
  await a.keyboard.press('i')
  await click(a, 'flat', 'H')
  await click(a, 'flat', 'M')
  check('прямая через построенные точки', await has(b, 'flat', 'Прямая HM'))
  await a.keyboard.press('s')
  await click(a, 'flat', 'AB', 0.75)
  await click(a, 'flat', 'BC', 0.25)
  check('секущая', await has(b, 'flat', 'Секущая KN') && /^площади частей 1 : /.test(await b.textContent('#flat .info')))
  await a.mouse.move(...await spot(a, 'flat', 'L'))
  await a.waitForTimeout(150)
  await a.screenshot({path: `${OUT}/flat.png`})

  // Вершину тянут, построения перестраиваются.
  await b.keyboard.press('v')
  const [cx, cy] = await spot(b, 'flat', 'C')
  await drag(b, [[cx, cy], [cx + 80, cy + 20]])
  await a.waitForTimeout(200)
  const [h, c] = await a.evaluate(() => ['H', 'C'].map(n => [...mathinn.lesson.flat.scene.pts.values()].find(p => p.name === n).p))
  check('сдвинули вершину, высота поехала следом', Math.abs(h[0] - c[0]) < 1e-9 && c[0] > -0.2, `${h[0].toFixed(3)} ${c[0].toFixed(3)}`)
  await b.keyboard.press('Control+z')
  check('отмена возвращает вершину одним шагом', await until(a, () => Math.abs(mathinn.lesson.flat.scene.mesh.v[2][0] + 0.4) < 1e-9))
  const total = (await names(a, 'flat')).length
  await a.keyboard.press('Control+z')
  check('Ctrl+Z убирает только своё последнее', await rows(b, 'flat', total - 1) && !(await names(b, 'flat')).includes('Секущая KN'))
  await a.keyboard.press('Control+Shift+z')
  check('Ctrl+Shift+Z возвращает', await has(b, 'flat', 'Секущая KN'))
  await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z')
  await a.keyboard.press('Control+z')
  check('и дальше по шагам, чужая биссектриса цела', JSON.stringify(await names(a, 'flat')) === JSON.stringify(['Высота CH к AB', 'Биссектриса AL к BC', 'Медиана BM к AC']), (await names(a, 'flat')).join(', '))

  // Удаление вместе с тем, что держится.
  await a.keyboard.press('l')
  await click(a, 'flat', 'H'); await click(a, 'flat', 'L')
  check('отрезок', await has(b, 'flat', 'Отрезок HL'))
  await a.keyboard.press('v')
  await click(a, 'flat', 'H')
  await a.keyboard.press('Delete')
  check('Delete убирает высоту и отрезок из неё', await rows(b, 'flat', 2))
  await a.keyboard.press('Control+z')
  check('и всё возвращается', await rows(b, 'flat', 4))
  await a.click('#flat [data-figure=circle]')
  check('другая фигура чистая', await rows(b, 'flat', 0))
  await a.keyboard.press('Control+z')
  check('но отмена вернёт и фигуру, и построения', await rows(b, 'flat', 4) && await b.evaluate(() => mathinn.lesson.flat.state.type === 'tri'))
  await a.click('#flat-to-board')
  check('чертёж переносится на доску', await until(b, () => !document.querySelector('#board').hidden && mathinn.lesson.store.all().some(o => o.t === 'pic')))

  // Стереометрия: два сечения, высота
  await a.click('[data-tab=solid]')
  await b.waitForSelector('#solid:not([hidden])')
  await a.waitForTimeout(200)
  for (const name of ['AB', 'BC', 'CC₁']) await click(a, 'solid', name, 0.5)
  for (const [name, t] of [['AA₁', 0.25], ['BB₁', 0.5], ['CC₁', 0.75]]) await click(a, 'solid', name, t)
  check('два сечения сразу', await until(b, () => { const t = [...document.querySelectorAll('#solid .info')].map(n => n.textContent); return t.length === 2 && t[0].startsWith('шестиугольник') && t[1].startsWith('четырёхугольник') }))
  await a.click('#built .scissors >> nth=1')
  await a.mouse.move(900, 700)
  await a.waitForTimeout(200)
  await a.screenshot({path: `${OUT}/cuts.png`})
  const cut = () => b.evaluate(() => mathinn.lesson.solid.scene.cuts[1].item.cut)
  const one = await cut()
  await a.click('#built .scissors >> nth=1'); await a.waitForTimeout(150)
  const two = await cut()
  await a.click('#built .scissors >> nth=1'); await a.waitForTimeout(150)
  check('ножницы: одна часть, другая, целиком', one !== 0 && two === -one && await cut() === 0, `${one} ${two}`)
  await a.click('#solid [data-figure=pyramid]')
  await a.keyboard.press('h')
  await click(a, 'solid', 'S')
  const [p, q] = [await spot(a, 'solid', 'AB', 0.5), await spot(a, 'solid', 'CD', 0.5)]
  await a.mouse.click((p[0] + q[0]) / 2 + 9, (p[1] + q[1]) / 2)
  check('высота пирамиды к невидимому основанию', await has(b, 'solid', 'Высота SH к ABCD'))
  await a.mouse.move(...await spot(a, 'solid', 'S'))
  await a.keyboard.press('b')
  await click(a, 'solid', 'S')
  await click(a, 'solid', 'H')
  check('биссектриса в точку не проводится, есть подсказка', /стороне/.test(await a.textContent('#solid .solid-hint')))
  await a.keyboard.press('Escape')
  await a.keyboard.press('Escape')
  check('Esc возвращает к выбору', await a.getAttribute('#solid [data-tool=select]', 'aria-pressed') === 'true')
  await a.keyboard.press('Slash')
  check('? показывает клавиши', await a.locator('#keys[open]').count() === 1)
  await a.keyboard.press('Escape')
  check('всё одинаково', await same(a, b))

  // Урок, сохранённый до построений: три точки лежали в самой фигуре.
  await a.evaluate(() => {
    const {store, solid} = mathinn.lesson
    store.remove(...solid.items.map(o => o.id))
    store.put({id: 'solid', t: 'solid', type: 'cube', params: {}, cut: false, pts: [{e: 0, t: 0.5}, {e: 1, t: 0.5}, {e: 5, t: 0.5}]})
    solid.adopt()
  })
  check('старое сечение не потерялось', await rows(b, 'solid', 4) && await b.evaluate(() => mathinn.lesson.solid.scene.cuts.length === 1))

  const phone = await open(browsers[1], 'Вася', base + new URL(await a.evaluate(() => window.copied)).hash, {width: 390, height: 800})
  await phone.click('#enter')
  await until(phone, () => globalThis.mathinn?.mesh?.peers.size === 2, null, 45_000)
  await phone.click('[data-tab=flat]')
  await phone.waitForTimeout(500)
  await phone.tap('#flat [data-tool=alt]')
  await phone.touchscreen.tap(...await spot(phone, 'flat', 'A'))
  await phone.touchscreen.tap(...await spot(phone, 'flat', 'BC', 0.5))
  check('пальцем тоже строится', await has(a, 'flat', 'Высота AH₁ к BC'), (await names(phone, 'flat')).join(', '))
  await phone.waitForTimeout(300)
  await phone.screenshot({path: `${OUT}/phone.png`})
} catch (error) {
  console.log('FAIL', error.message)
  failed++
} finally {
  await Promise.all(browsers.map(b => b.close()))
  server?.httpServer.close()
}
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
