import earcut from 'earcut'
import { balconies, baysOf, floorsOf, Kind } from './dress.ts'
import { shown } from './height.ts'

/** Edges that belong to one triangle only: the outline of a flat layer, without the seams between tiles. */
function outline(pos: Int16Array, idx: Uint32Array) {
  const n = idx.length, keys = new Float64Array(n), out: number[] = []
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
  for (let i = 0; i < pos.length; i += 2) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); z0 = Math.min(z0, pos[i + 1]); z1 = Math.max(z1, pos[i + 1]) }
  for (let i = 0; i < n; i++) { const a = idx[i], b = idx[i % 3 === 2 ? i - 2 : i + 1]; keys[i] = Math.min(a, b) * 67108864 + Math.max(a, b) }
  keys.sort()
  for (let i = 0; i < n; i++) {
    if (keys[i] === keys[i + 1] || keys[i] === keys[i - 1]) continue
    const a = Math.floor(keys[i] / 67108864), b = keys[i] - a * 67108864, ax = pos[2 * a], az = pos[2 * a + 1], bx = pos[2 * b], bz = pos[2 * b + 1]
    if ((ax === bx && (ax === x0 || ax === x1)) || (az === bz && (az === z0 || az === z1))) continue
    out.push(a, b)
  }
  return new Uint32Array(out)
}
/** A strip along both sides of an outline, two triangles to an edge: the pavement. The street itself is painted over its inner half. */
function strip(pos: Int16Array, lines: Uint32Array, half: number) {
  const n = lines.length / 2, p = new Int16Array(n * 16), idx = new Uint32Array(n * 6)
  for (let e = 0; e < n; e++) {
    const a = lines[2 * e], b = lines[2 * e + 1], ax = pos[2 * a], az = pos[2 * a + 1], bx = pos[2 * b], bz = pos[2 * b + 1], l = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / l * half, uz = (bz - az) / l * half, o = e * 16, k = 0.42
    p.set([ax - ux * k - uz, 0, az - uz * k + ux, 0, ax - ux * k + uz, 0, az - uz * k - ux, 0, bx + ux * k + uz, 0, bz + uz * k - ux, 0, bx + ux * k - uz, 0, bz + uz * k + ux, 0], o)
    const v = e * 4; idx.set([v, v + 2, v + 1, v, v + 3, v + 2], e * 6)
  }
  return { p, idx }
}

