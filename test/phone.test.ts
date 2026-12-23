import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Governor } from '../src/quality.ts'
import { unpack } from '../src/shared/pack.ts'
import { packed } from '../scripts/pack.ts'

/** Plays `seconds` of frames whose length depends on how much detail is left. */
const play = (g: Governor, seconds: number, ms: (level: number) => number) => { let t = 0, changes = 0; while (t < seconds * 1000) { const f = ms(g.level); t += f; if (g.frame(f)) changes++ } return changes }

test('a phone that keeps up is left alone', () => {
  const g = new Governor(3, 24)
  assert.equal(play(g, 60, () => 16.7), 0); assert.equal(g.level, 0)
})
test('fewer pixels are kept when they bring more frames', () => {
  const g = new Governor(3, 24)
  play(g, 60, l => [33, 20, 17, 17][l]); assert.equal(g.level, 1)
})
test('when pixels are not the problem, a lower tier is tried next', () => {
  const g = new Governor(3, 24)
  play(g, 60, l => [40, 40, 20, 20][l]); assert.equal(g.level, 2)
})
test('a phone held at 30 frames a second gets its detail back, and is not asked again and again', () => {
  const g = new Governor(3, 24)
  const changes = play(g, 40, () => 33.3); assert.equal(g.level, 0); assert.equal(changes, 3)
  assert.ok(play(g, 600, () => 33.3) <= 9)
  assert.equal(play(new Governor(3, 33.3 * 1.4), 600, () => 33.3), 0, 'and is left alone when the pace was known from the start')
})
test('packed map files come back byte for byte', () => {
  for (const f of ['ground', 'works', 'buildings']) { const p = packed('public/data', f); assert.ok(Buffer.from(unpack(p.buffer as ArrayBuffer)).equals(readFileSync(`public/data/${f}.bin`)), f) }
  // Trees and cars are put in order of place, so the same rows come back in another order.
  for (const [f, width] of [['trees', 6], ['cars', 8]] as const) {
    const rows = (b: Buffer) => Array.from({ length: b.length / width }, (_, i) => b.toString('latin1', i * width, (i + 1) * width)).sort()
    assert.deepEqual(rows(Buffer.from(unpack(packed('public/data', f).buffer as ArrayBuffer))), rows(readFileSync(`public/data/${f}.bin`)), f)
  }
})
