import { Line } from './geo.ts'

export type RawRoute = [id: number, rail: 0 | 1, short: string, agency: number, he: string, en: string, first: number, count: number, stops: number[], clip: number, under: [number, number][], x0: number, z0: number, pass: number[]]
export type RawStop = [code: string, he: string, en: string, x: number, z: number]

export interface Route {
  id: number; rail: boolean; short: string; agency: number; dest: [he: string, en: string]
  line: Line
  /** Stops in order: index into the stop list, distance along the line, scheduled seconds from the first stop. */
  stops: { stop: number; s: number; t: number }[]
  /** Distance along the full route where the baked part starts. */
  clip: number
  /** Stretches of the line that run underground. */
  under: [number, number][]
  /** Stretches with a second lane in the same direction, as from, to, from, to: a bus can pass another there. */
  pass: number[]
}

export const isHeavyRail = (r: Pick<Route, 'rail' | 'agency'>) => r.rail && r.agency === 2

/** `lines.bin` holds every line one after another, column by column: steps in x, steps in z, heights, all in decimetres. */
export function readRoutes(raw: RawRoute[], columns: Int16Array): Map<number, Route> {
  const out = new Map<number, Route>(), total = columns.length / 3
  const paths = new Map<number, Line>()
  for (const [id, rail, short, agency, he, en, first, count, st, clip, under, x0, z0, pass] of raw) {
    // Many train numbers share a single physical path in the bake.
    let line = paths.get(first)
    if (!line) {
      const p = new Float32Array(count * 2), h = new Float32Array(count)
      for (let i = 0, x = x0, z = z0; i < count; i++) {
        x += columns[first + i]; z += columns[total + first + i]
        p[2 * i] = x / 10; p[2 * i + 1] = z / 10; h[i] = columns[2 * total + first + i] / 10
      }
      paths.set(first, line = new Line(p, h))
    }
    const stops: Route['stops'] = []
    for (let i = 0; i < st.length; i += 3) stops.push({ stop: st[i], s: st[i + 1], t: st[i + 2] })
    out.set(id, { id, rail: !!rail, short, agency, dest: [he, en], line, stops, clip, under, pass: pass ?? [] })
  }
  return out
}

/** Scheduled seconds from the route's first stop at distance s. */
export function scheduleAt(r: Route, s: number): number {
  const q = r.stops
  if (s <= q[0].s) return q[0].t
  for (let i = 1; i < q.length; i++) if (s <= q[i].s) {
    const a = q[i - 1], b = q[i]
    return a.t + (b.t - a.t) * (s - a.s) / (b.s - a.s || 1)
  }
  return q[q.length - 1].t
}

/**
 * What the server sends: vehicles as [id, route id, t0, s0, t1, s1, ...], times in seconds after `base`.
 * `pace` is how long each route really takes right now, as a multiple of its timetable.
 */
export interface Live {
  /** SIRI scheduled departure at the trip origin, in Unix seconds by vehicle ID. */
  departures?: Record<string, number>
  pace: Record<number, number>; now: number; base: number; snapshot: number; next: number; vehicles: (string | number)[][]
}
