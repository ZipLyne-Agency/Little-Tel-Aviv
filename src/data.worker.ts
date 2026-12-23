import { CARS, PAINT, TREES } from './cells.ts'
import { FRAME } from './shared/geo.ts'
import { unpack } from './shared/pack.ts'

/** Downloads the map and turns it into arrays the graphics chip can take as they are, so the page itself never has to stop for it. */
export interface Part { layer: string; x: number; z: number; pos: ArrayBufferView; idx: Uint32Array<ArrayBuffer> }
export interface Cell { x: number; z: number }
export interface Data {
  ground: { meta: Record<string, unknown>; parts: Part[]; most: number }
  works: { size: number; parts: Part[] }
  buildings: ArrayBuffer
  trees: (Cell & { spot: Float32Array<ArrayBuffer> })[]
  cars: (Cell & { rows: Uint16Array<ArrayBuffer> })[]
  paint: (Cell & { layer: number; steel: boolean; pos: Float32Array<ArrayBuffer>; run: Float32Array<ArrayBuffer>; idx: Uint32Array<ArrayBuffer> })[]
}

const get = async (f: string) => { const r = await fetch(`/data/${f}?v=${__DATA__}`); if (!r.ok) throw new Error(`${f} ${r.status}`); return r }
const packed = async (f: string) => unpack(await (await get(f)).arrayBuffer())
/** Sorts rows into squares of the map. */
function squares(n: number, at: (i: number) => [number, number], size: number) {
  const cells = new Map<number, number[]>()
  for (let i = 0; i < n; i++) { const [x, z] = at(i), k = (Math.floor(x / size) + 1000) * 5000 + Math.floor(z / size) + 1000, c = cells.get(k); if (c) c.push(i); else cells.set(k, [i]) }
  return [...cells].map(([k, rows]) => ({ x: (Math.floor(k / 5000) - 999.5) * size, z: (k % 5000 - 999.5) * size, rows }))
}

