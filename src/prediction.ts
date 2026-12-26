import { isHeavyRail, type Route } from './shared/routes.ts'
import { along } from './shared/geo.ts'

export const STALE_AFTER = 120

/** One bounded forecast per observation. Never use predicted distance as a new measurement. */
export function prediction(route: Route, fixes: number[], pace: number) {
  const t = fixes.at(-2)!, s = fixes.at(-1)!, gap = t - fixes.at(-4)!
  const lastSpeed = (s - fixes.at(-3)!) / gap
  const cap = isHeavyRail(route) ? 50 : route.rail ? 23 : 28
  const advance = gap >= 5 && gap <= STALE_AFTER && lastSpeed > .5 && lastSpeed <= cap * 1.15
  let speed = advance ? Math.min(cap, lastSpeed) : 0
  const i = route.stops.findIndex(stop => stop.s > s)
  const next = route.stops[i], prev = route.stops[i - 1]
  if (speed && prev && next && !isHeavyRail(route) && next.t > prev.t) {
    const typical = (next.s - prev.s) / ((next.t - prev.t) * pace)
    if (typical > 0 && typical <= cap) speed = .55 * speed + .45 * Math.min(typical, 2 * speed)
  }
  // Allow for train dwell. Don't predict a departure from a station.
  const limit = route.rail && next ? next.s : route.line.length
  if (route.rail && route.stops.some(stop => Math.abs(stop.s - s) < 30)) speed = 0
  return {
    fixes, pace,
    at(now: number) {
      if (now < t) return along(fixes, now)
      const elapsed = Math.min(90, now - t), slowing = Math.max(0, elapsed - 60)
      return Math.min(limit, s + speed * (elapsed - slowing * slowing / 60))
    }
  }
}
