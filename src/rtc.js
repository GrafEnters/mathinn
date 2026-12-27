import {costOf, pickCodec, sortCodecs} from './codecs.js'

// Настройки кодеков поверх обычного RTCPeerConnection.
// Голос: моно, 40 кбит/с, в тишине почти ничего не шлём, при потерях добавляем запас.
// Звук игры: стерео на высоком битрейте.

const OPUS = {
  voice: {stereo: '0', maxaveragebitrate: '128000', useinbandfec: '1', usedtx: '1'},
  music: {stereo: '1', maxaveragebitrate: '192000', useinbandfec: '1', usedtx: '0'},
  // Что готовы принимать сами
  local: {stereo: '1', 'sprop-stereo': '1', maxaveragebitrate: '192000', useinbandfec: '1'}
}

const payloadOf = (section, codec) => section.match(new RegExp(`a=rtpmap:(\\d+) ${codec}/48000`, 'i'))?.[1]

function tuneAudio(section, style) {
  const opus = payloadOf(section, 'opus')
  if (!opus) return section
  const red = payloadOf(section, 'red')
  return section
    .replace(new RegExp(`a=fmtp:${opus} (.*)`), (_, line) => {
      const params = Object.fromEntries(line.trim().split(';').map(p => p.trim().split('=')))
      return `a=fmtp:${opus} ` + Object.entries({...params, ...OPUS[style]}).map(([k, v]) => `${k}=${v}`).join(';')
    })
    // Звук не участвует в замерах канала: иначе при потерях браузер шлёт впустую сотни кбит/с проб.
    .replace(/a=rtcp-fb:\d+ transport-cc\r\n/g, '')
    .replace(/a=extmap:\S+ \S*(transport-wide-cc|abs-send-time|ssrc-audio-level)\S*\r\n/g, '')
    // Первым стоит кодек, которым будем отправлять.
    .replace(/^(m=audio \S+ \S+ )(.*)/, (line, head, list) => {
      if (!red || style === 'local') return line
      const rest = list.trim().split(' ').filter(p => p !== red && p !== opus)
      return head + [...(style === 'voice' ? [red, opus] : [opus, red]), ...rest].join(' ')
    })
}

// Видео начинает не с 300 кбит/с, а сразу с 1 Мбит/с: картинка чёткая с первой секунды.
const tuneVideo = section => section.replace(/^a=fmtp:(\d+) (?!apt=)(.*)$/gm, (line, id, params) =>
  /x-google-start-bitrate/.test(params) ? line : `a=fmtp:${id} ${params.trim()};x-google-start-bitrate=1000\r`)

const tuneSdp = (sdp, styleOf) => sdp.split(/(?=^m=)/m).map(section => {
  if (section.startsWith('m=audio')) return tuneAudio(section, styleOf(section.match(/a=mid:(\S+)/)?.[1]))
  return section.startsWith('m=video') && styleOf !== mine ? tuneVideo(section) : section
}).join('')
const mine = () => 'local'

// track -> {maxBitrate, codecs, degradation, voice, priority}
const profiles = new WeakMap()

export const setTrackProfile = (track, profile) => profiles.set(track, profile)

// sender -> {paused, height, limit, rung, broken, codec}. Настройки одного отправителя меняются
// строго по очереди, иначе браузер отбросит одну из правок.
const states = new WeakMap()
const queues = new WeakMap()

const stateOf = sender => {
  if (!states.has(sender)) states.set(sender, {paused: false, height: 0, limit: 0, rung: 0, broken: new Set(), codec: ''})
  return states.get(sender)
}

// Кадр уменьшаем сами: браузер делает это слишком рано, а H.265 держит 1080p уже на 1,5 Мбит/с.
// Второе число: сколько бит/с нужно для 1080p60 в H.265, прежде чем уменьшать дальше.
const RUNGS = [[1, 1_500_000], [1.5, 700_000], [2, 300_000], [3, 0]]

export function rungFor(bitrate, now) {
  const fit = RUNGS.findIndex(([, need]) => bitrate >= need)
  // Вверх только с запасом, чтобы размер не прыгал туда-сюда.
  return fit < now && bitrate < RUNGS[now - 1][1] * 1.3 ? now : Math.max(fit, now > fit ? now - 1 : 0)
}

/** Во сколько раз уменьшить кадр, чтобы он всё ещё был не меньше окна у друга. */
export function scaleFor(source, shown) {
  if (!source || !shown) return 1
  return [4, 3, 2, 1.5].find(k => source / k >= shown * 0.97) ?? 1
}

