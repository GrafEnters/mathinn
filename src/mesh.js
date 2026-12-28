import {joinRoom as joinNostr} from '@trystero-p2p/nostr'
import {joinRoom as joinMqtt} from '@trystero-p2p/mqtt'
import {APP_ID, MQTT_URLS, NOSTR_URLS, STUN_URLS} from './config.js'
import {TunedPeerConnection, applyProfile} from './rtc.js'

const NETWORKS = [
  ['nostr', joinNostr, NOSTR_URLS],
  ['mqtt', joinMqtt, MQTT_URLS]
]

const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '')

const cleanState = raw => ({
  name: text(raw?.name, 24).trim() || 'Без имени',
  muted: Boolean(raw?.muted),
  deaf: Boolean(raw?.deaf),
  cam: Boolean(raw?.cam),
  screen: Boolean(raw?.screen),
  watching: raw?.watching !== false,
  fast: Boolean(raw?.fast),
  views: raw?.views && typeof raw.views === 'object' ? raw.views : {}
})

/**
 * Звонок «каждый с каждым» сразу через две независимые сети посредников.
 * С одним другом может установиться два соединения (по одному на сеть): отправляем
 * через одно, второе лежит в запасе и подхватывает потоки, если первое оборвалось.
 *
 * События: join, leave, state, stream, chat, sound, sync, ready (можно досылать доску), fail.
 */
export class Mesh extends EventTarget {
  id = crypto.randomUUID()
  peers = new Map() // id друга -> {id, state, links: Map(сеть -> peerId), active}
  streams = new Map() // вид ('mic' | 'cam' | 'screen') -> MediaStream
  rooms = new Map()
  #actions = new Map()
  #owners = new Map() // `${сеть}:${peerId}` -> id друга
  #early = new Map() // потоки, пришедшие раньше знакомства
  #state

