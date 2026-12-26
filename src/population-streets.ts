/** A path is a count followed by (x,z) pairs. The road mesh and paint use different units. */
export interface StreetMeta { buildings: { tiles: number[][] }; ground: { road: number[][] } }

export function crossings(paint: Float32Array) {
  const result: number[] = []
  for (let i = 0; i < paint.length; i += 4 + paint[i + 3] * 3) {
    if (paint[i] === 1 || paint[i + 1] !== 3 || paint[i + 3] !== 2) continue
    const x = paint[i + 4], z = paint[i + 6], dx = paint[i + 7] - x, dz = paint[i + 9] - z
    const length = Math.hypot(dx, dz)
    if (length < 3 || length > 32) continue
    // The baker writes each stop line immediately after its zebra.
    const signals = paint[i + 11] === 4
    result.push(x + dx / 2, z + dz / 2, paint[i + 5], Math.atan2(dz, dx), length, +signals)
  }
  return new Float32Array(result)
}

type Bounds = [number, number, number, number]
/** Conservative envelopes include a shoulder's width of clearance. */
export function walls(meta: StreetMeta, buf: ArrayBuffer) {
  const grid = new Map<number, Bounds[]>()
  for (const [x, z, n, count, at] of meta.buildings.tiles) {
    const sizes = new Uint16Array(buf, at, n), p = new Int16Array(buf, at + n * 4, count * 2)
    let k = 0
    for (const size of sizes) {
      let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity
      for (let j = 0; j < size; j++) {
        const u = x + p[k++] / 10, v = z + p[k++] / 10
        l = Math.min(l, u - .65); r = Math.max(r, u + .65)
        t = Math.min(t, v - .65); b = Math.max(b, v + .65)
      }
      const box: Bounds = [l, r, t, b]
      for (let i = Math.floor(l / 32); i <= Math.floor(r / 32); i++) for (let j = Math.floor(t / 32); j <= Math.floor(b / 32); j++) {
        const key = i * 65536 + j, cell = grid.get(key)
        if (cell) cell.push(box); else grid.set(key, [box])
      }
    }
  }
  return (x: number, z: number) => grid.get(Math.floor(x / 32) * 65536 + Math.floor(z / 32))?.some(
    ([l, r, t, b]) => l <= x && x <= r && t <= z && z <= b) ?? false
}

/** Walk the outside of the road triangles, offset into the 2.6 m sidewalk.
 * Shared edges disappear in pairs. Tile seams are not curbs. */
export function walks(tile: number[], buf: ArrayBuffer, blocked: (x: number, z: number) => boolean) {
  const [x, z, n, count, at] = tile
  const p = new Int16Array(buf, at, n * 2), idx = new Uint32Array(buf, at + n * 4, count)
  const edges = new Map<number, number>()
  function edge(a: number, b: number) {
    const k = Math.min(a, b) * n + Math.max(a, b)
    if (!edges.delete(k)) edges.set(k, a * n + b)
  }
  for (let i = 0; i < count; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2]
    const area = (p[2*b] - p[2*a]) * (p[2*c+1] - p[2*a+1]) - (p[2*b+1] - p[2*a+1]) * (p[2*c] - p[2*a])
    if (area > 0) { edge(a,b); edge(b,c); edge(c,a) } else { edge(b,a); edge(c,b); edge(a,c) }
  }
  const next = new Map<number, number>()
  for (const v of edges.values()) {
    const a = Math.floor(v / n), b = v % n
    if ((p[2*a] === p[2*b] && Math.abs(p[2*a]) >= 12499) ||
        (p[2*a+1] === p[2*b+1] && Math.abs(p[2*a+1]) >= 12499)) continue
    next.set(a, b)
  }
  const paths: number[] = [], path: number[] = []
  let length = 0
  function end() {
    if (length >= 14) paths.push(path.length / 2, ...path)
    path.length = 0; length = 0
  }
  function point(u: number, v: number) {
    if (path.length) {
      const span = Math.hypot(u - path[path.length - 2], v - path[path.length - 1])
      if (span < .05) return
      if (span > 2) end()
      else {
        length += span
        // Keep a whole straight as two points even though we check walls
        // between its ends. A turn always keeps its own vertex.
        const i = path.length - 2
        if (i >= 2) {
          const dx = path[i]-path[i-2], dz = path[i+1]-path[i-1]
          const du = u-path[i], dv = v-path[i+1]
          if (Math.abs(dx*dv-dz*du) < .00001 && dx*du+dz*dv > 0) path.length -= 2
        }
      }
    }
    path.push(u, v)
    if (length >= 105) { end(); path.push(u,v) }
  }
  for (let a of next.keys()) {
    while (next.has(a)) {
      const b = next.get(a)!
      next.delete(a)
      const ax = x + p[2*a] / 10, az = z + p[2*a+1] / 10
      const dx = (p[2*b] - p[2*a]) / 10, dz = (p[2*b+1] - p[2*a+1]) / 10
      const d = Math.hypot(dx,dz)
      if (d > .01) {
        const steps = Math.ceil(d / .85)
        for (let j = 0; j <= steps; j++) {
          const u = ax + dx * j / steps + dz / d * 1.12, v = az + dz * j / steps - dx / d * 1.12
          if (blocked(u,v)) end()
          else point(u,v)
        }
      }
      a = b
    }
    end()
  }
  return new Float32Array(paths)
}
