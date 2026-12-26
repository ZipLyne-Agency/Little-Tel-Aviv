import type { Route } from './shared/routes.ts'

/** Where a bus line crosses tram tracks: metres along the bus line, and along each tram line that passes there. */
export interface Crossing { from: number; to: number; rails: Map<number, [from: number, to: number]> }
/** Bus and tram centres this close would touch. */
const NEAR = 3
/** Half a bus, and how far before the tracks its nose stops. */
export const HALF = 6.8, STOP = 1.6
/** Length of a train of two trams. */
export const TRAIN = 72

/** Finds the crossings of a bus line the first time it is asked, and remembers them. */
export class Crossings {
  private readonly cells = new Map<number, number[]>()
  /** Squares of 32 m with tracks in them or next to them. */
  private readonly near = new Set<number>()
  private readonly found = new Map<number, Crossing[]>()
  private key(x: number, z: number) { return Math.floor(x / 4) * 100003 + Math.floor(z / 4) }
  private wide(x: number, z: number) { return Math.floor(x / 32) * 100003 + Math.floor(z / 32) }
  constructor(routes: Iterable<Route>) {
    const p = { x: 0, y: 0, z: 0, a: 0 }, near = { i: -1 }
    for (const r of routes) if (r.rail && r.agency!==2) for (let s = 0; s < r.line.length; s += 1.5) {
      r.line.sample(s, p, near); if (p.y < -2.5) continue
      for (let i = -32; i < 33; i += 32) for (let j = -32; j < 33; j += 32) this.near.add(this.wide(p.x + i, p.z + j))
      const k = this.key(p.x, p.z), c = this.cells.get(k); if (c) c.push(r.id, s, p.x, p.z, p.y); else this.cells.set(k, [r.id, s, p.x, p.z, p.y])
    }
  }
  /** Lines that may still be searched in this step, so that the first step after opening does not search them all at once. */
  budget = Infinity
  of(r: Route): Crossing[] {
    const known = this.found.get(r.id); if (known) return known
    if (this.budget-- <= 0) return []
    const out: Crossing[] = [], p = { x: 0, y: 0, z: 0, a: 0 }, near = { i: -1 }
    for (let s = 0; s < r.line.length; s += 1.5) {
      r.line.sample(s, p, near); if (!this.near.has(this.wide(p.x, p.z))) { s += 24; continue }
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) {
        const c = this.cells.get(this.key(p.x + i * 4, p.z + j * 4)); if (!c) continue
        for (let q = 0; q < c.length; q += 5) {
          if (Math.abs(c[q + 4] - p.y) > 2.5 || Math.hypot(c[q + 2] - p.x, c[q + 3] - p.z) > NEAR) continue
          let x = out[out.length - 1]
          // With no room for a bus to stand between two sets of tracks, they are crossed in one go.
          if (!x || s - x.to > 2 * (HALF + STOP)) out.push(x = { from: s, to: s, rails: new Map() })
          x.to = s
          const w = x.rails.get(c[q]); if (w) { w[0] = Math.min(w[0], c[q + 1]); w[1] = Math.max(w[1], c[q + 1]) } else x.rails.set(c[q], [c[q + 1], c[q + 1]])
        }
      }
    }
    this.found.set(r.id, out); return out
  }
}
