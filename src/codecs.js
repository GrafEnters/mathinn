// Какой кодек брать для видео. На одном и том же трафике H.265 и AV1 дают картинку заметно лучше H.264.

const CODECS = {
  h265: {match: c => /h265/i.test(c.mimeType) && /profile-id=1/.test(c.sdpFmtpLine), type: 'video/H265;level-id=156;profile-id=1;tier-flag=0;tx-mode=SRST', cost: 1},
  av1: {match: c => /av1/i.test(c.mimeType), type: 'video/AV1', cost: 1},
  vp9: {match: c => /vp9/i.test(c.mimeType) && /profile-id=0/.test(c.sdpFmtpLine), cost: 1.15},
  high: {match: c => /h264/i.test(c.mimeType) && /profile-level-id=64/i.test(c.sdpFmtpLine), cost: 1.35},
  h264: {match: c => /h264/i.test(c.mimeType) && /packetization-mode=1/.test(c.sdpFmtpLine), cost: 1.5},
  vp8: {match: c => /vp8/i.test(c.mimeType), cost: 1.6}
}

/** Во сколько раз больше битрейта нужно кодеку ради той же картинки. */
export const costOf = codec => Object.values(CODECS).find(({match}) => match(codec))?.cost ?? 1.5

const onCard = async type => {
  try {
    const {supported, powerEfficient} = await navigator.mediaCapabilities.encodingInfo({
      type: 'webrtc', video: {contentType: type, width: 1920, height: 1080, framerate: 60, bitrate: 6_000_000}
    })
    return supported && powerEfficient
  } catch {
    return false
  }
}

let card
/**
 * Движение: только то, что кодирует видеокарта, чтобы не отбирать процессор у игры.
 * Текст: AV1, для экрана с буквами он в разы экономнее всех, а процессору при 15 к/с легко.
 */
export async function codecOrder(hint) {
  card ??= Promise.all([onCard(CODECS.h265.type), onCard(CODECS.av1.type)])
  const [h265, av1] = await card
  return hint === 'detail'
    ? ['av1', h265 && 'h265', 'vp9', 'high', 'h264', 'vp8'].filter(Boolean)
    : [h265 && 'h265', av1 && 'av1', 'high', 'h264', 'vp9', 'vp8'].filter(Boolean)
}

/** Те же кодеки браузера, но в нашем порядке. Незнакомые (rtx и прочие) остаются в конце. */
export function sortCodecs(all, order) {
  const known = order.flatMap(name => all.filter(CODECS[name].match))
  return [...new Set([...known, ...all])]
}

export const pickCodec = (all, order, broken) =>
  order.filter(name => !broken?.has(name)).map(name => ({name, codec: all.find(CODECS[name].match)})).find(c => c.codec) ?? null
