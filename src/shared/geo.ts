/** Local metres around central Tel Aviv: x east, z south. Must match scripts/bake_*.py. */
export const LON0 = 34.79, LAT0 = 32.07
export const KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KZ = 110900
export const FRAME = { x0: (34.700 - LON0) * KX, x1: (34.915 - LON0) * KX, z0: -(32.135 - LAT0) * KZ, z1: -(31.985 - LAT0) * KZ }
export const toX = (lon: number) => (lon - LON0) * KX
export const toZ = (lat: number) => -(lat - LAT0) * KZ
export const inFrame = (x: number, z: number) => x > FRAME.x0 && x < FRAME.x1 && z > FRAME.z0 && z < FRAME.z1

export interface Spot { x: number; z: number; /** Height: above the street on a bridge, below it in a tunnel. */ y: number; /** Heading, atan2(dz, dx). */ a: number }

/** A route line as points with a height, plus distance along it. */
export class Line {
  readonly n: number
  readonly length: number
  readonly at: Float32Array
  readonly p: Float32Array
  readonly h: Float32Array
  constructor(p: Float32Array, h?: Float32Array) {
    this.p = p
    this.h = h ?? new Float32Array(p.length / 2)
    this.n = p.length / 2
    this.at = new Float32Array(this.n)
    let d = 0
    for (let i = 1; i < this.n; i++) {
      d += Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1])
      this.at[i] = d
    }
    this.length = d
  }

  /** Point, height and heading at distance s. `near` remembers the stretch it was found on, and is where the next search starts. */
  sample(s: number, out: Spot, near?: { i: number }) {
    const { p, h, at, n } = this
    let lo = near ? Math.min(near.i, n - 2) : -1, hi: number
    for (let steps = 6; lo >= 0; steps--) {
      if (at[lo] > s && lo) lo--; else if (lo < n - 2 && at[lo + 1] <= s) lo++; else break
      if (!steps) lo = -1
    }
    if (lo < 0) { lo = 0; hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (at[m] <= s) lo = m; else hi = m } } else hi = lo + 1
    if (near) near.i = lo
    const span = at[hi] - at[lo] || 1
    const t = Math.min(1, Math.max(0, (s - at[lo]) / span))
    const dx = p[2 * hi] - p[2 * lo], dz = p[2 * hi + 1] - p[2 * lo + 1]
    out.x = p[2 * lo] + dx * t
    out.z = p[2 * lo + 1] + dz * t
    out.y = h[lo] + (h[hi] - h[lo]) * t
    out.a = Math.atan2(dz, dx)
    return out
  }

  /**
   * Nearest distance along the line to a point. Where the line passes the same place twice,
   * `hint` picks the pass: every pass nearly as close as the best one competes on distance to the hint.
   */
  match(x: number, z: number, hint?: number): { s: number; off: number } {
    const { p, at, n } = this
    let best = Infinity
    const runs: { s: number; off: number }[] = []
    let run = { s: 0, off: Infinity }, lastS = -Infinity
    for (let i = 1; i < n; i++) {
      const ax = p[2 * i - 2], az = p[2 * i - 1], dx = p[2 * i] - ax, dz = p[2 * i + 1] - az
      const l2 = dx * dx + dz * dz
      const t = l2 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / l2)) : 0
      const ox = ax + dx * t - x, oz = az + dz * t - z, o2 = ox * ox + oz * oz
      if (o2 > 25600) continue
      const off = Math.sqrt(o2)
      const s = at[i - 1] + (at[i] - at[i - 1]) * t
      if (s - lastS > 200) { if (run.off < Infinity) runs.push(run); run = { s, off } }
      else if (off < run.off) run = { s, off }
      lastS = s
      if (off < best) best = off
    }
    if (run.off < Infinity) runs.push(run)
    if (!runs.length) return { s: 0, off: Infinity }
    const near = runs.filter(r => r.off <= best + 25)
    if (hint === undefined) return near.reduce((a, b) => (b.off < a.off ? b : a))
    return near.reduce((a, b) => (Math.abs(b.s - hint) + b.off * 4 < Math.abs(a.s - hint) + a.off * 4 ? b : a))
  }
}

/**
 * Position at time t through reported fixes [t0, s0, t1, s1, ...]: a monotone cubic, so a vehicle
 * passes through every real report, never backs up, and has no sudden change of speed.
 * Past the last report it coasts on for a short while and then waits.
 */
export function along(f: ArrayLike<number>, t: number, coast = 45): number {
  if (f.length === 2 || t <= f[0]) return f[1]
  return curve(f, t, coast).at(t)
}
/** The stretch of that motion around time t, good for any time after `from` and up to `to`. */
export function curve(f: ArrayLike<number>, t: number, coast = 45): { f: ArrayLike<number>; from: number; to: number; at: (t: number) => number } {
  const n = f.length / 2
  const slope = (i: number) => (f[2 * i + 3] - f[2 * i + 1]) / (f[2 * i + 2] - f[2 * i])
  const tangent = (i: number) => {
    if (i === 0) return slope(0)
    if (i === n - 1) return slope(n - 2)
    const a = slope(i - 1), b = slope(i)
    if (a <= 0 || b <= 0) return 0
    const h0 = f[2 * i] - f[2 * i - 2], h1 = f[2 * i + 2] - f[2 * i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0
    return (w1 + w2) / (w1 / a + w2 / b)
  }
  const lastT = f[2 * n - 2]
  if (n === 1 || t <= f[0]) { const s = f[1]; return { f, from: -Infinity, to: n === 1 ? Infinity : f[0], at: () => s } }
  if (t >= lastT) {
    const s = f[2 * n - 1], m = tangent(n - 1)
    return { f, from: lastT, to: Infinity, at: t => { const u = Math.min(1, (t - lastT) / coast); return s + m * coast * (u - u * u / 2) } }
  }
  let i = 0
  while (t > f[2 * i + 2]) i++
  const t0 = f[2 * i], h = f[2 * i + 2] - t0, s0 = f[2 * i + 1], s1 = f[2 * i + 3], m0 = tangent(i), m1 = tangent(i + 1)
  return { f, from: t0, to: f[2 * i + 2], at: t => { const u = (t - t0) / h, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * s0 + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * s1 + (u3 - u2) * h * m1 } }
}
