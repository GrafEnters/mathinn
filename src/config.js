// Посредники нужны только чтобы участники нашли друг друга. Звук, видео и чат через них не идут.
// Списки у всех участников должны хотя бы частично совпадать.
export const NOSTR_URLS = [
  'wss://nostr.data.haus',
  'wss://nostr.azzamo.net',
  'wss://nostr.sathoarder.com',
  'wss://bucket.coracle.social',
  'wss://relay.nostr.net',
  'wss://relay.primal.net',
  'wss://yabu.me',
  'wss://no.str.cr'
]

export const MQTT_URLS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://public:public@public.cloud.shiftr.io'
]

// STUN подсказывает браузеру его внешний адрес.
export const STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
  'stun:stun.sipnet.ru:3478',
  'stun:stun.nextcloud.com:443'
]

export const APP_ID = 'grafenters-mathinn-v1'

// Битрейт указан для H.265 и AV1. Кодекам попроще rtc.js сам даст больше.
export const SCREEN_PRESETS = {
  text: {label: 'Текст и код, 1080p, 15 к/с', height: 1080, fps: 15, bitrate: 2_000_000, hint: 'detail'},
  light: {label: 'Слабый интернет, 720p, 30 к/с', height: 720, fps: 30, bitrate: 1_300_000, hint: 'motion'},
  normal: {label: 'Обычный, 1080p, 30 к/с', height: 1080, fps: 30, bitrate: 3_200_000, hint: 'motion'},
  game: {label: 'Игра, 1080p, 60 к/с', height: 1080, fps: 60, bitrate: 6_000_000, hint: 'motion'}
}
