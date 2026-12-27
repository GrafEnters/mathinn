export const TAU = Math.PI * 2
export const EPS = 1e-7
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
export const sub = (a, b) => add(a, b, -1)
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const len = a => Math.hypot(...a)
export const far = (a, b) => len(sub(a, b))
export const unit = a => { const l = len(a); return l ? [a[0] / l, a[1] / l, a[2] / l] : a }
export const lerp = (a, b, t) => add(a, sub(b, a), t)
export const mean = list => list.reduce((s, p) => add(s, p, 1 / list.length), [0, 0, 0])
/** Высота точки над плоскостью {n, k} */
export const height = (plane, p) => dot(plane.n, p) - plane.k
/** Доля t ближайшей к p точки прямой ab: 0 в a, 1 в b */
export const along = (a, b, p) => dot(sub(p, a), sub(b, a)) / dot(sub(b, a), sub(b, a))
