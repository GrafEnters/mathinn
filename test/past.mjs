// Прошлые уроки на экране создания: npm run build && npm run test:past
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4183)
await mkdir('test/out/past', {recursive: true})
const server = process.env.SITE ? null : await preview({preview: {port, strictPort: true}})
const base = `${process.env.SITE ?? `http://localhost:${port}/`}?debug`
const browser = await chromium.launch({channel: process.env.CHANNEL ?? 'chrome', args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio']})
let failed = 0
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`); if (!ok) failed++ }
const person = async (name, url) => {
  const context = await browser.newContext({viewport: {width: 1280, height: 760}, permissions: ['microphone', 'camera']})
  const page = await context.newPage()
  page.on('pageerror', e => { console.log('ошибка страницы:', e.stack); failed++ })
  page.on('dialog', d => d.accept())
  await page.goto(url)
  await page.fill('#name', name)
  return page
}
const inside = page => page.waitForFunction(() => globalThis.mathinn?.lesson && !document.querySelector('#call').hidden && document.querySelector('#stage .tile'))
const outside = page => page.waitForSelector('#lobby:not([hidden])')
const titles = page => page.locator('#past-list .open b').allTextContents()
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

try {
  const a = await person('Аня', base)
  check('у новичка списка нет', await a.locator('#past').isHidden())

  await a.click('#enter'); await inside(a)
  await a.click('#home'); await outside(a)
  check('пустой урок не запоминается', await a.locator('#past').isHidden())

  await a.click('#enter'); await inside(a)
  const room = await a.evaluate(() => location.hash)
  const board = await a.locator('#board').boundingBox()
  await a.mouse.move(board.x + 200, board.y + 200); await a.mouse.down(); await a.mouse.move(board.x + 400, board.y + 300, {steps: 6}); await a.mouse.up()
  const b = await person('<b>Боря</b>', base + room)
  check('ученик по ссылке списка не видит', await b.locator('#past').isHidden() && await b.locator('#all-lessons').isHidden())
  await b.click('#enter')
  await a.waitForFunction(() => mathinn.mesh.peers.size === 1, null, {timeout: 45_000})
  await a.waitForTimeout(300)
  await a.click('#b-leave'); await outside(a)
  check('после выхода урок назван в приглашении', (await a.textContent('#lobby-text')).startsWith('<b>Боря</b>.'))
  await a.click('#all-lessons')
  check('урок в списке, назван по ученику', same(await titles(a), ['<b>Боря</b>']))
  check('видно, когда он был', /^сегодня, \d\d:\d\d$/.test(await a.textContent('#past-list small')))

  await a.click('#past-list .rename')
  await a.keyboard.type('Боря, 8 класс'); await a.keyboard.press('Enter')
  check('подписан, а урок не начался', same(await titles(a), ['Боря, 8 класс']) && await a.locator('#call').isHidden())
  await a.click('#past-list .rename'); await a.keyboard.type('!!!'); await a.keyboard.press('Escape')
  check('Esc не меняет название', same(await titles(a), ['Боря, 8 класс']))
  await a.reload()
  check('название пережило перезагрузку', same(await titles(a), ['Боря, 8 класс']))
  await a.screenshot({path: 'test/out/past/list.png'})

  await a.click('#past-list .open'); await inside(a)
  check('вход одним нажатием в ту же комнату', await a.evaluate(() => location.hash) === room)
  check('доска на месте', await a.waitForFunction(() => mathinn.lesson.store.all().some(o => o.t === 'pen'), null, {timeout: 5000}).then(() => true, () => false))
  await a.waitForFunction(() => mathinn.mesh?.peers.size === 1, null, {timeout: 45_000})
  await a.waitForTimeout(200)
  await a.goBack(); await outside(a)
  check('«Назад» возвращает к списку', same(await titles(a), ['Боря, 8 класс']))

  // Подготовленный заранее урок: никто не пришёл, но на доске уже есть фигура.
  await a.click('#enter'); await inside(a)
  await a.evaluate(() => mathinn.lesson.store.put({id: 'x', t: 'text', x: 0, y: 0, s: 30, c: '#1d0c4a', v: 'план'}))
  await a.click('#home'); await outside(a)
  check('новый урок сверху', same(await titles(a), ['Урок без названия', 'Боря, 8 класс']))

  // Список завели позже досок: старые уроки должны найтись сами.
  await a.waitForTimeout(300)
  await a.evaluate(() => localStorage.removeItem('mathinn-lessons'))
  await a.reload()
  await a.waitForSelector('#past-list li')
  check('старые уроки нашлись по доскам', (await titles(a)).length === 2)

  await a.click('#past-list .rename'); await a.click('#past-list .naming .plain')
  check('урок убирается из списка', (await titles(a)).length === 1)
  await a.fill('#name', ''); await a.click('#past-list .open')
  check('без имени не пускает и адрес не меняет', await a.evaluate(() => location.hash) === '' && await a.locator('#call').isHidden())
} catch (error) {
  console.log('FAIL', error.stack); failed++
}
await browser.close()
await server?.close()
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