/**
 * paused: друг свернул вкладку, видео для него не кодируем и не отправляем.
 * height: какой высоты картинка у него на экране, в пикселях.
 * limit: потолок битрейта, когда каналу тесно. rung: ступень уменьшения кадра из RUNGS.
 */
export function applyProfile(sender, patch) {
  const state = Object.assign(stateOf(sender), patch)
  const run = async () => {
    const profile = sender.track && profiles.get(sender.track)
    if (!profile) return
    const params = sender.getParameters()
    const [encoding] = params.encodings ?? []
    if (!encoding) return
    encoding.maxBitrate = profile.maxBitrate
    if (profile.priority) encoding.priority = encoding.networkPriority = profile.priority
    if (profile.degradation) params.degradationPreference = profile.degradation
    if (sender.track.kind === 'video') {
      const choice = profile.codecs && pickCodec(params.codecs ?? [], profile.codecs, state.broken)
      if (choice) {
        const {mimeType, clockRate, sdpFmtpLine} = choice.codec
        encoding.codec = {mimeType, clockRate, ...(sdpFmtpLine ? {sdpFmtpLine} : {})}
        state.codec = choice.name
      }
      const ladder = profile.degradation === 'maintain-framerate' && ['h265', 'av1', 'high'].includes(state.codec)
      if (ladder) params.degradationPreference = 'maintain-framerate-and-resolution'
      state.ladder = ladder
      const scale = Math.max(scaleFor(sender.track.getSettings().height, state.height), ladder ? RUNGS[state.rung][0] : 1)
      encoding.active = !state.paused
      encoding.scaleResolutionDownBy = scale
      // Вчетверо меньше точек требуют примерно втрое меньше трафика.
      state.cost = choice ? costOf(choice.codec) : 1.5
      state.max = profile.maxBitrate * state.cost / scaleFor(sender.track.getSettings().height, state.height) ** 1.6
      encoding.maxBitrate = Math.round(state.limit ? Math.min(state.limit, state.max) : state.max)
    }
    try {
      await sender.setParameters(params)
    } catch (error) {
      if (params.degradationPreference !== 'maintain-framerate-and-resolution') throw error
      params.degradationPreference = 'maintain-framerate' // старый браузер такого режима не знает
      await sender.setParameters(params)
    }
  }
  const next = (queues.get(sender) ?? Promise.resolve()).then(run).catch(error => console.warn('Настройки дорожки не приняты', error))
  queues.set(sender, next)
  return next
}

/**
 * Кадры есть, а кодировщик молчит: видеокарта занята или не справилась. У H.265 программной
 * замены нет, картинка просто замерла бы, поэтому берём следующий кодек из списка.
 */
async function watchEncoder(sender) {
  const state = stateOf(sender)
  const stats = [...(await sender.getStats()).values()]
  const seen = stats.find(s => s.type === 'media-source')?.frames ?? 0
  const done = stats.find(s => s.type === 'outbound-rtp')?.framesEncoded ?? 0
  const before = state.frames
  state.frames = {seen, done}
  const stuck = before && !state.paused && sender.track?.readyState === 'live' && seen - before.seen > 10 && done === before.done
  state.stuck = stuck ? (state.stuck ?? 0) + 1 : 0
  if (state.stuck < 4 || !state.codec) return
  console.warn(`Кодек ${state.codec} не справился, берём следующий`)
  state.broken.add(state.codec)
  state.stuck = 0
  await applyProfile(sender)
}

/** Сколько прошлых кусочков голоса повторять. Начинаем с одного, пока не знаем связь. */
class Spare {
  depth = 1
  #calm = 0
  #worker = new Worker(new URL('./red.worker.js', import.meta.url), {type: 'module'})

