import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Tracker } from '../server/feed.ts'
import { isHeavyRail, readRoutes, type RawStop } from '../src/shared/routes.ts'
import { railwayCar } from '../src/vehicles.ts'

const data = (file: string) => readFileSync(new URL('../public/data/' + file, import.meta.url))
const routes = readRoutes(JSON.parse(data('routes.json').toString()), new Int16Array(new Uint8Array(data('lines.bin')).buffer))
const stops: RawStop[] = JSON.parse(data('stops.json').toString())
const trains = [...routes.values()].filter(isHeavyRail)

test('Ministry train numbers share mapped tracks and call at their own stations in order', () => {
  assert.ok(trains.length > 0)
  const paths = new Set(trains.map(r => r.line))
  assert.ok(paths.size < trains.length)
  const codes = new Set<string>()
  for (const r of trains) {
    assert.ok(r.dest[0] && r.dest[1] && r.short && r.stops.length)
    let last = -1, time = -1
    for (const { stop, s, t } of r.stops) {
      const [code, he, en, x, z] = stops[stop]
      codes.add(code)
      assert.ok(he && en && s > last && s <= r.line.length && t >= time, String(r.id))
      const at = r.line.sample(s, { x: 0, y: 0, z: 0, a: 0 })
      assert.ok(Math.hypot(x - at.x, z - at.z) < 60, he)
      last = s; time = t
    }
  }
  for (const station of ['17090', '17104', '17046', '17038', '17036', '17044', '17102', '17056']) assert.ok(codes.has(station))
  for (const { p, n } of paths) for (let i = 2; i < n; i++) {
    const j = i * 2
    const dot = (p[j] - p[j-2]) * (p[j-2] - p[j-4]) + (p[j+1] - p[j-1]) * (p[j-1] - p[j-3])
    assert.ok(dot >= 0, 'train must not reverse at a switch')
  }
})

test('a fast train retains its fixes and departure even when one reading omits it', () => {
  const r = trains.find(r => r.line.length > 15000)!
  const tracker = new Tracker(routes)
  const fix = (s: number, t: number, departs: number) => {
    const { x, z } = r.line.sample(s, { x: 0, y: 0, z: 0, a: 0 })
    return { id: '2-test', route: r.id, t, x, z, from: 0, departs }
  }
  tracker.add([fix(3000, 1000, 900), fix(5650, 1060, NaN)])
  const live = tracker.live(1060000, 0, 0)
  assert.deepEqual(live.vehicles[0].slice(2), [840, 3000, 900, 5650])
  assert.equal(live.departures?.['2-test'], 900)
  tracker.add([fix(5700, 1120, 1100)])
  assert.deepEqual(tracker.tracks.get('2-test')?.fixes, [1120, 5700])
  assert.deepEqual(tracker.live(1500000, 0, 0).departures, {})
})

test('both train detail levels have full-size coaches and only cabs carry signal lights', () => {
  for (const cab of [true, false]) for (const detail of [true, false]) {
    const g = railwayCar(cab, detail)
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    assert.ok(max.x - min.x > 20 && max.x - min.x < 20.4)
    assert.ok(max.y > 4.3 && max.y < 4.5 && max.z - min.z > 3)
    assert.equal(g.attributes.color.itemSize, 4)
    const parts = new Set(g.attributes._part.array)
    assert.equal(parts.has(3) && parts.has(4), cab)
    assert.ok(parts.has(2))
    g.dispose()
  }
})
