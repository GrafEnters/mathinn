// Слежение, замочек и поворот: npm run build && npm run test:together
// NET=mqtt, SITE=https://адрес/ работают так же, как в call.mjs
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4181)
const OUT = 'test/out/together'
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
  await a.evaluate(() => { navigator.clipboard.writeText = async text => { window.copied = text } })
  await a.click('#invite')
  const b = await open(browsers[1], 'Боря', base + new URL(await a.evaluate(() => window.copied)).hash, {width: 1200, height: 800})
  await b.click('#enter')
  check('нашли друг друга', (await Promise.all([a, b].map(p => until(p, () => globalThis.mathinn?.mesh?.peers.size === 1, null, 45_000)))).every(Boolean))
  // Точка доски -> точка экрана
  const px = (page, x, y) => page.evaluate(([x, y]) => { const {view, top} = mathinn.lesson.board; const r = top.getBoundingClientRect(); return [r.left + (x - view.x) * view.k, r.top + (y - view.y) * view.k] }, [x, y])
  const get = (page, t) => page.evaluate(t => mathinn.lesson.store.all().find(o => o.t === t), t)
  const wait = ms => a.waitForTimeout(ms)
  const put = o => a.evaluate(o => mathinn.lesson.board.add(o), o)

  // Поворот
  await put({t: 'rect', c: '#1d0c4a', w: 3, a: [-100, -50, 100, 50]})
  await a.keyboard.press('v')
  await a.mouse.click(...await px(a, -100, 0))
  const [hx, hy] = [111.5, 61.5]
  await drag(a, [await px(a, hx, hy), await px(a, -hy, hx)])
  await wait(200)
  check('жёлтый угол поворачивает на 90°', Math.abs((await get(b, 'rect')).r - Math.PI / 2) < 1e-6, String((await get(b, 'rect')).r))
  await a.mouse.move(...await px(a, -hy, hx)); await a.mouse.down(); await a.mouse.move(...await px(a, -115, 60), {steps: 5})
  await a.screenshot({path: `${OUT}/rotate.png`})
  await a.mouse.up()
  const r1 = await get(a, 'rect')
  check('и на любой угол, центр на месте', r1.r > 1.7 && r1.r < 3 && Math.abs(r1.a[0] + r1.a[2]) < 0.5, r1.r.toFixed(2))
  await a.keyboard.press('Control+z')
  // Рамка повёрнута на 90°: угол 0 стоит справа сверху, его противоположность слева снизу.
  await drag(a, [await px(a, hy, -hx), await px(a, hy * 2, -hx * 2)])
  const r2 = await get(a, 'rect')
  check('белый угол меняет размер', Math.abs(r2.a[2] - r2.a[0]) > 250 && Math.abs(r2.r - Math.PI / 2) < 1e-6, `${Math.abs(r2.a[2] - r2.a[0])}`)
  await a.keyboard.press('Control+z'); await a.keyboard.press('Control+z')
  check('отмена возвращает как было', !(await get(a, 'rect')).r)
  await put({t: 'pen', c: '#ff4d42', w: 6, p: [200, -200, 300, -200, 300, -100]})
  await put({t: 'text', x: 200, y: 100, s: 30, c: '#2f7bff', v: 'a² + b² = c²'})
  await a.keyboard.press('Control+a')
  const box = await a.evaluate(() => { const [p, r, t] = ['pen', 'rect', 'text'].map(t => mathinn.lesson.store.all().find(o => o.t === t)); return [p, r, t].map(o => o.id).length })
  await a.keyboard.press('Escape')
  check('на доске три объекта', box === 3)
  await a.mouse.click(...await px(a, 250, -200))
  await drag(a, [await px(a, 313, -87), await px(a, 187, -87)])
  await wait(200)
  const pen = await get(b, 'pen')
  check('рисунок пером тоже крутится', Math.hypot(pen.p[0] - 300, pen.p[1] + 200) < 1, pen.p.join())

  // Замочек
  await a.mouse.click(...await px(a, -100, 0))
  await a.click('#lock')
  check('замочек доходит', await until(b, () => mathinn.lesson.store.all().find(o => o.t === 'rect').lock === 1))
  await a.screenshot({path: `${OUT}/locked.png`})
  await b.keyboard.press('v')
  await drag(b, [await px(b, -100, 0), await px(b, -40, 60)])
  await b.mouse.click(...await px(b, -100, 0))
  await b.keyboard.press('Delete')
  await b.keyboard.press('e')
  await drag(b, [await px(b, -130, 0), await px(b, -70, 0)])
  await a.keyboard.press('Delete')
  await wait(200)
  const held = await get(a, 'rect')
  check('закреплённое не двигается, не стирается и не удаляется', held?.a.join() === '-100,-50,100,50' && !held.r)
  await b.click('#clear')
  check('очистка оставляет закреплённое', await count(a, 1))
  await b.keyboard.press('Control+z')
  check('остальное возвращается', await count(a, 3))
  await b.keyboard.press('v')
  await b.mouse.click(...await px(b, -100, 0))
  await b.click('#lock')
  await drag(b, [await px(b, -100, 0), await px(b, -60, 0)])
  await wait(150)
  check('после «Открепить» снова двигается', Math.abs((await get(a, 'rect')).a[0] + 60) < 1.5)
  await b.keyboard.press('Control+z'); await b.keyboard.press('Control+z')
  await wait(150)
  check('замочек отменяется как действие', (await get(a, 'rect')).lock === 1)

  // Слежение
  const sees = async (who, whom) => {
    await wait(200)
    const area = p => p.evaluate(() => { const {view, w, h} = mathinn.lesson.board; return [view.x, view.y, view.x + w / view.k, view.y + h / view.k] })
    const [m, l] = [await area(who), await area(whom)]
    const c = v => [(v[0] + v[2]) / 2, (v[1] + v[3]) / 2]
    return Math.hypot(c(m)[0] - c(l)[0], c(m)[1] - c(l)[1]) < 2 && m[0] <= l[0] + 1 && m[2] >= l[2] - 1
  }
  const pan = async (p, dx) => { await p.keyboard.press('h'); const [x, y] = await p.evaluate(() => { const r = mathinn.lesson.board.top.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2 + 90] }); await drag(p, [[x, y], [x + dx, y + 60]]) }
  await b.click('.watch')
  check('учитель видит, что за ним следят', await until(a, () => document.querySelector('.watcher')?.textContent === 'Боря следит за тобой'))
  check('сразу показывает его место', await sees(b, a))
  await pan(a, 300)
  await a.mouse.wheel(0, -300)
  check('доска едет следом', await sees(b, a))
  await a.screenshot({path: `${OUT}/leader.png`}); await b.screenshot({path: `${OUT}/follower.png`})
  await b.keyboard.press('p')
  const [mx, my] = await b.evaluate(() => { const r = mathinn.lesson.board.top.getBoundingClientRect(); return [r.x + 400, r.y + 300] })
  await drag(b, [[mx, my], [mx + 60, my + 40]])
  check('рисовать можно, не отрываясь', await b.locator('#board.following').count() === 1 && await count(a, 4))
  await pan(b, -200)
  check('подвинул сам: слежение кончилось у обоих', await b.locator('#board.following').count() === 0 && await until(a, () => !document.querySelector('.watcher')))
  await b.click('[data-tab=solid]')
  await a.waitForSelector('#solid:not([hidden])')
  await a.click('[data-tab=board]')
  await b.waitForSelector('#board:not([hidden])')
  await a.click('#call-here')
  check('глазик телепортирует и включает слежение', await until(b, () => document.querySelector('#board.following')) && await sees(b, a))
  await pan(a, -250)
  check('и ведёт дальше', await sees(b, a))
  await b.click('#call-here')
  check('позвал в ответ: теперь ведёт другой', await until(a, () => document.querySelector('#board.following') && !document.querySelector('.watcher')) && await until(b, () => !document.querySelector('#board.following') && document.querySelector('.watcher')))
  await pan(b, 150)
  check('без спора, кто ведёт', await sees(a, b))
  await a.click('.watch')
  check('кнопкой можно перестать', await until(b, () => !document.querySelector('.watcher')))
  await b.setViewportSize({width: 390, height: 800})
  await a.click('.watch')
  await wait(400)
  await b.click('#b-side')
  await wait(300)
  await b.screenshot({path: `${OUT}/phone.png`})
  await b.click('#b-leave')
  check('ушёл: подсказки пропали', await until(a, () => !document.querySelector('.follows > *') && !document.querySelector('#board.following'), null, 15_000))
  check('данные без ошибок', failed === 0)
} catch (error) {
  console.log('FAIL', error.message)
  failed++
} finally {
  await Promise.all(browsers.map(b => b.close()))
  server?.httpServer.close()
}
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
