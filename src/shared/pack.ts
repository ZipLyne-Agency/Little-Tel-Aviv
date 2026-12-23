/**
 * Rearranges map files so they compress to about half: neighbouring numbers become small differences, and their
 * low and high bytes are kept apart. `unpack` gives back exactly the bytes that went in.
 * A packed file is a count of runs, a type and a length for each, then the runs themselves.
 */
export type Run = [kind: 'bytes' | 'i16' | 'u32', /** How many numbers belong together, as x and z do. */ stride: number, /** Numbers in the run. */ count: number]
const KINDS = ['bytes', 'i16', 'u32'] as const, SIZE = { bytes: 1, i16: 2, u32: 4 }

export function pack(src: Uint8Array, runs: Run[]): Uint8Array {
  const total = runs.reduce((n, [k, , c]) => n + SIZE[k] * c, 0)
  if (total !== src.length) throw new Error(`runs cover ${total} of ${src.length} bytes`)
  const out = new Uint8Array(4 + runs.length * 8 + total), head = new DataView(out.buffer), from = new DataView(src.buffer, src.byteOffset, src.length)
  head.setUint32(0, runs.length, true)
  let at = 0, to = 4 + runs.length * 8
  runs.forEach(([kind, stride, count], r) => {
    head.setUint32(4 + r * 8, KINDS.indexOf(kind) | stride << 8, true); head.setUint32(8 + r * 8, count, true)
    if (kind === 'bytes') { out.set(src.subarray(at, at + count), to); at += count; to += count; return }
    const size = SIZE[kind], rows = count / stride
    for (let s = 0; s < stride; s++) {
      let last = 0
      for (let i = 0; i < rows; i++) {
        const v = size === 2 ? from.getInt16(at + (i * stride + s) * 2, true) : from.getUint32(at + (i * stride + s) * 4, true)
        const d = size === 2 ? (v - last) << 16 >> 16 : (v - last) | 0, z = size === 2 ? (d << 1 ^ d >> 15) & 0xffff : (d << 1 ^ d >> 31) >>> 0
        for (let b = 0; b < size; b++) out[to + b * rows + i] = z >>> 8 * b & 255
        last = v
      }
      to += rows * size
    }
    at += count * size
  })
  return out
}

export function unpack(file: ArrayBuffer): ArrayBuffer {
  const head = new DataView(file), n = head.getUint32(0, true), runs: [kind: number, stride: number, count: number][] = []
  let total = 0
  for (let r = 0; r < n; r++) { const k = head.getUint32(4 + r * 8, true), c = head.getUint32(8 + r * 8, true); runs.push([k & 255, k >> 8, c]); total += c * [1, 2, 4][k & 255] }
  const src = new Uint8Array(file), out = new ArrayBuffer(total), bytes = new Uint8Array(out), view = new DataView(out)
  let at = 4 + n * 8, to = 0
  for (const [kind, stride, count] of runs) {
    if (!kind) { bytes.set(src.subarray(at, at + count), to); at += count; to += count; continue }
    const rows = count / stride
    for (let s = 0; s < stride; s++) {
      let v = 0
      if (kind === 1) for (let i = 0; i < rows; i++) { const z = src[at + i] | src[at + rows + i] << 8; v = v + (z >>> 1 ^ -(z & 1)) << 16 >> 16; view.setInt16(to + (i * stride + s) * 2, v, true) }
      else for (let i = 0; i < rows; i++) { const z = (src[at + i] | src[at + rows + i] << 8 | src[at + 2 * rows + i] << 16 | src[at + 3 * rows + i] << 24) >>> 0; v = v + (z >>> 1 ^ -(z & 1)) >>> 0; view.setUint32(to + (i * stride + s) * 4, v, true) }
      at += rows * [1, 2, 4][kind]
    }
    to += count * [1, 2, 4][kind]
  }
  return out
}
