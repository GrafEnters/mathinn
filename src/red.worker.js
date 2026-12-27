// Запас от потерь (RED, RFC 2198): вместе со свежим кусочком голоса едут один-два прошлых.
// Браузер умеет только «всегда один». Здесь глубина меняется на ходу: связь чистая, запаса нет.

let depth = 1

onmessage = ({data}) => { depth = data }

/** Последний блок пакета RED, то есть свежий звук. null, если пакет не разобрать. */
function fresh(data) {
  let at = 0
  let skip = 0
  while (data[at] & 0x80) {
    skip += (data[at + 2] & 3) << 8 | data[at + 3]
    at += 4
  }
  return at + 1 + skip <= data.length ? {type: data[at], body: data.slice(at + 1 + skip)} : null
}

onrtctransform = ({transformer}) => {
  const past = []
  transformer.readable.pipeThrough(new TransformStream({
    transform(frame, controller) {
      const {mimeType} = frame.getMetadata()
      const now = /red$/i.test(mimeType ?? '') && fresh(new Uint8Array(frame.data))
      if (now) {
        const time = frame.getMetadata().rtpTimestamp
        // Пакеты тишины не повторяем. Поля заголовка: 14 бит на сдвиг времени, 10 на длину.
        const spare = past.slice(Math.max(0, past.length - depth))
          .map(p => ({...p, ago: time - p.time >>> 0}))
          .filter(p => p.body.length > 3 && p.body.length < 1024 && p.ago > 0 && p.ago < 16384)
        const size = spare.reduce((sum, p) => sum + 4 + p.body.length, 1 + now.body.length)
        const out = new Uint8Array(size)
        let at = 0
        for (const {ago, body} of spare) {
          out.set([0x80 | now.type, ago >> 6, (ago & 63) << 2 | body.length >> 8, body.length & 255], at)
          at += 4
        }
        out[at++] = now.type
        for (const {body} of [...spare, now]) {
          out.set(body, at)
          at += body.length
        }
        past.push({time, body: now.body})
        if (past.length > 2) past.shift()
        frame.data = out.buffer
      }
      controller.enqueue(frame)
    }
  })).pipeTo(transformer.writable).catch(() => {})
}
