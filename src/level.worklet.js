// Обработка звука в аудиопотоке браузера: ровная громкость голоса и защита от хрипа.

const db = power => 10 * Math.log10(power + 1e-12)

/** Подтягивает тихого и прижимает громкого до одной громкости. В паузах усиление не растёт. */
registerProcessor('leveler', class extends AudioWorkletProcessor {
  constructor() {
    super()
    this.target = -21 // дБ, средняя громкость речи
    this.voice = null
    this.power = 0
    this.floor = -70
    this.gain = 0
    this.low = 0
    this.enabled = true
    this.port.onmessage = ({data}) => { this.enabled = data }
  }

  process([input], [output]) {
    const x = input[0]
    const y = output[0]
    if (!x) return true
    // Гул ниже ~100 Гц в расчёт не берём: ухо его почти не слышит.
    let sum = 0
    for (let i = 0; i < x.length; i++) {
      this.low += 0.013 * (x[i] - this.low)
      sum += (x[i] - this.low) ** 2
    }
    const step = x.length / sampleRate
    this.power += (sum / x.length - this.power) * Math.min(1, step / 0.05)
    const level = db(this.power)
    this.floor = level < this.floor ? level : Math.min(-45, this.floor + 1.5 * step)
    const speaking = level > -55 && level > this.floor + 10
    if (speaking) {
      this.voice ??= level
      this.voice += (level - this.voice) * step / (level > this.voice ? 0.4 : 1.5)
    }
    const want = this.enabled && this.voice != null ? Math.max(-15, Math.min(18, this.target - this.voice)) : 0
    const before = this.gain
    if (speaking || !this.enabled) this.gain += Math.max(-25 * step, Math.min(10 * step, want - this.gain))
    let g = 10 ** (before / 20)
    const slope = (10 ** (this.gain / 20) - g) / x.length
    for (let i = 0; i < x.length; i++) y[i] = x[i] * (g += slope)
    return true
  }
})

/** Лимитер с заглядыванием вперёд на 2 мс: пик гасится до того, как прозвучит, без хрипа. */
registerProcessor('limiter', class extends AudioWorkletProcessor {
  constructor() {
    super()
    this.ceiling = 0.89 // -1 дБ
    this.size = Math.round(sampleRate * 0.002)
    this.lines = [new Float32Array(this.size), new Float32Array(this.size)]
    this.at = 0
    this.gain = 1
    this.hold = 0
    this.want = 1
    this.release = 1 - Math.exp(-1 / (sampleRate * 0.12))
  }

  process([input], [output]) {
    const count = output[0].length
    for (let i = 0; i < count; i++) {
      let peak = 0
      for (let c = 0; c < output.length; c++) peak = Math.max(peak, Math.abs(input[c]?.[i] ?? input[0]?.[i] ?? 0))
      const need = peak > this.ceiling ? this.ceiling / peak : 1
      if (need <= this.want) {
        this.want = need
        this.hold = this.size
        this.slope = Math.max(this.slope ?? 0, (this.gain - need) / this.size)
      } else if (this.hold > 0) this.hold--
      else {
        this.want += (1 - this.want) * this.release
        this.slope = 0
      }
      this.gain = this.gain > this.want ? Math.max(this.want, this.gain - this.slope) : this.want
      for (let c = 0; c < output.length; c++) {
        const line = this.lines[c]
        const out = line[this.at] * this.gain
        output[c][i] = Math.max(-this.ceiling, Math.min(this.ceiling, out))
        line[this.at] = input[c]?.[i] ?? input[0]?.[i] ?? 0
      }
      this.at = (this.at + 1) % this.size
    }
    return true
  }
})
