import {MQTT_URLS, NOSTR_URLS, STUN_URLS} from './config.js'

const opens = (url, protocol) => new Promise(resolve => {
  let socket
  const finish = ok => {
    clearTimeout(timer)
    try { socket?.close() } catch {}
    resolve(ok)
  }
  const timer = setTimeout(() => finish(false), 8000)
  try {
    socket = new WebSocket(url.replace(/\/\/[^/@]+@/, '//'), protocol)
    socket.onopen = () => finish(true)
    socket.onerror = () => finish(false)
  } catch {
    finish(false)
  }
})

const count = async (urls, protocol) =>
  (await Promise.all(urls.map(url => opens(url, protocol)))).filter(Boolean).length

const gather = (iceServers, policy = 'all') => new Promise(resolve => {
  const found = []
  const pc = new RTCPeerConnection({iceServers, iceTransportPolicy: policy})
  const finish = () => {
    clearTimeout(timer)
    pc.close()
    resolve(found)
  }
  const timer = setTimeout(finish, 9000)
  pc.onicecandidate = ({candidate}) => {
    if (!candidate) finish()
    else if (candidate.candidate) found.push(candidate)
  }
  pc.createDataChannel('check')
  pc.createOffer().then(offer => pc.setLocalDescription(offer)).catch(finish)
})

/** Проверка этого компьютера до звонка. Адреса наружу не отдаёт, в отчёт они не попадают. */
export async function checkNetwork(turn) {
  const [nostr, mqtt, stun, relay] = await Promise.all([
    count(NOSTR_URLS),
    count(MQTT_URLS, 'mqtt'),
    gather([{urls: STUN_URLS}]),
    turn ? gather([turn], 'relay') : null
  ])
  const outside = stun.filter(c => c.type === 'srflx' && c.protocol === 'udp')
  const v4 = list => list.filter(c => !c.address?.includes(':')).length
  // Если для одного и того же локального порта разные STUN видят разные внешние порты, NAT строгий.
  const ports = new Map()
  for (const c of outside) {
    const key = `${c.address?.includes(':') ? 6 : 4}|${c.relatedAddress}|${c.relatedPort}`
    if (c.relatedPort) ports.set(key, (ports.get(key) ?? new Set()).add(`${c.address}:${c.port}`))
  }
  return {
    nostr: [nostr, NOSTR_URLS.length],
    mqtt: [mqtt, MQTT_URLS.length],
    udp: outside.length > 0,
    strict: [...ports.values()].some(set => set.size > 1) || outside.some(c => !c.relatedPort) && v4(outside) > Math.max(1, v4(stun.filter(c => c.type === 'host' && c.protocol === 'udp'))),
    relay: relay && relay.length > 0
  }
}

/** Как сейчас идёт связь с другом. prev хранит счётчики для расчёта скорости. */
export async function linkStats(pc, prev = {}) {
  const report = await pc.getStats()
  const all = [...report.values()]
  const transport = all.find(s => s.type === 'transport' && s.selectedCandidatePairId)
  const pair = report.get(transport?.selectedCandidatePairId)
    ?? all.find(s => s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded')
  const local = report.get(pair?.localCandidateId)
  const remote = report.get(pair?.remoteCandidateId)
  const inbound = all.filter(s => s.type === 'inbound-rtp')
  const audio = inbound.filter(s => s.kind === 'audio')
  const video = inbound.filter(s => s.kind === 'video' && s.framesPerSecond).sort((a, b) => b.frameHeight - a.frameHeight)[0]
  const sum = (list, key) => list.reduce((total, s) => total + (s[key] ?? 0), 0)
  const now = performance.now()
  const next = {
    at: now,
    rx: pair?.bytesReceived ?? 0,
    tx: pair?.bytesSent ?? 0,
    got: sum(inbound, 'packetsReceived'),
    lost: sum(inbound, 'packetsLost')
  }
  const seconds = prev.at ? (now - prev.at) / 1000 : 0
  const rate = key => (seconds ? Math.max(0, (next[key] - prev[key]) * 8 / seconds / 1e6) : 0)
  const got = next.got - (prev.got ?? 0)
  const lost = Math.max(0, next.lost - (prev.lost ?? 0))
  return {
    next,
    relay: local?.candidateType === 'relay' || remote?.candidateType === 'relay',
    protocol: local?.relayProtocol ?? local?.protocol ?? '',
    ping: pair?.currentRoundTripTime == null ? null : Math.round(pair.currentRoundTripTime * 1000),
    loss: got + lost > 0 ? lost / (got + lost) * 100 : 0,
    down: rate('rx'),
    up: rate('tx'),
    audioPackets: sum(audio, 'packetsReceived'),
    video: video ? `${video.frameWidth}×${video.frameHeight}, ${Math.round(video.framesPerSecond)} к/с, ${report.get(video.codecId)?.mimeType.slice(6) ?? ''}` : ''
  }
}
