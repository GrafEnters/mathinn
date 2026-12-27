import levelUrl from './level.worklet.js?url&no-inline'
import {setTrackProfile} from './rtc.js'

const rms = (analyser, buffer) => {
  analyser.getFloatTimeDomainData(buffer)
  let sum = 0
  for (const v of buffer) sum += v * v
  return Math.sqrt(sum / buffer.length)
}

/** Голосу хватает 40 кбит/с, на время звуков саундпада поднимаем качество. */
const VOICE = {voice: true, priority: 'high', maxBitrate: 40_000}
const VOICE_WITH_PADS = {...VOICE, maxBitrate: 96_000}

/**
 * Микшер. Наружу уходит одна постоянная дорожка (микрофон + саундпад), поэтому
 * смена микрофона не требует пересогласования. Каждый входящий поток идёт через
 * свой регулятор, он может усиливать звук выше 100%.
 *
 * микрофон -> шумодав -> ровная громкость -> лимитер -> друзьям
 * друзья -> громкость каждого -> лимитер -> колонки
 */
export class AudioEngine {
  // 48 кГц: родная частота Opus и нейросети. Firefox не умеет брать микрофон на чужой частоте.
  ctx = new AudioContext({latencyHint: 'interactive', ...(/Firefox/.test(navigator.userAgent) ? {} : {sampleRate: 48_000})})
  onquality = null
  #buffer = new Float32Array(1024)
  #remotes = new Map()
  #playing = new Set()
  #mic = []
  #leveler = null
  micStream = null

  constructor() {
    const {ctx} = this
    this.master = ctx.createGain()
    this.micGain = ctx.createGain()
    this.padGain = ctx.createGain()
    this.padMonitor = ctx.createGain()
    this.micMeter = this.#analyser()
    this.out = new MediaStreamAudioDestinationNode(ctx, {channelCount: 1, channelCountMode: 'explicit'})
    this.micGain.connect(this.micMeter)
    this.padGain.connect(this.padMonitor)
    this.padMonitor.connect(this.master)
    setTrackProfile(this.out.stream.getAudioTracks()[0], VOICE)
  }

  /** Свои обработчики загружаются отдельно. Без них звонок тоже работает, просто без выравнивания. */
  async load() {
    const {ctx} = this
    let send = this.out
    let play = ctx.destination
    try {
      await ctx.audioWorklet.addModule(levelUrl)
      send = new AudioWorkletNode(ctx, 'limiter', {outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit'})
      play = new AudioWorkletNode(ctx, 'limiter', {outputChannelCount: [2]})
      this.#leveler = new AudioWorkletNode(ctx, 'leveler', {outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit'})
      this.#leveler.connect(this.micGain)
      send.connect(this.out)
      play.connect(ctx.destination)
    } catch (error) {
      console.warn('Выравнивание громкости не запустилось', error)
    }
    this.micGain.connect(send)
    this.padGain.connect(send)
    this.master.connect(play)
  }

  #analyser() {
    const node = this.ctx.createAnalyser()
    node.fftSize = 1024
    return node
  }

  /** processing: {echo, gain, noise}, noise: true (браузер) | false | 'ai' (нейросеть) */
  async setMic(deviceId, processing) {
    const filter = processing.noise === 'ai' ? await this.#denoiser() : null
    // Пока старая дорожка открыта, Chrome отдаёт микрофон с прежней обработкой.
    this.dropMic()
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? {deviceId: {ideal: deviceId}} : {}),
        channelCount: {ideal: 1},
        echoCancellation: processing.echo,
        noiseSuppression: Boolean(processing.noise) && !filter,
        autoGainControl: processing.gain
      }
    })
    this.dropMic()
    this.micStream = stream
    this.#leveler?.port.postMessage(processing.gain)
    this.#mic = [this.ctx.createMediaStreamSource(stream), filter].filter(Boolean)
    const chain = [...this.#mic, this.#leveler ?? this.micGain]
    chain.slice(1).forEach((node, i) => chain[i].connect(node))
    return stream
  }

  /** Нейросеть RNNoise. Весит около 200 КБ, поэтому загружается, только когда её включили. */
  async #denoiser() {
    if (this.ctx.sampleRate !== 48_000) return null
    try {
      const {createDenoiser} = await import('./denoise.js')
      return await createDenoiser(this.ctx)
    } catch (error) {
      console.warn('Нейросеть не запустилась, шум убирает браузер', error)
      return null
    }
  }

  dropMic() {
    for (const node of this.#mic) {
      node.disconnect()
      node.destroy?.()
    }
    this.micStream?.getTracks().forEach(t => t.stop())
    this.#mic = []
    this.micStream = null
  }

  #ramp(param, value) {
    param.setTargetAtTime(value, this.ctx.currentTime, 0.015)
  }

  setMuted(muted) {
    this.#ramp(this.micGain.gain, muted ? 0 : 1)
  }

  setDeaf(deaf) {
    this.#ramp(this.master.gain, deaf ? 0 : 1)
  }

  setPadVolume(value) {
    this.#ramp(this.padGain.gain, value)
  }

  async setOutput(deviceId) {
    await this.ctx.setSinkId?.(deviceId ?? '')
  }

  attach(key, stream, volume) {
    this.detach(key)
    if (!stream.getAudioTracks().length) return
    // Chrome отдаёт звук WebRTC в Web Audio, только если поток играет и в медиаэлементе.
    const element = new Audio()
    element.srcObject = stream
    element.muted = true
    element.play().catch(() => {})
    const source = this.ctx.createMediaStreamSource(stream)
    const gain = this.ctx.createGain()
    gain.gain.value = volume
    const meter = this.#analyser()
    source.connect(meter)
    source.connect(gain).connect(this.master)
    this.#remotes.set(key, {element, source, gain, meter})
  }

  detach(key) {
    const remote = this.#remotes.get(key)
    if (!remote) return
    remote.element.srcObject = null
    remote.source.disconnect()
    remote.gain.disconnect()
    this.#remotes.delete(key)
  }

  setVolume(key, value) {
    const remote = this.#remotes.get(key)
    if (remote) this.#ramp(remote.gain.gain, value)
  }

  level(key) {
    const meter = key === 'me' ? this.micMeter : this.#remotes.get(key)?.meter
    return meter ? rms(meter, this.#buffer) : 0
  }

  play(buffer, onEnd) {
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.connect(this.padGain)
    this.#playing.add(source)
    this.#quality()
    source.onended = () => {
      this.#playing.delete(source)
      this.#quality()
      onEnd?.()
    }
    source.start()
  }

  #quality() {
    setTrackProfile(this.out.stream.getAudioTracks()[0], this.#playing.size ? VOICE_WITH_PADS : VOICE)
    this.onquality?.()
  }

  stopSounds() {
    for (const source of this.#playing) source.stop()
  }

  // Сигналы «зашёл» и «вышел» слышны только себе.
  chime(up) {
    const now = this.ctx.currentTime
    ;(up ? [440, 660] : [520, 350]).forEach((freq, i) => {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0, now + i * 0.1)
      gain.gain.linearRampToValueAtTime(0.09, now + i * 0.1 + 0.01)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.1 + 0.22)
      osc.connect(gain).connect(this.master)
      osc.start(now + i * 0.1)
      osc.stop(now + i * 0.1 + 0.25)
    })
  }

  close() {
    this.dropMic()
    for (const key of [...this.#remotes.keys()]) this.detach(key)
    return this.ctx.close()
  }
}
