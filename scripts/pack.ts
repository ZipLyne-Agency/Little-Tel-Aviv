import { readFileSync } from 'node:fs'
import { pack, type Run } from '../src/shared/pack.ts'

/** The map files that are sent packed. The scripts keep reading and writing the plain ones. */
export const PACKED = ['ground', 'works', 'buildings', 'trees', 'cars']

/** Rows of `width` numbers put in order of place, so that neighbours in the file are neighbours on the map. */
function sorted(b: Buffer, width: number, cell: number, signed: boolean) {
  const a = signed ? new Int16Array(b.buffer, b.byteOffset, b.length / 2) : new Uint16Array(b.buffer, b.byteOffset, b.length / 2)
  const rows = Array.from({ length: a.length / width }, (_, i) => i * width), key = (i: number) => (Math.floor(a[i] / cell) + 1000) * 5000 + Math.floor(a[i + 1] / cell) + 1000
  rows.sort((p, q) => key(p) - key(q) || a[p + 1] - a[q + 1] || a[p] - a[q])
  const out = a.slice(); rows.forEach((from, i) => { for (let j = 0; j < width; j++) out[i * width + j] = a[from + j] })
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength)
}

export function packed(dir: string, name: string): Uint8Array {
  // A copy, so numbers start on their own boundaries.
  const b = Buffer.from(new Uint8Array(readFileSync(`${dir}/${name}.bin`)).buffer), json = (f: string) => JSON.parse(readFileSync(`${dir}/${f}.json`, 'utf8')), runs: Run[] = []
  if (name === 'trees') return pack(sorted(b, 3, 200, true), [['i16', 3, b.length / 2]])
  if (name === 'cars') return pack(sorted(b, 4, 100, false), [['i16', 4, b.length / 2]])
  if (name === 'buildings') {
    // A tile with an odd number of corners is followed by an empty byte.
    let end = 0
    for (const [, , n, points, at] of json('city').buildings.tiles) { if (at > end) runs.push(['bytes', 1, at - end]); runs.push(['bytes', 1, n * 4], ['i16', 2, points * 2], ['bytes', 1, points]); end = at + n * 4 + points * 5 }
    if (b.length > end) runs.push(['bytes', 1, b.length - end])
  }
  if (name === 'ground') for (const parts of Object.values<number[][]>(json('city').ground)) for (const [, , n, count] of parts) runs.push(['i16', 2, n * 2], ['u32', 1, count])
  if (name === 'works') for (const [layer, parts] of Object.entries<number[][]>(json('works').layers)) for (const [, , n, count] of parts) runs.push(layer === 'lid' ? ['bytes', 1, n * 8] : ['i16', 4, n * 4], ['u32', 1, count])
  return pack(b, runs)
}
