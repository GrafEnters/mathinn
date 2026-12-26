import {setTrackProfile} from './rtc.js'

const rms = (analyser, buffer) => {
  analyser.getFloatTimeDomainData(buffer)
  let sum = 0
  for (const v of buffer) sum += v * v
  return Math.sqrt(sum / buffer.length)
}

/**
 * Микшер. Наружу уходит одна постоянная дорожка (микрофон + саундпад), поэтому
 * смена микрофона не требует пересогласования. Каждый входящий поток идёт через
 * свой регулятор, он может усиливать звук выше 100%.
 */
export class AudioEngine {
  ctx = new AudioContext({latencyHint: 'interactive'})
  #buffer = new Float32Array(1024)
  #remotes = new Map()
  #playing = new Set()
  #micSource = null
  micStream = null

  constructor() {
    const {ctx} = this
    this.master = ctx.createGain()
    this.master.connect(ctx.destination)
    this.micGain = ctx.createGain()
    this.padGain = ctx.createGain()
    this.padMonitor = ctx.createGain()
    this.micMeter = this.#analyser()
    this.out = ctx.createMediaStreamDestination()
    // Лимитер, чтобы громкие звуки поверх голоса не хрипели.
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -6
    limiter.ratio.value = 12
    limiter.attack.value = 0.003
    limiter.release.value = 0.15
    this.micGain.connect(this.micMeter)
    this.micGain.connect(limiter)
    this.padGain.connect(limiter)
    limiter.connect(this.out)
    this.padGain.connect(this.padMonitor)
    this.padMonitor.connect(this.master)
    setTrackProfile(this.out.stream.getAudioTracks()[0], {maxBitrate: 128_000})
  }

  #analyser() {
    const node = this.ctx.createAnalyser()
    node.fftSize = 1024
    return node
  }

  async setMic(deviceId, processing) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId ? {deviceId: {ideal: deviceId}} : {}),
        echoCancellation: processing.echo,
        noiseSuppression: processing.noise,
        autoGainControl: processing.gain
      }
    })
    this.dropMic()
    this.micStream = stream
    this.#micSource = this.ctx.createMediaStreamSource(stream)
    this.#micSource.connect(this.micGain)
    return stream
  }

  dropMic() {
    this.#micSource?.disconnect()
    this.micStream?.getTracks().forEach(t => t.stop())
    this.#micSource = this.micStream = null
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
    source.onended = () => {
      this.#playing.delete(source)
      onEnd?.()
    }
    source.start()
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