  attach(sender) {
    sender.transform = new RTCRtpScriptTransform(this.#worker)
  }

  /** loss: доля потерь по отчёту друга. Поднимаем сразу, снимаем после 20 секунд покоя. */
  update(loss, now = performance.now()) {
    const want = loss >= 0.08 ? 2 : loss >= 0.01 ? 1 : 0
    if (want >= this.depth) this.#calm = now
    if (want < this.depth && now - this.#calm < 20_000) return
    if (want === this.depth) return
    this.#calm = now
    this.depth = want
    this.#worker.postMessage(want)
  }

  close() {
    this.#worker.terminate()
  }
}

export class TunedPeerConnection extends RTCPeerConnection {
  spare = null
  #ping = Infinity // лучший пинг за звонок, секунды
  #wait = 0
  #cap = 0 // потолок для всего видео, пока каналу тесно

  addTrack(track, ...streams) {
    const sender = super.addTrack(track, ...streams)
    const profile = profiles.get(track)
    if (profile?.voice && !this.spare && 'RTCRtpScriptTransform' in globalThis) {
      this.spare = new Spare()
      this.spare.attach(sender)
    }
    const all = profile?.codecs && globalThis.RTCRtpReceiver?.getCapabilities?.('video')?.codecs
    const transceiver = all && this.getTransceivers().find(t => t.sender === sender)
    if (transceiver?.setCodecPreferences) {
      try {
        transceiver.setCodecPreferences(sortCodecs(all, profile.codecs))
      } catch {
        // Останется порядок кодеков по умолчанию.
      }
    }
    return sender
  }

  /** Раз в секунду: нужен ли голосу запас, не тесно ли каналу и живо ли видео. */
  async adapt() {
    const senders = this.getSenders()
    const voice = this.spare && senders.find(s => profiles.get(s.track)?.voice)
    if (voice) {
      for (const s of (await voice.getStats()).values()) {
        if (s.type === 'remote-inbound-rtp' && s.fractionLost != null) this.spare.update(s.fractionLost)
      }
    }
    const video = senders.filter(s => s.track?.kind === 'video' && !stateOf(s).paused)
    if (!video.length) return
    await this.#watchLink(video)
    await Promise.all(video.map(watchEncoder))
  }

  /**
   * Пинг вырос, значит, наше же видео забило канал и голос стоит за ним в очереди.
   * Сразу опускаем видео ниже ширины канала, а потом понемногу возвращаем.
   */
  async #watchLink(video) {
    const stats = [...(await this.getStats()).values()]
    const free = stats.find(s => s.type === 'candidate-pair' && s.nominated && s.availableOutgoingBitrate)?.availableOutgoingBitrate
    const pings = stats.filter(s => s.type === 'remote-inbound-rtp' && s.kind === 'video' && s.roundTripTime).map(s => s.roundTripTime)
    if (!free || !pings.length) return
    const ping = Math.min(...pings)
    this.#ping = Math.min(this.#ping + 0.0005, ping)
    const total = video.reduce((sum, s) => sum + (stateOf(s).max ?? 0), 0)
    this.#wait = Math.max(0, this.#wait - 1)
    if (ping > this.#ping + 0.06) {
      // Очередь рассасывается не мгновенно: следующее сокращение не раньше чем через 4 секунды.
      if (!this.#wait) {
        this.#cap = Math.max(200_000, free * 0.8)
        this.#wait = 4
      }
    } else if (this.#cap) this.#cap = this.#cap * 1.1 > total ? 0 : this.#cap * 1.1
    const budget = this.#cap ? Math.min(this.#cap, free) : free
    for (const sender of video) {
      const state = stateOf(sender)
      if (!state.max) continue
      const share = budget * state.max / total
      const {height = 1080, frameRate = 60} = sender.track.getSettings()
      // Меньше кадр и реже кадры, меньше нужно бит.
      const weight = state.cost * (height / 1080) ** 1.6 * (Math.min(60, frameRate) / 60) ** 0.6
      const want = rungFor(share / weight, state.rung)
      state.lower = want > state.rung ? (state.lower ?? 0) + 1 : 0
      const rung = want > state.rung && state.lower < 3 ? state.rung : want
      const limit = this.#cap ? Math.round(share) : 0
      if (rung !== state.rung || limit !== state.limit) applyProfile(sender, {rung, limit})
    }
  }

  async setLocalDescription(description) {
    if (description?.type === 'rollback') return super.setLocalDescription(description)
    let desc = description
    if (!desc?.sdp) {
      desc = this.signalingState === 'have-remote-offer' ? await this.createAnswer() : await this.createOffer()
    }
    return super.setLocalDescription({type: desc.type, sdp: tuneSdp(desc.sdp, mine)})
  }

  async setRemoteDescription(description) {
    if (!description?.sdp) return super.setRemoteDescription(description)
    // Описание друга задаёт, как кодируем мы. Микрофон публикуется первым, поэтому без дорожки это голос.
    const style = mid => {
      const track = this.getTransceivers().find(t => t.mid === mid)?.sender.track
      return !track || profiles.get(track)?.voice ? 'voice' : 'music'
    }
    await super.setRemoteDescription({type: description.type, sdp: tuneSdp(description.sdp, style)})
    // Кодек и битрейт ставим сразу после согласования, пока не ушёл первый кадр.
    if (this.signalingState === 'stable') for (const sender of this.getSenders()) applyProfile(sender)
  }

  close() {
    this.spare?.close()
    super.close()
  }
}