const jobs: { [K in keyof Data]: () => Promise<Data[K]> } = {
  async ground() {
    const [meta, buf] = await Promise.all([get('city.json').then(r => r.json()), packed('ground.bin')]), parts: Part[] = []; let most = 0
    for (const [layer, list] of Object.entries<number[][]>(meta.ground)) for (const [x, z, n, count, at] of list) {
      const src = new Int16Array(buf, at, n * 2), pos = new Int16Array(n * 4)
      for (let v = 0; v < n; v++) { pos[v * 4] = src[v * 2]; pos[v * 4 + 2] = src[v * 2 + 1] }
      parts.push({ layer, x, z, pos, idx: new Uint32Array(buf.slice(at + n * 4, at + n * 4 + count * 4)) }); most = Math.max(most, n)
    }
    delete meta.ground
    return { meta, parts, most }
  },
  async works() {
    const [meta, buf] = await Promise.all([get('works.json').then(r => r.json() as Promise<{ size: number; layers: Record<string, number[][]> }>), packed('works.bin')]), parts: Part[] = []
    for (const [layer, list] of Object.entries(meta.layers)) for (const [x, z, n, count, at] of list) {
      const idx = new Uint32Array(buf.slice(at + n * 8, at + n * 8 + count * 4)); let pos: ArrayBufferView
      if (layer === 'lid') { const f = new Float32Array(buf, at, n * 2), p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[3 * i] = f[2 * i]; p[3 * i + 2] = f[2 * i + 1] } pos = p } else pos = new Int16Array(buf.slice(at, at + n * 8))
      parts.push({ layer, x, z, pos, idx })
    }
    return { size: meta.size, parts }
  },
  buildings: () => packed('buildings.bin'),
  async trees() {
    const t = new Int16Array(await packed('trees.bin'))
    return squares(t.length / 3, i => [t[3 * i] / 2, t[3 * i + 1] / 2], TREES).map(({ x, z, rows }) => {
      const spot = new Float32Array(rows.length * 4)
      // Place, crown radius, and a number from 0 to 1 that makes each tree its own.
      rows.forEach((i, n) => { const a = t[3 * i] / 2, b = t[3 * i + 1] / 2; spot.set([a - x, b - z, t[3 * i + 2] / 100, (Math.abs(Math.sin(a * 12.9898 + b * 78.233)) * 43758.5) % 1], n * 4) })
      return { x, z, spot }
    })
  },
  async cars() {
    const d = new Uint16Array(await packed('cars.bin'))
    return squares(d.length / 4, i => [d[4 * i] * 0.4, d[4 * i + 1] * 0.4], CARS).map(({ x, z, rows }) => {
      const out = new Uint16Array(rows.length * 4); rows.forEach((i, n) => out.set(d.subarray(4 * i, 4 * i + 4), n * 4))
      return { x: FRAME.x0 + x, z: FRAME.z0 + z, rows: out }
    })
  },
  async paint() {
    const f = new Float32Array(await (await get('paint.bin')).arrayBuffer()), cells = new Map<string, { layer: number; steel: boolean; pos: number[]; run: number[]; idx: number[]; x: number; z: number }>()
    for (let i = 0; i < f.length;) {
      const layer = f[i], kind = f[i + 1], half = f[i + 2] / 2, n = f[i + 3], at = i + 4; i = at + n * 3
      const steel = kind === 5 || kind === 7, lift = layer ? 0.04 : 0, cx = Math.floor(f[at] / PAINT), cz = Math.floor(f[at + 2] / PAINT), k = `${layer},${steel},${cx},${cz}`
      let c = cells.get(k); if (!c) cells.set(k, c = { layer, steel, pos: [], run: [], idx: [], x: (cx + 0.5) * PAINT, z: (cz + 0.5) * PAINT })
      let s = 0, px = 0, pz = 0
      for (let j = 0; j < n; j++) {
        const x = f[at + 3 * j], y = f[at + 3 * j + 1], z = f[at + 3 * j + 2], a = Math.max(0, j - 1), b = Math.min(n - 1, j + 1)
        // Mitered, so a line keeps its width round a bend.
        const ux = x - f[at + 3 * a], uz = z - f[at + 3 * a + 2], vx = f[at + 3 * b] - x, vz = f[at + 3 * b + 2] - z, lu = Math.hypot(ux, uz) || 1, lv = Math.hypot(vx, vz) || 1
        let mx = ux / lu + vx / lv, mz = uz / lu + vz / lv; const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l
        const w = half / Math.max(0.6, lu > 1e-6 && j ? (mx * ux + mz * uz) / lu : 1), nx = -mz * w, nz = mx * w
        if (j) s += Math.hypot(x - px, z - pz)
        px = x; pz = z
        const v = c.pos.length / 3; c.pos.push(x + nx, y + lift, z + nz, x - nx, y + lift, z - nz); c.run.push(s, kind, half, s, kind, -half)
        if (j) c.idx.push(v - 2, v - 1, v, v - 1, v + 1, v)
      }
    }
    return [...cells.values()].map(c => ({ layer: c.layer, steel: c.steel, x: c.x, z: c.z, pos: new Float32Array(c.pos), run: new Float32Array(c.run), idx: new Uint32Array(c.idx) }))
  },
}

/** Every buffer inside a result, so it is handed over instead of copied. */
function buffers(v: unknown, out = new Set<ArrayBuffer>()): Set<ArrayBuffer> {
  if (v instanceof ArrayBuffer) out.add(v)
  else if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer)
  else if (v && typeof v === 'object') for (const q of Object.values(v)) buffers(q, out)
  return out
}
addEventListener('message', async (e: MessageEvent<keyof Data>) => {
  try { const data = await jobs[e.data](); postMessage({ job: e.data, data }, { transfer: [...buffers(data)] }) } catch (error) { postMessage({ job: e.data, error: String(error) }) }
})
