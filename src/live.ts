import { along, curve } from './shared/geo.ts'
import { Crossings, HALF, STOP, TRAIN, type Crossing } from './crossings.ts'
import { scheduleAt, type Live, type Route } from './shared/routes.ts'

/**
 * The map plays this far behind the clock. A report is about a minute old when it is published and the
 * next one comes a minute later, so at this delay trams and most buses move between two real reports.
 */
export const DELAY = 130
/** Squares of 20 m along each side of the table that finds a bus its neighbours: a little more than the map. */
const WIDE = 1200
/** How far a bus pulls out to pass; the same as SIDE in scripts/lanes.py. */
const SIDE = 3.05
/** A vehicle, or one length of a tram, as a turned rectangle. */
interface Box { v: Vehicle; x: number; y: number; z: number; c: number; s: number; /** Half its length. */ l: number }
/** Whether two rectangles overlap, with `a` made longer at the front by `more` and wider by `side`. */
function touch(a: Box, b: Box, more: number, side: number) {
  const x = b.x - a.x - a.c * more / 2, z = b.z - a.z - a.s * more / 2, la = a.l + more / 2, w = 1.27, cos = Math.abs(a.c * b.c + a.s * b.s), sin = Math.abs(a.c * b.s - a.s * b.c)
  return Math.abs(x * a.c + z * a.s) < la + b.l * cos + w * sin && Math.abs(z * a.c - x * a.s) < w + side + b.l * sin + w * cos
    && Math.abs(x * b.c + z * b.s) < b.l + la * cos + (w + side) * sin && Math.abs(z * b.c - x * b.s) < w + la * sin + (w + side) * cos
}
/** The five cars of a train as boxes, front first. */
function cars(v: Vehicle): Box[] {
  const out: Box[] = [], p = { x: 0, y: 0, z: 0, a: 0 }, s = v.s - v.lag
  for (let d = 7; d < 71 && s > d; d += 14) { v.route.line.sample(s - d, p, v.near); out.push({ v, x: p.x, y: p.y, z: p.z, c: Math.cos(p.a), s: Math.sin(p.a), l: 7.2 }) }
  return out
}
export interface Vehicle { id: string; route: Route; fixes: number[]; s: number; /** Metres per second on screen. */ speed: number; alpha: number; seen: number; x: number; y: number; z: number; a: number; /** How far it has dropped back so as not to stand inside the one ahead. */ lag: number; /** It would stand inside another vehicle. */ hit: boolean; /** There is no room to draw it. */ hid: boolean; /** Metres along its line in the last frame. */ moved: number; /** Metres it has pulled out to the left to pass. */ side: number; /** Passing another bus. */ out: boolean; /** Drawn outline as x, y, z points, for tapping. */ body: number[]
  /** Kept from the last frame so it need not be worked out again: the stretch of line it is on, its motion between two reports, where it was drawn, and whether it was pulled out. */ near?: { i: number }; path?: ReturnType<typeof curve>; drawn?: number; leant?: boolean }

export class LiveFeed {
  readonly vehicles = new Map<string, Vehicle>()
  readonly routes: Map<number, Route>
  /** Server clock minus this device's clock, ms. */
  private skew = 0
  private snapshot = 0
  private pace: Live['pace'] = {}
  private failed = false
  private timer = 0
  private round = 0
  private readonly changed: () => void
  private readonly crossings: Crossings
  private readonly grid = { head: new Int32Array(WIDE * WIDE), tail: new Int32Array(WIDE * WIDE), used: [] as number[] }
  /** Buses standing or driving across tram tracks right now. */
  private readonly across = new Map<Vehicle, Crossing>()
  /** How many lines may be searched for tram crossings in one step. */
  search = Infinity
  constructor(routes: Map<number, Route>, changed: () => void) { this.routes = routes; this.changed = changed; this.crossings = new Crossings(routes.values()) }

