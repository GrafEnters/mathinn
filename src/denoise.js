import {RnnoiseWorkletNode, loadRnnoise} from '@sapphi-red/web-noise-suppressor'
import workletUrl from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url&no-inline'
import url from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url&no-inline'
import simdUrl from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url&no-inline'

let binary
const ready = new WeakMap()

export async function createDenoiser(ctx) {
  binary ??= loadRnnoise({url, simdUrl}).catch(error => { binary = null; throw error })
  if (!ready.has(ctx)) ready.set(ctx, ctx.audioWorklet.addModule(workletUrl))
  const [wasmBinary] = await Promise.all([binary, ready.get(ctx)])
  return new RnnoiseWorkletNode(ctx, {maxChannels: 1, wasmBinary})
}
