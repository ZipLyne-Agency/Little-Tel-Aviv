import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import type { RawRoute, RawStop, Route } from '../src/shared/routes.ts'
import type { Vehicle } from '../src/live.ts'
import { analyzeTransit, type ServiceCalendar } from '../src/transit-analysis.ts'

const now = Date.parse('2026-12-24T08:00:00Z') / 1000 // Thursday 10:00 in Tel Aviv
const stops: RawStop[] = [0, 120, 400, 900].map(x => [String(x), '', '', x, 0])
function bus(id: string, route: number, eta: number, stop = 0, departs?: number) {
  return { id, departs, fixes: [now - 30, 10], route: {
    id: route, short: String(route), agency: 3,
    stops: [{ stop: 3, s: 5, t: 0 }, { stop, s: eta + 30, t: 120 }, { stop: 2, s: eta + 300, t: 390 }]
  } as Route } as Vehicle
}
function snapshot(vehicles: Vehicle[], calendar?: ServiceCalendar, time = now) {
  return analyzeTransit({
    vehicles: new Map(vehicles.map(v => [v.id, v])), now: () => time,
    stale: v => v.id === 'stale', arrival: (v, s) => v.fixes[0] + s
  }, stops, calendar)
}

test('uses feed arrival times, excludes stale and passed stops and counts each pair once in the same direction', () => {
  const view = snapshot([bus('c', 1, 660), bus('stale', 1, 101), bus('b', 1, 135),
    bus('a', 1, 90), bus('reverse', 2, 110), bus('past', 1, -5)])
  assert.deepEqual(view.board(0).map(d => d.vehicle.id), ['a', 'reverse', 'b', 'c'])
  assert.deepEqual(view.board(3), [])
  assert.equal(view.bunches[0].gap, 45)
  assert.equal(view.bunches[0].followingGap, 525)
  assert.equal(view.bunches.filter(b => b.front.vehicle.id === 'a').length, 1)
})

test('transfer must allow for the walk and boarding, excludes the same line and distant stops', () => {
  const selected = bus('a', 1, 90)
  selected.route.stops.pop()
  const view = snapshot([selected, bus('early', 2, 200, 1), bus('ok', 2, 300, 1),
    bus('same', 1, 240), bus('far', 3, 450, 2), bus('tight', 4, 140)])
  const options = view.connections(selected)
  assert.equal(options.length, 1)
  assert.equal(options[0].to.vehicle.id, 'ok')
  assert.equal(options[0].wait, 210)
  assert.equal(options[0].meters, 120)
  assert.equal(options[0].walk, 190)
})

test('exact SIRI origin enables delay and dwell, never infer trip from proximity or allow dropoff-only boarding', () => {
  const calendar: ServiceCalendar = { first: '2026-12-24', cutoff: [null], routes: {
    1: [[[0, 120, 135, 3, 2, 390, 390, 2], [35940, 1]]]
  } }
  const view = snapshot([bus('matched', 1, 90, 0, now - 60), bus('near', 1, 150, 0, now - 61)], calendar)
  assert.equal(view.board(0)[0].delay, 30)
  assert.equal(view.board(0)[0].at, now + 105)
  assert.equal(view.board(0)[1].delay, undefined)
  assert.deepEqual(view.board(2), [])
  assert.deepEqual(view.last(2), [])
})

test('service dates use Jerusalem time, include overnight departures and respect Friday cutoff and exceptions', () => {
  const calendar: ServiceCalendar = { first: '2026-12-24', cutoff: [null, 59000], routes: {
    1: [[[0, 60, 60, 3], [54000, 2, 58950, 2, 61000, 2, 87000, 1]]],
    2: [[[0, 0, 0, 3], [50000, 1]]]
  } }
  assert.equal(snapshot([], calendar).last(0).at(-1)?.seconds, 87060)
  const friday = snapshot([], calendar, Date.parse('2026-12-24T22:01:00Z') / 1000)
  assert.deepEqual(friday.last(0, true), [{ route: 1, date: '2026-12-25', seconds: 54060 }])
  assert.equal(friday.last(0)[0].seconds, 61060)
  assert.deepEqual(snapshot([], calendar, now + 172800).last(0), [])
})

test('baked calendar covers the map including opposite Red Line platforms and valid stop indices', () => {
  const read = (name: string) => JSON.parse(readFileSync(new URL('../public/data/' + name + '.json', import.meta.url), 'utf8'))
  const calendar: ServiceCalendar = read('service-calendar')
  const routes: RawRoute[] = read('routes')
  const mapStops: RawStop[] = read('stops')
  assert.ok(calendar.cutoff.some(t => t && t > 0))
  for (const [id, , , , , , , , calls] of routes) {
    const patterns = calendar.routes[id]
    assert.ok(patterns?.length, 'missing route ' + id)
    const indices = new Set(calls.filter((_, i) => i % 3 === 0))
    for (const [times, starts] of patterns) {
      assert.ok(starts.length >= 2 && starts.length % 2 === 0)
      for (let i = 0; i < times.length; i += 4) assert.ok(indices.has(times[i]) && mapStops[times[i]])
    }
  }
})