  constructor({room, state, turn, relayOnly, only}) {
    super()
    this.#state = {...state, fast: true}
    const [roomId] = room.split('.')
    for (const [net, join, urls] of NETWORKS) {
      if (only && only !== net) continue
      try {
        this.#open(net, join({
          appId: APP_ID,
          password: room,
          identity: 'none',
          maxReceiveBytes: 8 * 1024 * 1024,
          relayConfig: {urls, warnOnRelayFailure: false},
          rtcPolyfill: TunedPeerConnection,
          rtcConfig: {
            iceServers: STUN_URLS.map(url => ({urls: url})),
            iceTransportPolicy: turn && relayOnly ? 'relay' : 'all'
          },
          turnConfig: turn ? [turn] : []
        }, roomId))
      } catch (error) {
        console.error(`Сеть ${net} не запустилась`, error)
      }
    }
  }

  #emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, {detail}))
  }

  #open(net, room) {
    this.rooms.set(net, room)
    const hello = room.makeAction('hello')
    const chat = room.makeAction('chat')
    const sound = room.makeAction('sound')
    const sync = room.makeAction('sync')
    this.#actions.set(net, {hello, chat, sound, sync})
    const owner = peerId => this.peers.get(this.#owners.get(`${net}:${peerId}`))

    hello.onMessage((data, {peerId}) => {
      const id = text(data?.id, 64)
      if (id && id !== this.id) this.#meet(net, peerId, id, cleanState(data.state))
    })
    chat.onMessage((data, {peerId}) => {
      const peer = owner(peerId)
      const body = text(data, 4000)
      if (peer && body) this.#emit('chat', {peer, text: body})
    })
    sound.onMessage((data, {peerId}) => {
      const peer = owner(peerId)
      if (peer) this.#emit('sound', {peer, name: text(data, 40)})
    })

    sync.onMessage((data, {peerId}) => {
      const peer = owner(peerId)
      if (peer) this.#emit('sync', {peer, data})
    })

    room.onPeerJoin(({peerId}) => this.#hello(net, peerId))
    room.onPeerLeave(({peerId}) => this.#lose(net, peerId))
    room.onPeerStream((stream, {peerId, metadata}) => {
      const kind = metadata?.kind
      if (!['mic', 'cam', 'screen'].includes(kind)) return
      const peer = owner(peerId)
      if (peer) return this.#emit('stream', {peer, kind, stream})
      const key = `${net}:${peerId}`
      this.#early.set(key, {...this.#early.get(key), [kind]: stream})
    })
    room.onError(error => {
      if (error.code === 'peer-connect-failed') this.#emit('fail', {turn: error.turnConfigured})
      else console.warn(`[${net}]`, error.code, error.message)
    })
  }

  #hello(net, target) {
    this.#actions.get(net).hello.send({id: this.id, state: this.#state}, {target}).catch(() => {})
  }

  #meet(net, peerId, id, state) {
    const key = `${net}:${peerId}`
    let peer = this.peers.get(id)
    const isNew = !peer
    if (isNew) {
      peer = {id, state, links: new Map(), active: null}
      this.peers.set(id, peer)
    }
    this.#owners.set(key, id)
    peer.links.set(net, peerId)
    const wish = s => JSON.stringify([s.watching, s.views[this.id]])
    const changed = wish(peer.state) !== wish(state)
    peer.state = state
    if (changed) this.retune(peer)
    this.#fast(peer, net)
    this.#emit(isNew ? 'join' : 'state', {peer})
    if (!peer.active) this.#activate(peer, net)
    for (const [kind, stream] of Object.entries(this.#early.get(key) ?? {})) {
      this.#emit('stream', {peer, kind, stream})
    }
    this.#early.delete(key)
  }

  // Второй канал, без повторов и очереди: потерянный кусочек движения не задерживает следующие.
  // Согласован заранее по номеру, поэтому нового сговора о соединении не требует.
  #fast(peer, net) {
    const connection = peer.state.fast && this.connection(peer, net)
    if (!connection || connection.fast) return
    try {
      const channel = connection.fast = connection.createDataChannel('fast', {negotiated: true, id: 100, ordered: false, maxRetransmits: 0})
      channel.onmessage = ({data}) => {
        if (typeof data !== 'string' || data.length > 20_000 || !this.peers.has(peer.id)) return
        try { this.#emit('sync', {peer: this.peers.get(peer.id), data: JSON.parse(data)}) } catch (error) { console.warn('Быстрый канал', error) }
      }
    } catch (error) {
      console.warn('Быстрый канал не открылся', error)
    }
  }

  #lose(net, peerId) {
    const key = `${net}:${peerId}`
    const peer = this.peers.get(this.#owners.get(key))
    this.#owners.delete(key)
    this.#early.delete(key)
    if (!peer || peer.links.get(net) !== peerId) return
    peer.links.delete(net)
    if (peer.active !== net) return
    const [next] = peer.links.keys()
    if (next) {
      this.#activate(peer, next)
    } else {
      this.peers.delete(peer.id)
      this.#emit('leave', {peer})
    }
  }

  #activate(peer, net) {
    peer.active = net
    this.#emit('ready', {peer})
    for (const [kind, stream] of this.streams) this.#send(peer, kind, stream)
  }

  async #send(peer, kind, stream) {
    const net = peer.active
    const target = peer.links.get(net)
    if (!target) return
    try {
      await this.rooms.get(net).addStream(stream, {target, metadata: {kind}})
    } catch (error) {
      console.warn('Поток не отправлен', kind, error)
      return
    }
    this.retune(peer)
    // До конца согласования браузер может отбросить ограничения битрейта.
    setTimeout(() => this.retune(peer), 2000)
  }

  connection(peer, net = peer.active) {
    return this.rooms.get(net)?.getPeers()[peer.links.get(net)]?.connection ?? null
  }

  retune(peer) {
    for (const p of peer ? [peer] : this.peers.values()) {
      // Друг сообщает, какой высоты наши картинки у него на экране: больше слать незачем.
      const view = p.state.views[this.id]
      const shown = kind => (Number.isFinite(view?.[kind]) ? Math.min(4320, Math.max(1, view[kind])) : 0)
      const screen = this.streams.get('screen')?.getVideoTracks()[0]
      this.connection(p)?.getSenders().forEach(sender => {
        const kind = sender.track && sender.track === screen ? 'screen' : 'cam'
        // Ноль: собеседник сейчас на другой вкладке урока и картинку не видит.
        applyProfile(sender, {paused: !p.state.watching || view?.[kind] === 0, height: shown(kind)})
      })
    }
  }

  /** Запас от потерь у голоса. Работает и в свёрнутой вкладке. */
  adapt() {
    for (const peer of this.peers.values()) this.connection(peer)?.adapt?.().catch(() => {})
  }

  publish(kind, stream) {
    this.unpublish(kind)
    this.streams.set(kind, stream)
    for (const peer of this.peers.values()) this.#send(peer, kind, stream)
  }

  unpublish(kind) {
    const stream = this.streams.get(kind)
    if (!stream) return
    this.streams.delete(kind)
    for (const room of this.rooms.values()) room.removeStream(stream)
  }

  setState(patch) {
    this.#state = {...this.#state, ...patch}
    for (const peer of this.peers.values()) {
      for (const [net, peerId] of peer.links) this.#hello(net, peerId)
    }
  }

  #broadcast(action, data, to) {
    for (const peer of this.peers.values()) {
      if (to && peer.id !== to) continue
      const target = peer.links.get(peer.active)
      if (target) this.#actions.get(peer.active)[action].send(data, {target}).catch(() => {})
    }
  }

  chat(body) {
    this.#broadcast('chat', body)
  }

  sound(name) {
    this.#broadcast('sound', name)
  }

  /** loose: промежуточное положение, его можно потерять */
  sync(data, to, loose) {
    if (!loose) return this.#broadcast('sync', data, to)
    const body = JSON.stringify(data)
    for (const peer of this.peers.values()) {
      if (to && peer.id !== to) continue
      const channel = peer.state.fast && this.connection(peer)?.fast
      // Канал не успевает: лучше пропустить кадр, чем копить очередь.
      if (channel?.readyState === 'open' && body.length < 15_000) { if (channel.bufferedAmount < 30_000) channel.send(body) }
      else this.#broadcast('sync', data, peer.id)
    }
  }

  leave() {
    return Promise.allSettled([...this.rooms.values()].map(room => room.leave()))
  }
}
