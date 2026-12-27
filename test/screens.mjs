// Телефоны, складные, лежачие и огромные экраны: ничего не вылезает за край и не наезжает.
// npm run build && npm run test:screens
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright-core'
import {preview} from 'vite'

const port = Number(process.env.PORT ?? 4186)
const OUT = 'test/out/screens'
await mkdir(OUT, {recursive: true})
const server = await preview({preview: {port, strictPort: true}})
const browser = await chromium.launch({
  channel: process.env.CHANNEL ?? 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio']
})
const SIZES = [[280, 653], [320, 568], [360, 740], [390, 844], [568, 320], [740, 360], [844, 390], [768, 1024], [1024, 600], [1366, 768], [2560, 1080], [3840, 2160]]
let failed = 0

const audit = () => {
  const bad = new Set()
  const scope = document.querySelector('dialog[open]') ?? document.body
  const name = e => e.id || e.title || e.textContent.trim().slice(0, 20)
  const scrolls = e => {
    for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      if (/auto|scroll/.test(getComputedStyle(p).overflow)) return true
    }
  }
  const list = [...scope.querySelectorAll('button, input, select, summary, h1, h2')]
    .filter(e => e.checkVisibility({visibilityProperty: true}) && !scrolls(e)).map(e => [e, e.getBoundingClientRect()])
  for (const [e, r] of list) {
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.add(`за краем: ${name(e)}`)
  }
  const buttons = list.filter(([e]) => e.matches('button'))
  buttons.forEach(([e, r], i) => {
    for (const [f, q] of buttons.slice(i + 1)) {
      if (Math.min(r.right, q.right) - Math.max(r.left, q.left) > 3 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3) bad.add(`наезд: ${name(e)} и ${name(f)}`)
    }
  })
  const tools = [...document.querySelectorAll('.tools button')].filter(e => e.checkVisibility()).map(e => e.getBoundingClientRect())
  for (const tile of document.querySelectorAll('#stage .tile')) {
    const q = tile.getBoundingClientRect()
    if (tile.checkVisibility({visibilityProperty: true}) && tools.some(r => Math.min(r.right, q.right) - Math.max(r.left, q.left) > 3 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 3)) bad.add('лицо закрывает инструменты')
  }
  const lobby = document.querySelector('#lobby')
  if (lobby.checkVisibility()) {
    lobby.scrollTop = 0
    if (document.querySelector('.bubble').getBoundingClientRect().top < 0) bad.add('до верха формы не долистать')
  }
  if (document.documentElement.scrollWidth > innerWidth) bad.add('прокрутка вбок')
  return [...bad]
}

try {
  await Promise.all(SIZES.map(async ([width, height]) => {
    const phone = Math.min(width, height) < 500
    const context = await browser.newContext({viewport: {width, height}, isMobile: phone, hasTouch: phone, deviceScaleFactor: phone ? 2 : 1, permissions: ['microphone', 'camera']})
    const page = await context.newPage()
    const bad = []
    page.on('pageerror', e => bad.push(e.message))
    const look = async state => {
      await page.waitForTimeout(400)
      bad.push(...(await page.evaluate(audit)).map(b => `${state}: ${b}`))
      await page.screenshot({path: `${OUT}/${width}x${height}-${state}.png`, scale: 'css'})
    }
    await page.goto(`http://localhost:${port}/?debug&net=mqtt`)
    await page.fill('#name', 'Константин')
    await look('вход')
    await page.evaluate(() => localStorage.setItem('mathinn-lessons', JSON.stringify(['Петя, 8 класс, подготовка к олимпиаде', '', 'Маша', '', 'Геометрия', 'Дроби'].map((title, i) => {
      const room = `${i}`.repeat(8) + '.' + `${i}`.repeat(24)
      return {room, hash: room, title, people: i === 1 ? ['Боря'] : [], at: Date.now() - i * 9e7}
    }))))
    await page.reload()
    await page.fill('#name', 'Константин')
    await look('прошлые')
    await page.click('#past-list .rename')
    await look('название')
    await page.keyboard.press('Escape')
    await page.click('[data-open=settings]')
    await look('настройки')
    await page.click('#settings button[value=""]')
    await page.click('#enter')
    await page.waitForSelector('#call:not([hidden])')
    const side = open => page.evaluate(open => {
      if (document.querySelector('#call').classList.contains('no-side') === open) document.querySelector('#b-side').click()
    }, open)
    await side(false)
    await look('звонок')
    await page.click('[data-tab=flat]')
    await look('плоские')
    await page.click('[data-tab=solid]')
    await look('фигуры')
    await side(true)
    await look('чат')
    await context.close()
    if (bad.length) failed++
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${width}×${height} ${bad.join('; ')}`)
  }))
} catch (error) {
  console.log('FAIL', error.message)
  failed++
} finally {
  await browser.close()
  server.httpServer.close()
}
console.log(failed ? `Провалено: ${failed}` : 'Всё прошло')
process.exit(failed ? 1 : 0)
