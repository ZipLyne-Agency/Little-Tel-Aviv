export interface Tier {
  name: 'low' | 'medium' | 'high' | 'phone' | 'phone-low'
  /** Most screen pixels per point, and most pixels in all. */
  ratio: number; pixels: number; fps: number
  range: number; walls: number; balconies: number; shadow: number; ao: boolean; smooth: boolean
  /** How far trees reach, and how near the camera and the tree must be for its full shape. */
  trees: number; leafy: number
  /** Camera distance over which roof objects and balconies fade in, and how far they reach. */
  grow: [near: number, far: number]; roofs: number
  /** Camera distance and reach for parked cars in full detail. */
  cars: [dist: number, reach: number]
}
export const TIERS: Tier[] = [
  { name: 'low', ratio: 1.5, pixels: 1.3e6, fps: 30, range: 2200, walls: 1300, balconies: 260, shadow: 0, ao: false, smooth: false, trees: 900, leafy: 0, grow: [700, 1050], roofs: 500, cars: [330, 620] },
  { name: 'medium', ratio: 2, pixels: 2.4e6, fps: 60, range: 3500, walls: 2200, balconies: 520, shadow: 1024, ao: false, smooth: true, trees: 1600, leafy: 700, grow: [700, 1050], roofs: 1100, cars: [330, 620] },
  { name: 'high', ratio: 2, pixels: 4.2e6, fps: 60, range: 6000, walls: 4500, balconies: 900, shadow: 2048, ao: true, smooth: true, trees: 3000, leafy: 700, grow: [700, 1050], roofs: 2000, cars: [330, 620] },
]
/** Phones and tablets draw straight to the screen, so these leave out what needs a second pass. */
export const HANDHELD: Tier[] = [
  { name: 'phone-low', ratio: 1.5, pixels: 1.1e6, fps: 60, range: 1700, walls: 1000, balconies: 220, shadow: 0, ao: false, smooth: true, trees: 700, leafy: 0, grow: [420, 620], roofs: 260, cars: [130, 200] },
  { name: 'phone', ratio: 2, pixels: 2e6, fps: 60, range: 2600, walls: 1700, balconies: 320, shadow: 1024, ao: false, smooth: true, trees: 1000, leafy: 260, grow: [520, 760], roofs: 420, cars: [190, 330] },
]
const query = () => new URLSearchParams(location.search).get('q')
export const handheld = () => { const q = query(); return q ? HANDHELD.some(t => t.name === q) : matchMedia('(pointer: coarse)').matches }
export function firstTier(tiers: Tier[], renderer: string): number {
  const i = tiers.findIndex(t => t.name === query())
  if (i >= 0) return i
  if (/swiftshader|llvmpipe|software/i.test(renderer)) return 0
  // A phone's browser does not say how fast it is, and an iPhone understates its cores. It starts at the top and gives way if it has to.
  if (tiers === HANDHELD) return 1
  const cores = navigator.hardwareConcurrency || 4
  return cores >= 8 ? 2 : cores >= 4 ? 1 : 0
}

/** How often the screen refreshes with nothing to draw, in ms: watched while the map loads. A phone saving battery refreshes 30 times a second. */
export function pace() {
  const seen: number[] = []; let last = 0, on = true
  const f = (t: number) => { if (last) seen.push(t - last); last = t; if (on) requestAnimationFrame(f) }
  requestAnimationFrame(f)
  return () => { on = false; return seen.length < 12 ? 16.7 : seen.sort((a, b) => a - b)[seen.length >> 1] }
}

/**
 * Gives up detail before smoothness: fewer pixels first, then a lower tier. Each step has to prove itself: when
 * neither of two steps in a row brings more frames, something else sets the pace, and both are taken back.
 */
export class Governor {
  level = 0
  private n = 0; private sum = 0; private rest = 20; private pause = 60; private before = 0; private from = 0
  private readonly most: number; private readonly slow: number
  constructor(most: number, slow: number) { this.most = most; this.slow = slow }
  /** Forgets a measurement that something else has disturbed. */
  reset() { this.n = this.sum = 0; this.rest = Math.max(this.rest, 12) }
  /** Takes the time of one frame in ms. True when the level changed. */
  frame(ms: number): boolean {
    if (ms > 400) { this.reset(); return false }
    if (this.rest > 0) { this.rest--; return false }
    this.sum += ms
    if (++this.n < 90) return false
    const now = this.sum / this.n; this.n = this.sum = 0
    if (this.before && now > this.before * 0.9) {
      if (this.level < this.most && this.level - this.from < 2) this.level++
      else { this.level = this.from; this.before = 0; this.rest = 60 * this.pause; this.pause *= 4; return true }
      this.rest = 20; return true
    }
    this.before = 0
    if (now <= this.slow || this.level >= this.most) return false
    this.before = now; this.from = this.level++; this.rest = 20; return true
  }
}