onmessage = (e: MessageEvent<{ key: number; buf: ArrayBuffer; count: number; points: number; skip: number[] } | { key: number; pos: Int16Array; idx: Uint32Array }>) => {
  if ('idx' in e.data) { const lines = outline(e.data.pos, e.data.idx); const walk = strip(e.data.pos, lines, 26); postMessage({ key: e.data.key, lines, walk }, { transfer: [lines.buffer, walk.p.buffer, walk.idx.buffer] }); return }
  const { key, buf, count, points, skip } = e.data
  const sizes = new Uint16Array(buf, 0, count), tops = new Uint16Array(buf, count * 2, count), xy = new Int16Array(buf, count * 4, points * 2), faces = new Uint8Array(buf, count * 4 + points * 4, points)
  const n = points * 5 + count * 12, pos = new Int16Array(n * 4), nor = new Int8Array(n * 4), face = new Int16Array(n * 4), roof: number[] = [], walls = new Uint32Array(points * 6)
  const towers: number[] = [], props: number[] = [], outer: number[] = [], edges = new Uint32Array(points * 2 + count * 10)
  let ed = 0, v = 0, w = 0, at = 0
  for (let b = 0; b < count; b++) {
    if (skip.includes(b)) { at += sizes[b]; continue }
    const m = sizes[b], real = tops[b] & 255, h = real * 10, kind = tops[b] >> 8 & 7, tint = (b * 2654435761 >>> 24) & 127, seed = (b * 2654435761 >>> 10) & 1023
    const ring = xy.subarray(at * 2, (at + m) * 2), rnd = (n: number) => { const s = Math.sin((b + 1) * 12.9898 + n * 78.233) * 43758.5453; return s - Math.floor(s) }
    const tiled = m === 4 && (tops[b] >> 11 & 1) === 1, floors = floorsOf(kind, real), dress = (shop: number) => kind + 8 * shop + 16 * (tiled ? 1 : 0) + 32 * seed
    let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9
    for (let i = 0; i < m; i++) { bx0 = Math.min(bx0, ring[2 * i]); bx1 = Math.max(bx1, ring[2 * i]); bz0 = Math.min(bz0, ring[2 * i + 1]); bz1 = Math.max(bz1, ring[2 * i + 1]) }
    const half = (Math.min(bx1 - bx0, bz1 - bz0) + (bx1 - bx0 + bz1 - bz0) / 2) / 42
    if (shown(real) > 24) towers.push((bx0 + bx1) / 20, (bz0 + bz1) / 20, half, shown(real))
    const put = (x: number, y: number, z: number, top: number, nx: number, ny: number, nz: number, a: number, c: number, d: number) => { pos.set([x, y, z, top], v * 4); nor.set([nx, ny, nz, tint], v * 4); face.set([0, a, c, d], v * 4); return v++ }
    if (tiled) {
      // A hipped roof: four slopes up to a ridge along the longer way.
      const p = (i: number): [number, number] => [ring[2 * (i % 4)], ring[2 * (i % 4) + 1]], len = (i: number) => Math.hypot(p(i + 1)[0] - p(i)[0], p(i + 1)[1] - p(i)[1]), o = len(0) >= len(1) ? 0 : 1, wide = Math.min(len(o + 1), len(o)), rise = Math.min(34, wide * 0.3), inset = Math.min(0.5, wide * 0.5 / len(o))
      const mid = (i: number, j: number) => [(p(i)[0] + p(j)[0]) / 2, (p(i)[1] + p(j)[1]) / 2], e0 = mid(o + 3, o), e1 = mid(o + 1, o + 2), r0 = [e0[0] + (e1[0] - e0[0]) * inset, e0[1] + (e1[1] - e0[1]) * inset], r1 = [e1[0] - (e1[0] - e0[0]) * inset, e1[1] - (e1[1] - e0[1]) * inset]
      const slope = (c: number[][], tops_: number[]) => {
        const [A, B, C] = c, ux = B[0] - A[0], uy = tops_[1] - tops_[0], uz = B[1] - A[1], vx = C[0] - A[0], vy = tops_[2] - tops_[0], vz = C[1] - A[1]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1, up = ny < 0 ? -127 / l : 127 / l; nx *= up; ny *= up; nz *= up
        const first = v; c.forEach((q, i) => put(q[0], h, q[1], tops_[i], nx, ny, nz, 0, dress(0), 0)); for (let i = 2; i < c.length; i++) ny > 0 && up > 0 ? roof.push(first, first + i - 1, first + i) : roof.push(first, first + i, first + i - 1); return first
      }
      const e = slope([p(o), p(o + 1), r1, r0], [h, h, h + rise, h + rise]), g = slope([p(o + 2), p(o + 3), r0, r1], [h, h, h + rise, h + rise]); slope([p(o + 1), p(o + 2), r1], [h, h, h + rise]); slope([p(o + 3), p(o), r0], [h, h, h + rise])
      for (const [i, j] of [[e, e + 1], [g, g + 1], [e + 1, g], [g + 1, e], [e + 2, e + 3]]) { edges[ed++] = i; edges[ed++] = j }
    } else {
      const start = roof.length
      for (const i of earcut(ring as unknown as number[])) roof.push(v + i)
      // earcut keeps the ring's winding; flip so roofs face up with z pointing south.
      for (let i = roof.length - 1; i >= start + 2; i -= 3) {
        const [p, q, r] = [roof[i - 2] - v, roof[i - 1] - v, roof[i] - v]
        if ((ring[2 * q] - ring[2 * p]) * (ring[2 * r + 1] - ring[2 * p + 1]) - (ring[2 * q + 1] - ring[2 * p + 1]) * (ring[2 * r] - ring[2 * p]) > 0) { const s = roof[i]; roof[i] = roof[i - 1]; roof[i - 1] = s }
      }
      const first = v
      for (let i = 0; i < m; i++) { edges[ed++] = v; edges[ed++] = i === m - 1 ? first : v + 1; put(ring[2 * i], h, ring[2 * i + 1], h, 0, 127, 0, 0, dress(0), 0) }
    }
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, x0 = ring[2 * i], z0 = ring[2 * i + 1], x1 = ring[2 * j], z1 = ring[2 * j + 1], facing = faces[at + i]
      const l = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (z1 - z0) / l, nz = -(x1 - x0) / l, bays = baysOf(kind, l / 10), shop = facing === 2 && floors > 1 && kind !== Kind.Works && l > 40 ? 1 : 0
      const [from, to, gaps] = floors > 1 ? balconies(kind, bays, facing, rnd(kind === Kind.Tower ? 1 : i * 3.7)) : [0, 0, 0], a = bays + 64 * floors, c = dress(shop), d = from + 64 * to + 4096 * gaps
      for (const [x, y, z, u] of [[x0, 0, z0, 0], [x1, 0, z1, bays], [x1, h, z1, bays], [x0, h, z0, 0]]) { const k = put(x, y, z, h, Math.round(nx * 127), 0, Math.round(nz * 127), a, c, d); face[k * 4] = u * 64 }
      walls.set([v - 4, v - 2, v - 3, v - 4, v - 1, v - 2], w); w += 6
      // Balconies stand out from the wall wherever the paint shows one; awnings hang over shop windows.
      const turn = Math.atan2(nz, nx), step = l / 10 / Math.max(1, bays), hang = (a0: number, a1: number, y: number, sort: number, deep: number) => { const u = (a0 + a1) / 2 / bays; outer.push((x0 + (x1 - x0) * u) / 10, (z0 + (z1 - z0) * u) / 10, y, turn, (a1 - a0) * step - (sort ? 0.3 : 0.35), deep, real, c + (sort ? 0.5 : 0)) }
      if (to > from) for (let f = 1; f < floors; f++) for (let p = from; p < to; p++) {
        if (gaps && (p - from) % 3 === 2) continue
        let q = p + 1; const most = kind === Kind.White ? 9 : 2; while (q < to && q - p < most && !(gaps && (q - from) % 3 === 2)) q++
        hang(p, q, f * real / floors, 0, kind === Kind.Tower ? 1.7 : 1.35); p = q - 1
      }
      if (shop) for (let p = 0; p < bays; p++) if (rnd(i * 5.1 + p) < 0.55) { hang(p, p + 1, Math.min(3.1, real / floors * 0.84), 1, 1.5) }
    }
    // What stands on the roof: a few solar water heaters facing south, and a stair head on the bigger blocks.
    if (h > 55 && m < 90 && !tiled) {
      let area = 0, long = 0, turn = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
      for (let i = 0; i < m; i++) {
        const j = (i + 1) % m, ax = ring[2 * i], az = ring[2 * i + 1], dx = ring[2 * j] - ax, dz = ring[2 * j + 1] - az, l = dx * dx + dz * dz
        area += ax * ring[2 * j + 1] - ring[2 * j] * az; if (l > long) { long = l; turn = Math.atan2(dz, dx) }
        x0 = Math.min(x0, ax); x1 = Math.max(x1, ax); z0 = Math.min(z0, az); z1 = Math.max(z1, az)
      }
      area = Math.abs(area) / 200
      const inside = (x: number, z: number, r: number) => {
        let odd = false
        for (let i = 0, j = m - 1; i < m; j = i++) {
          const ax = ring[2 * j], az = ring[2 * j + 1], dx = ring[2 * i] - ax, dz = ring[2 * i + 1] - az, u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
          if (Math.hypot(ax + dx * u - x, az + dz * u - z) < r) return false
          if ((ring[2 * i + 1] > z) !== (az > z) && x < dx * (z - az) / dz + ax) odd = !odd
        }
        return odd
      }
      if (area > 90 && area < 2600) {
        const cos = Math.cos(turn), sin = Math.sin(turn), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, R = Math.hypot(x1 - x0, z1 - z0) / 2, most = kind === Kind.Office || kind === Kind.Works || h > 300 ? 1 : Math.min(4, 1 + area / 160)
        let done = 0
        if (area > 150) { const x = cx + cos * (rnd(1) - 0.5) * R * 0.6, z = cz + sin * (rnd(1) - 0.5) * R * 0.6; if (inside(x, z, 26)) { props.push(x / 10, z / 10, h / 10, turn, 1, 0.85 + rnd(2) * 0.4); done++ } }
        const sx = done ? props[props.length - 6] * 10 : 1e9, sz = done ? props[props.length - 5] * 10 : 1e9
        for (let r = -R + 20; r < R && done < most; r += 44) for (let c = -R + 20; c < R && done < most; c += 34) {
          const x = cx + cos * c - sin * r, z = cz + sin * c + cos * r
          if (rnd(done + c * 0.31 + r * 0.17) > 0.62 || Math.hypot(x - sx, z - sz) < 40 || !inside(x, z, 17)) continue
          props.push(x / 10, z / 10, h / 10, turn + (cos < 0 ? Math.PI : 0), 0, 0.8 + rnd(c) * 0.2); done++
        }
      }
    }
    at += m
  }
  const index = new Uint32Array(roof.length + w)
  index.set(roof); index.set(walls.subarray(0, w), roof.length)
  // Balconies come sorted into squares of 250 m, so only those near the camera are drawn.
  const N = outer.length / 8, cell = (i: number) => Math.min(3, Math.max(0, Math.floor(outer[8 * i] / 250) + 2)) * 4 + Math.min(3, Math.max(0, Math.floor(outer[8 * i + 1] / 250) + 2)), order = Array.from({ length: N }, (_, i) => i).sort((p, q) => cell(p) - cell(q)), out = new Float32Array(N * 8), cells: number[] = new Array(17).fill(0)
  order.forEach((i, k) => { for (let j = 0; j < 8; j++) out[8 * k + j] = outer[8 * i + j]; cells[cell(i) + 1]++ })
  for (let i = 0; i < 16; i++) cells[i + 1] += cells[i]
  // Roof objects the same way, water heaters before stair heads.
  const T = props.length / 6, spot = (i: number) => 16 * props[6 * i + 4] + Math.min(3, Math.max(0, Math.floor(props[6 * i] / 250) + 2)) * 4 + Math.min(3, Math.max(0, Math.floor(props[6 * i + 1] / 250) + 2)), rank = Array.from({ length: T }, (_, i) => i).sort((p, q) => spot(p) - spot(q)), on = new Float32Array(T * 6), caps: number[] = new Array(33).fill(0)
  rank.forEach((i, k) => { for (let j = 0; j < 6; j++) on[6 * k + j] = props[6 * i + j]; caps[spot(i) + 1]++ })
  for (let i = 0; i < 32; i++) caps[i + 1] += caps[i]
  const line = edges.slice(0, ed), P = pos.slice(0, v * 4), R = nor.slice(0, v * 4), F = face.slice(0, v * 4)
  postMessage({ key, pos: P, nor: R, face: F, index, roofs: roof.length, towers, edges: line, props: on, tops: caps, outer: out, cells }, { transfer: [on.buffer, out.buffer, line.buffer, P.buffer, R.buffer, F.buffer, index.buffer] })
}
