// Настройки кодеков поверх обычного RTCPeerConnection.
// По умолчанию браузер жмёт звук в моно на низком битрейте: для голоса хорошо, для звука игры плохо.

const OPUS_EXTRA = {stereo: '1', 'sprop-stereo': '1', maxaveragebitrate: '192000', useinbandfec: '1'}

export function tuneOpus(sdp) {
  const payload = sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1]
  if (!payload) return sdp
  return sdp.replace(new RegExp(`a=fmtp:${payload} (.*)`, 'g'), (_, line) => {
    const params = Object.fromEntries(line.trim().split(';').map(p => p.trim().split('=')))
    return `a=fmtp:${payload} ` + Object.entries({...params, ...OPUS_EXTRA}).map(([k, v]) => `${k}=${v}`).join(';')
  })
}

// track -> {maxBitrate, codec, degradation}
const profiles = new WeakMap()

export const setTrackProfile = (track, profile) => profiles.set(track, profile)

// Настройки одного отправителя меняются строго по очереди, иначе браузер отбросит одну из правок.
const queues = new WeakMap()

/** paused: друг свернул вкладку, видео для него не кодируем и не отправляем. */
export function applyProfile(sender, paused = false) {
  const run = async () => {
    const profile = sender.track && profiles.get(sender.track)
    if (!profile) return
    const params = sender.getParameters()
    if (!params.encodings?.length) return
    params.encodings[0].maxBitrate = profile.maxBitrate
    params.encodings[0].active = !(paused && sender.track.kind === 'video')
    if (profile.degradation) params.degradationPreference = profile.degradation
    await sender.setParameters(params)
  }
  const next = (queues.get(sender) ?? Promise.resolve()).then(run).catch(() => {})
  queues.set(sender, next)
  return next
}

export class TunedPeerConnection extends RTCPeerConnection {
  addTrack(track, ...streams) {
    const sender = super.addTrack(track, ...streams)
    const codec = profiles.get(track)?.codec
    const all = codec && globalThis.RTCRtpReceiver?.getCapabilities?.('video')?.codecs
    const transceiver = all && this.getTransceivers().find(t => t.sender === sender)
    if (transceiver?.setCodecPreferences) {
      const wanted = c => c.mimeType.toLowerCase() === codec
      try {
        transceiver.setCodecPreferences([...all.filter(wanted), ...all.filter(c => !wanted(c))])
      } catch {
        // Останется порядок кодеков по умолчанию.
      }
    }
    return sender
  }

  async setLocalDescription(description) {
    if (description?.type === 'rollback') return super.setLocalDescription(description)
    let desc = description
    if (!desc?.sdp) {
      desc = this.signalingState === 'have-remote-offer' ? await this.createAnswer() : await this.createOffer()
    }
    return super.setLocalDescription({type: desc.type, sdp: tuneOpus(desc.sdp)})
  }

  setRemoteDescription(description) {
    return super.setRemoteDescription(
      description?.sdp ? {type: description.type, sdp: tuneOpus(description.sdp)} : description
    )
  }
}