  start() {
    void this.poll()
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void this.poll() })
  }
  now() { return (Date.now() + this.skew) / 1000 }
  /** Moment the map is showing, unix seconds. */
  shownAt() { return this.now() - DELAY }
  /** Seconds between now and what is on screen, or undefined when the feed has stopped. */
  behind(): number | undefined {
    if (!this.snapshot) return undefined
    const late = this.now() - this.snapshot / 1000
    return late > 300 ? undefined : Math.max(DELAY, late - 60)
  }
  /** The feed has answered or failed, and what we hold is too old to show as live. */
  get broken() { return (this.failed || this.round > 0) && this.behind() === undefined }
  /** Time of the last good data, unix seconds, or 0. */
  get lastGood() { return this.snapshot / 1000 }
  /** No report recent enough to move this vehicle. */
  stale(v: Vehicle) { return this.shownAt() > v.fixes[v.fixes.length - 2] + 45 }

  private async poll() {
    clearTimeout(this.timer)
    let wait = 15000
    try {
      const sent = Date.now(), r = await fetch('/api/live', { signal: AbortSignal.timeout(20000) })
      if (!r.ok) throw new Error(String(r.status))
      const got = Date.now(), d = await r.json() as Live, now = Number(r.headers.get('x-now')) || d.now
      this.skew = now - (sent + got) / 2
      this.failed = false; this.snapshot = d.snapshot; this.pace = d.pace; this.round++
      for (const [id, routeId, ...f] of d.vehicles) {
        const route = this.routes.get(routeId as number)
        if (!route) continue
        const fixes = (f as number[]).map((q, i) => (i % 2 ? q : q + d.base)), old = this.vehicles.get(id as string)
        if (old && old.route === route) { old.fixes = fixes; old.seen = this.round }
        else this.vehicles.set(id as string, { id: id as string, route, fixes, s: NaN, speed: 0, alpha: 0, seen: this.round, x: 0, y: 0, z: 0, a: 0, lag: 0, hit: false, hid: false, moved: 0, side: 0, out: false, body: [], near: { i: -1 } })
      }
      wait = Math.min(65000, Math.max(4000, d.next - now + 800 + Math.random() * 1700))
    } catch { this.failed = true }
    this.changed()
    if (!document.hidden) this.timer = window.setTimeout(() => void this.poll(), wait)
  }

  /** Moves every vehicle to where it was at the shown moment, easing over corrections. */
  step(dt: number, paused: boolean) {
    const t = this.shownAt(), out = { x: 0, y: 0, z: 0, a: 0 }, b = { x: 0, y: 0, z: 0, a: 0 }, most = 28 * dt, ease = 1 - Math.exp(-dt * 2.5), settle = 1 - Math.exp(-dt)
    for (const v of this.vehicles.values()) {
      const gone = v.seen < this.round, path = v.path && v.path.f === v.fixes && t > v.path.from && t < v.path.to ? v.path : v.path = curve(v.fixes, t), want = Math.min(v.route.line.length, path.at(t))
      if (paused || Number.isNaN(v.s) || Math.abs(want - v.s) > 90) { v.s = want; v.alpha = v.speed = v.lag = v.side = v.moved = 0; v.out = false; v.hit = true }
      else { const d = Math.min(most, Math.max(0, want - v.s) * ease); v.s += d; v.moved = d; if (dt) v.speed += (d / dt - v.speed) * settle }
      v.alpha = Math.min(1, Math.max(0, v.alpha + (gone || v.hid || t < v.fixes[0] - 30 ? -dt : v.hit && !v.alpha ? 0 : dt) * 1.5))
      if (gone && !v.alpha) { this.vehicles.delete(v.id); this.across.delete(v); continue }
      // Heading from a short chord, so a vehicle turns through a corner instead of snapping.
      const s = v.s - v.lag
      if (s === v.drawn && !v.side && !v.leant) continue
      v.drawn = s; v.leant = !!v.side
      v.route.line.sample(Math.max(0, s - 4), out, v.near); v.route.line.sample(Math.min(v.route.line.length, s + 4), b, v.near)
      v.x = (out.x + b.x) / 2; v.y = (out.y + b.y) / 2; v.z = (out.z + b.z) / 2
      const dx = b.x - out.x, dz = b.z - out.z
      if (dx * dx + dz * dz > 0.25) v.a = Math.atan2(dz, dx)
      if (v.side) { v.x += Math.sin(v.a) * v.side; v.z -= Math.cos(v.a) * v.side }
    }
    this.crossings.budget = this.search; this.follow(dt); this.queue(dt)
  }

  /**
   * No train ever stands inside another. Two are often reported at the same place where services share a
   * track or turn round, so the one behind waits a car length back and is not drawn while it has no room.
   */
  private follow(dt: number) {
    const rail = [...this.vehicles.values()].filter(v => v.route.rail).map(v => ({ v, cars: cars(v) }))
    for (const { v, cars: [b] } of rail) {
      let wait = false
      const hit = !!b && rail.some(o => o.v !== v && !(v.alpha && !o.v.alpha) && !o.v.hid && o.cars.some((c, i) => {
        if (Math.abs(c.y - b.y) > 2.5 || !touch(b, c, 14, 0)) return false
        const d = (c.x - b.x) * b.c + (c.z - b.z) * b.s, facing = b.c * c.c + b.s * c.s
        // Level with the other one's first car, or nose to nose: one of the two has to give way.
        if (!i && !(!v.alpha && o.v.alpha) && (Math.abs(d) < 0.5 || facing < 0 ? o.v.id > v.id : d < 0)) return false
        wait = true
        return touch(b, c, 2, 0)
      }))
      // A bus still on the tracks ahead: the train stops short of it.
      const at = v.s - v.lag
      if (!wait && v.lag < 60) for (const x of this.across.values()) { const w = x.rails.get(v.route.id); if (w && at < w[0] - 1 && at > w[0] - 14) wait = true }
      if (hit) v.lag += v.alpha ? v.moved + dt * 2 : dt * 80
      else if (wait) v.lag += v.moved
      else v.lag = Math.max(0, v.lag - dt * Math.min(6, 1 + v.lag * 0.12))
      v.hid = hit && (v.hid || v.lag > 200 || v.lag > v.s)
      v.lag = Math.min(v.lag, v.s, 200); v.hit = hit
    }
  }

  /**
   * No bus ever stands inside another vehicle. Trams go first; of two buses, whichever is further along goes
   * first and the other waits for it, whether they share a lane, merge or cross. A bus with nowhere left to
   * wait, as in a full terminal, is not drawn until there is room. Where its own direction has a second lane
   * and that lane is free, a bus held up behind a slower one pulls out and passes. Before tram tracks a bus
   * waits until it can clear them ahead of the next train.
   */
  private queue(dt: number) {
    // Squares of 20 m, each with a chain of the boxes in it. The table is kept and only the squares used are wiped.
    const { head, tail, used } = this.grid, boxes: Box[] = [], next: number[] = []
    for (const k of used) head[k] = 0
    used.length = 0
    const key = (x: number, z: number) => Math.min(WIDE - 2, Math.max(1, Math.floor(x / 20) + (WIDE >> 1))) * WIDE + Math.min(WIDE - 2, Math.max(1, Math.floor(z / 20) + (WIDE >> 1)))
    const put = (o: Box) => { const k = key(o.x, o.z), n = boxes.push(o); next.push(0); if (head[k]) next[tail[k] - 1] = n; else { head[k] = n; used.push(k) } tail[k] = n }
    const mine: Box[] = []
    for (const v of this.vehicles.values()) {
      if (v.route.rail) {
        if (v.alpha) for (const o of cars(v)) put(o)
      } else { const o = { v, x: v.x, y: v.y, z: v.z, c: Math.cos(v.a), s: Math.sin(v.a), l: 6.8 }; mine.push(o); if (!v.hid) put(o) }
    }
    const near = (b: Box, test: (o: Box) => boolean) => {
      const k = key(b.x, b.z)
      for (let i = -WIDE; i <= WIDE; i += WIDE) for (let j = -1; j < 2; j++) for (let n = head[k + i + j]; n; n = next[n - 1]) { const o = boxes[n - 1]; if (o.v !== b.v && Math.abs(o.y - b.y) < 2.5 && test(o)) return true }
      return false
    }
    /** The place `left` metres to the left of where it is now, stretched to the front and back. */
    const beside = (b: Box, left: number, front: number, back: number): Box => ({ ...b, x: b.x + b.s * left + b.c * (front - back) / 2, z: b.z - b.c * left + b.s * (front - back) / 2, l: b.l + (front + back) / 2 })
    for (const b of mine) {
      const v = b.v, at = v.s - v.lag; let wait = false, slow = false, on: Crossing | undefined
      for (const x of this.crossings.of(v.route)) {
        const line = x.from - HALF - STOP
        if (at < line - 1 || at > x.to + HALF) continue
        if (at > line + 2.5) { if (v.alpha) on = x } else if (v.alpha && this.blocked(v, x)) wait = true
        break
      }
      if (on) this.across.set(v, on); else this.across.delete(v)
      const hit = near(b, o => {
        const dx = o.x - b.x, dz = o.z - b.z, ahead = dx * b.c + dz * b.s, behind = -(dx * o.c + dz * o.s)
        // A bus not on screen yet makes way for every one that is.
        if (v.alpha && !o.v.alpha) return false
        if (!o.v.route.rail && (v.alpha || !o.v.alpha) && !v.hid && (Math.abs(ahead - behind) < 0.02 ? o.v.id > v.id : ahead < behind)) return false
        if (touch(b, o, 0, 0.12)) return true
        if (!wait && touch(b, o, 1.5, 0.12)) { wait = true; slow = !o.v.route.rail && b.c * o.c + b.s * o.s > 0.94 }
        return false
      })
      // Waiting holds it still; only a bus not yet seen may be moved back quickly.
      if (hit) v.lag += v.alpha ? v.moved + dt * 2 : dt * 80
      else if (wait && v.side < SIDE * 0.8) v.lag += v.moved
      else v.lag = Math.max(0, v.lag - dt * Math.min(5, 1 + v.lag * 0.12))
      v.hid = hit && (v.hid || v.lag > 160 || v.lag > v.s)
      v.lag = Math.min(v.lag, v.s, 160); v.hit = hit
      const room = (ahead: number) => { const q = v.route.pass; for (let i = 0; i < q.length; i += 2) if (at >= q[i] && at + ahead <= q[i + 1]) return true; return false }
      if (!v.out) v.out = slow && v.lag > 4 && v.alpha === 1 && room(45) && !near(beside(b, SIDE, 14, 6), o => touch(beside(b, SIDE, 14, 6), o, 0, 0.1))
      else if (!room(12) || !near(beside(b, -v.side, 5, 4), o => touch(beside(b, -v.side, 5, 4), o, 0, 0.1))) v.out = false
      const go = (v.out ? SIDE : 0) - v.side
      // Beside another bus it stays out until there is room to move back in.
      if (v.out || v.side < 0.4 || !room(0) || !near(beside(b, -Math.min(v.side, 1), 1, 1), o => touch(beside(b, -Math.min(v.side, 1), 1, 1), o, 0, 0.05))) v.side += Math.sign(go) * Math.min(Math.abs(go), dt * 1.1)
    }
  }

  /** Whether a bus at the line before tram tracks has to wait: a train comes before it would be clear, or it would stop on them. */
  private blocked(v: Vehicle, x: Crossing) {
    const t = this.shownAt(), clear = x.to + HALF, trains = [...this.vehicles.values()].filter(o => o.alpha && x.rails.has(o.route.id))
    for (let d = 0; d <= 30; d += 1.5) {
      for (const o of trains) { const w = x.rails.get(o.route.id)!, s = along(o.fixes, t + d); if (s - Math.max(0, o.lag - d * 6) > w[0] - 6 && s - o.lag - TRAIN < w[1] + 2) return true }
      if (d >= 3 && along(v.fixes, t + d) - Math.max(0, v.lag - d * 1.2) > clear) return false
    }
    return true
  }

  /** Expected arrival at distance s, unix seconds: the last real report plus the timetable's running time at today's real pace. */
  arrival(v: Vehicle, s: number) {
    const n = v.fixes.length
    return v.fixes[n - 2] + (scheduleAt(v.route, s) - scheduleAt(v.route, v.fixes[n - 1])) * (this.pace[v.route.id] ?? 1)
  }
}
