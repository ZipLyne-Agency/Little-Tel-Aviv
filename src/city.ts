import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { AWNING, COAT } from './dress.ts'
import { load } from './data.ts'
import type { Data } from './data.worker.ts'
import { HEIGHT } from './height.ts'
import { release } from './release.ts'
import type { Tier } from './quality.ts'
import { finish, Paint as Lines, Works } from './works.ts'

interface Meta { frame: number[]; coast: [number, number]; modelled: [tile: number, n: number][]; buildings: { size: number; tiles: number[][] }; groundSize: number }
interface Bit { x: number; z: number; mesh: THREE.Mesh; /** Another shape for up close and one for further off. */ near?: THREE.BufferGeometry; far?: THREE.BufferGeometry }
interface Tile { x: number; z: number; mesh?: THREE.Mesh; small?: THREE.Group; props?: Bit[]; outer?: Bit[]; asked: boolean; roofs: number; all: number; spec: number[] }

/** Quiet by design: the trains and buses are the only strong color on the map. */
const DAY = { base: '#d5d2cb', road: '#8b8987', bed: '#6e6c6a', ballast: '#a39a8d', park: '#b4d09f', sand: '#e8dec6', water: '#94b4c9', block: '#dedcd7', tree: '#7fa56c', curb: '#efece6', walk: '#c5c2bc', paving: '#dfd5c6', site: '#d3c9b6', turf: '#9cc482', court: '#c4a08a', lot: '#9b9995' }
const NIGHT = { base: '#737a88', road: '#5b6070', bed: '#474b57', ballast: '#646a78', park: '#61726a', sand: '#868487', water: '#47617d', block: '#7d8493', tree: '#566a60', curb: '#969daf', walk: '#687082', paving: '#7f8390', site: '#757582', turf: '#4f6b58', court: '#746a70', lot: '#646978' }
export type Paint = keyof typeof DAY

/** How much of its height a building keeps: all of it, unless it is in the way of a ride. */
// Small things on a building fade in dot by dot as the camera comes near; nothing ever changes size.
const FADE = 'if (vSeen < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) >= vSeen) discard;'
const SEEN = 'uniform float grow, reach; uniform vec4 focus; varying float vSeen;'
/** They thin out towards the end of their reach too, so none pops up while the camera rides. */
const seen = 'vSeen = grow * (1.0 - smoothstep(reach * 0.72, reach, distance(spot.xy + modelMatrix[3].xz, focus.xz)));'

const NONE = new Uint8Array(0)
/** `spot`: where a tree stands, its crown's radius, and the number that makes it its own: how it is turned, how tall it grew and how green it is. */
const CROWN = 'attribute vec4 spot; vec3 crown(){ return vec3(spot.z, (1.1 + spot.z * 0.62) * (0.88 + spot.w * 0.24), spot.z); } vec3 turned(vec3 p){ float c = cos(spot.w * 6.28), s = sin(spot.w * 6.28); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }'
const PLANTED = 'vec3 transformed = turned(position * crown()) + vec3(spot.x, 0.0, spot.y);'
/** Middle of one of the sixteen squares of 250 m in a tile. */
const square = (c: number) => [(Math.floor(c / 4) - 1.5) * 250, (c % 4 - 1.5) * 250] as const

/** The still city: ground layers, sea, buildings by tile, and trees. */
export class City {
  readonly group = new THREE.Group()
  readonly night = { value: 0 }
  /** The vehicle being ridden, and where the camera is: nothing may stand between them. */
  readonly focus = { value: new THREE.Vector4() }
  private readonly time = { value: 0 }
  private readonly weather = {
    wet: { value: 0 }, solar: { value: new THREE.Vector3(0,1,0) },
    clearSky: { value: 1 }, awake: { value: 1 },
  }
  /** Roof objects and balconies fade in as the camera comes near. */
  private readonly grow = { value: 0 }
  private readonly reach = { roofs: { value: 1 }, balconies: { value: 1 } }
  private readonly mats = {} as Record<Paint, THREE.MeshLambertMaterial>
  private readonly tiles: Tile[] = []
  private readonly worker = new Worker(new URL('./city.worker.ts', import.meta.url), { type: 'module' })
  private buildings!: ArrayBuffer
  get exhibitionData() { return this.buildings && {ground:this.group,buffer:this.buildings,tiles:this.meta.buildings.tiles,modelled:this.meta.modelled} }
  private busy = 0
  private modelled: [tile: number, n: number][] = []
  private readonly flats: { x: number; z: number; road: THREE.Mesh; line?: THREE.LineSegments; walk?: THREE.Mesh }[] = []
  private readonly roofLine: THREE.LineBasicMaterial
  private readonly curbLine: THREE.LineBasicMaterial
  private readonly trees: Bit[] = []
  /** Straight up, for everything that lies flat. */
  private up?: THREE.InterleavedBufferAttribute
  private readonly c = new THREE.Color()
  works?: Works
  lines?: Lines

  private readonly haze: THREE.Color
  constructor(haze: THREE.Color) { this.haze = haze; for (const k of Object.keys(DAY) as Paint[]) this.mats[k] = this.material(k)
    this.curbLine = new THREE.LineBasicMaterial({ depthTest: false, depthWrite: false })
    this.roofLine = new THREE.LineBasicMaterial(); this.lower(this.roofLine)
  }
  /** Gives a material the city's changing height. */
  private lower(m: THREE.Material) {
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float top; ${HEIGHT}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed.y = position.y > 0.0 ? cityHeight(top * 0.1) * 10.0 + 0.3 : 0.0;`)
    }
  }

  setNight(n: number) {
    this.night.value = n
    for (const k of Object.keys(DAY) as Paint[]) this.mats[k].color.set(DAY[k]).lerp(this.c.set(NIGHT[k]), n)
    this.curbLine.color.copy(this.mats.curb.color); this.roofLine.color.copy(this.mats.block.color).multiplyScalar(0.62)
  }

  setWeather(rain: number, solar: THREE.Vector3, cloud: number, hour: number) {
    this.weather.wet.value = rain
    this.weather.solar.value.copy(solar)
    this.weather.clearSky.value = (1-cloud*cloud)*THREE.MathUtils.smoothstep(solar.y,-0.05,0.09)
    // Apartment lights gradually thin after midnight. Keep the interpolation continuous across 24:00.
    this.weather.awake.value = THREE.MathUtils.smoothstep(Math.abs((hour+9)%24-12),0.5,5)
  }

  /** What the first picture needs: the ground, and what is built above and below it. */
  async load() {
    const [g, w] = await Promise.all([load('ground'), load('works')])
    this.ground(g); this.works = new Works(w, this.night); this.group.add(this.works.group)
  }
  /** Set from outside: gets a shape ready to be drawn before it is added, so that its first showing does not hold up the picture. */
  prepare = async (_: THREE.Object3D) => {}
  /** One of each thing that comes later, and what casts its shadow. */
  samples() {
    const flat = (...own: string[]) => { const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', ...own]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(12), k === 'position' || k === 'normal' || k === 'color' ? 3 : 4)); return g }
    const looks = new THREE.Group(), shadows = new THREE.Group()
    for (const [m, ...own] of [[this.mats.base], [this.mats.water], [this.mats.block], [this.unitMat, 'color'], [this.ledgeMat], [this.mats.tree, 'color']] as [THREE.Material, ...string[]][]) { const o = new THREE.Mesh(flat(...own), m); o.receiveShadow = m !== this.mats.tree; o.castShadow = true; looks.add(o) }
    const road = new THREE.Mesh(flat(),this.mats.road); road.receiveShadow = true; looks.add(road)
    looks.add(new THREE.LineSegments(flat(), this.roofLine), new THREE.LineSegments(flat(), this.curbLine)); shadows.add(new THREE.Mesh(flat(), this.depth), new THREE.Mesh(flat('color'), this.treeDepth))
    return { looks, shadows }
  }
  /** The rest, most telling first. Each part appears when it is there. */
  async fill(next: () => void) {
    const b = await load('buildings'), meta = this.meta, trees = load('trees'), paint = load('paint'); paint.catch(() => {}); next()
    this.buildings = b; this.modelled = meta.modelled
    for (const spec of meta.buildings.tiles) this.tiles.push({ x: spec[0], z: spec[1], asked: false, roofs: 0, all: 0, spec })
    this.worker.onmessage = e => ('lines' in e.data ? this.outlined(e.data) : this.built(e.data))
    this.plant(await trees)
    const lines = new Lines(await paint, this.night); await this.prepare(lines.group); this.group.add(lines.group); this.lines = lines
    // Pavements and kerbs are drawn from the outline of the streets.
    for (const [key, c] of this.outlines.entries()) this.worker.postMessage({ key, ...c }, [c.pos.buffer, c.idx.buffer])
    this.outlines.length = 0
  }
  private meta!: Meta
  private readonly outlines: { pos: Int16Array<ArrayBuffer>; idx: Uint32Array<ArrayBuffer> }[] = []

  /** Streams tiles nearest first, and draws only roofs where walls are too small to see. */
  update(target: THREE.Vector3, dist: number, tier: Tier, seconds: number) {
    this.focus.value.set(target.x, target.y, target.z, this.focus.value.w); this.time.value = seconds; this.grow.value = 1 - THREE.MathUtils.smoothstep(dist, ...tier.grow)
    const roofs = this.reach.roofs.value = Math.min(tier.roofs, dist * 1.2 + 260), ledges = this.reach.balconies.value = Math.min(tier.balconies, dist * 1.1 + 260), grown = this.grow.value > 0
    const range = tier.range + dist * 1.6
    let best: Tile | undefined, bd = Infinity
    for (const t of this.tiles) {
      const d = Math.hypot(t.x - target.x, t.z - target.z)
      if (t.mesh) {
        t.mesh.visible = d < range + 700
        t.mesh.geometry.setDrawRange(0, d < tier.walls + dist * 0.9 && dist < 9000 ? t.all : t.roofs)
        t.mesh.children[0].visible = dist < 2600 && d < dist * 1.5 + 900
        t.small!.visible = grown && d < Math.max(roofs, ledges) + 900
        if (!t.small!.visible) continue
        for (const o of t.props ?? []) { const q = Math.hypot(o.x - target.x, o.z - target.z); o.mesh.visible = q < roofs + 190; if (o.near) o.mesh.geometry = dist < 260 && q < 420 ? o.near : o.far! }
        for (const o of t.outer ?? []) o.mesh.visible = Math.hypot(o.x - target.x, o.z - target.z) < ledges + 190
      } else if (!t.asked && d < range && d < bd) { best = t; bd = d }
    }
    while (best && this.busy < 3) { this.ask(best); best = this.tiles.filter(t => !t.asked).sort((a, b) => Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z)).find(t => Math.hypot(t.x - target.x, t.z - target.z) < range) }
    for (const f of this.flats) { const near = Math.hypot(f.x - target.x, f.z - target.z) < dist * 2 + 2600; if (f.line) f.line.visible = near && dist < 6500; if (f.walk) f.walk.visible = near && dist < 2400 }
    this.works?.update(target, dist); this.lines?.update(target, dist)
    for (const t of this.trees) {
      const d = Math.hypot(t.x - target.x, t.z - target.z)
      t.mesh.visible = dist < 4200 && d < tier.trees + dist * 0.7; t.mesh.geometry = dist < tier.leafy && d < tier.leafy + 160 ? t.near! : t.far!
    }
  }
  /** True when a tall building stands between the camera and a point on the ground. */
  hidden(cam: THREE.Vector3, x: number, z: number) {
    const dx = cam.x - x, dz = cam.z - z, l2 = dx * dx + dz * dz
    if (l2 < 1) return false
    // Past this share of the way to the camera, the line of sight is above every tower.
    const most = Math.min(1, 130 / cam.y)
    for (const [tx, tz, r, h] of this.towers) {
      const u = ((tx - x) * dx + (tz - z) * dz) / l2
      if (u > 0 && u < most && u * cam.y < h && Math.hypot(x + dx * u - tx, z + dz * u - tz) < r) return true
    }
    return false
  }
  private readonly towers: [x: number, z: number, r: number, h: number][] = []
  get pending() { return this.busy > 0 || !this.tiles.length }

  private ask(t: Tile) {
    const [, , count, points, at] = t.spec, buf = this.buildings.slice(at, at + count * 4 + points * 5)
    t.asked = true; this.busy++
    const key = this.tiles.indexOf(t); this.worker.postMessage({ key, buf, count, points, skip: this.modelled.filter(m => m[0] === key).map(m => m[1]) }, [buf])
  }
  private built(d: { key: number; pos: Int16Array; nor: Int8Array; index: Uint32Array; roofs: number; towers: number[]; edges: Uint32Array; props: Float32Array; tops: number[]; face: Int16Array; outer: Float32Array; cells: number[] }) {
    this.busy--
    const t = this.tiles[d.key], g = new THREE.BufferGeometry()
    const p = new THREE.InterleavedBuffer(d.pos, 4), n = new THREE.InterleavedBuffer(d.nor, 4)
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(p, 3, 0))
    g.setAttribute('top', new THREE.InterleavedBufferAttribute(p, 1, 3))
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(n, 3, 0, true))
    g.setAttribute('tint', new THREE.InterleavedBufferAttribute(n, 1, 3, true))
    g.setAttribute('face', new THREE.BufferAttribute(d.face, 4)); g.setIndex(new THREE.BufferAttribute(d.index, 1))
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 8200)
    const m = new THREE.Mesh(g, this.mats.block)
    m.scale.setScalar(0.1); m.position.set(t.x, 0, t.z); m.renderOrder = 10
    m.castShadow = m.receiveShadow = true; m.updateMatrixWorld(); m.matrixAutoUpdate = false
    m.customDepthMaterial = this.depth
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', g.attributes.position); eg.setAttribute('top', g.attributes.top); eg.setIndex(new THREE.BufferAttribute(d.edges, 1)); eg.boundingSphere = g.boundingSphere
    const el = new THREE.LineSegments(eg, this.roofLine); el.renderOrder = 10.2; m.add(el); el.updateMatrixWorld(); el.matrixAutoUpdate = false; release(eg); release(g)
    for (let i = 0; i < d.towers.length; i += 4) this.towers.push([d.towers[i] + t.x, d.towers[i + 1] + t.z, d.towers[i + 2], d.towers[i + 3]])
    t.small = new THREE.Group(); t.small.visible = false; this.group.add(t.small)
    t.props = this.rooftop(d.props, d.tops, t)
    t.outer = this.balconies(d.outer, d.cells, t)
    t.mesh = m; t.roofs = d.roofs; t.all = d.index.length
    this.group.add(m)
  }

  /** A solar water heater (glass panel tipped to the south, white tank along its top), the same with fewer sides for further off, and a stair head. */
  private readonly units = (() => {
    const part = (g: THREE.BufferGeometry, color: string) => {
      const n = g.attributes.position.count, c = new THREE.Color(color), col = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) c.toArray(col, i * 3)
      g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g
    }
    const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z), flat = (x: number, z: number) => new THREE.PlaneGeometry(x, z).rotateX(-Math.PI / 2), pad = () => part(flat(2.8, 2.4).translate(0.1, 0.09, 0.2), '#a5a199')
    return {
      near: mergeGeometries([
        part(box(2.1, 0.12, 1.5).rotateX(0.62).translate(0, 0.62, 0.35), '#33425c'), part(box(2.24, 0.08, 1.62).rotateX(0.62).translate(0, 0.56, 0.33), '#c9ccd0'),
        part(new THREE.CylinderGeometry(0.36, 0.36, 1.9, 10).rotateZ(Math.PI / 2).translate(0, 1.42, -0.5), '#f7f7f5'),
        part(box(0.1, 1.2, 0.1).translate(0.7, 0.6, -0.5), '#9da1a6'), part(box(0.1, 1.2, 0.1).translate(-0.7, 0.6, -0.5), '#9da1a6'), pad(),
      ]),
      far: mergeGeometries([
        part(flat(2.24, 1.62).rotateX(0.62).translate(0, 0.6, 0.34), '#c9ccd0'), part(flat(2.1, 1.5).rotateX(0.62).translate(0, 0.68, 0.35), '#33425c'),
        part(new THREE.CylinderGeometry(0.38, 0.38, 1.9, 5, 1, true).rotateZ(Math.PI / 2).translate(0, 1.42, -0.5), '#f7f7f5'), pad(),
      ]),
      stair: mergeGeometries([part(box(4.4, 2.1, 3).translate(0, 1.05, 0), '#dedcd7'), part(box(4.7, 0.2, 3.3).translate(0, 2.2, 0), '#efeeea'), part(box(1, 1.7, 0.08).translate(0.9, 0.86, 1.52), '#77808c')]),
    }
  })()
  private readonly unitMat = (() => {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true })
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { night: this.night, grow: this.grow, reach: this.reach.roofs, focus: this.focus })
      const turn = 'float ca = cos(spot.w), sa = sin(spot.w);'
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 spot; attribute float size; ${SEEN} ${HEIGHT}`)
        .replace('#include <beginnormal_vertex>', `${turn}\nvec3 objectNormal = vec3(ca * normal.x - sa * normal.z, normal.y, sa * normal.x + ca * normal.z);`)
        .replace('#include <begin_vertex>', `${seen}\nvec3 q = position * size * step(0.001, vSeen);\nvec3 transformed = vec3(ca * q.x - sa * q.z + spot.x, q.y + cityHeight(spot.z) - 0.75, sa * q.x + ca * q.z + spot.y);`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float night; varying float vSeen;').replace('#include <color_fragment>', `#include <color_fragment>\n${FADE}\ndiffuseColor.rgb *= mix(vec3(1.0), vec3(0.36, 0.40, 0.48), night);`)
    }
    return m
  })()
  private rooftop(props: Float32Array, cells: number[], t: Tile) {
    const all = new THREE.InstancedInterleavedBuffer(props, 6), out: Bit[] = []
    for (let c = 0; c < 32; c++) {
      const from = cells[c], n = cells[c + 1] - from
      if (!n) continue
      const [ox, oz] = square(c % 16), spot = new THREE.InterleavedBufferAttribute(all, 4, from * 6), size = new THREE.InterleavedBufferAttribute(all, 1, from * 6 + 5), ball = new THREE.Sphere(new THREE.Vector3(ox, 0, oz), 260)
      const shape = (u: THREE.BufferGeometry) => { const g = new THREE.InstancedBufferGeometry(); g.setIndex(u.index); for (const k of ['position', 'normal', 'color']) g.setAttribute(k, u.attributes[k]); g.setAttribute('spot', spot); g.setAttribute('size', size); g.instanceCount = n; g.boundingSphere = ball; return g }
      const near = c < 16 ? shape(this.units.near) : undefined, far = shape(c < 16 ? this.units.far : this.units.stair), m = new THREE.Mesh(far, this.unitMat)
      m.position.set(t.x, 0, t.z); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.renderOrder = 10.3; m.receiveShadow = true; m.visible = false; t.small!.add(m); out.push({ x: t.x + ox, z: t.z + oz, mesh: m, near, far })
    }
    all.onUpload(() => { all.array = NONE })
    return out
  }

  /** A balcony (floor, three sides of its parapet) or an awning (sloped cloth and its valance), a metre wide and deep, folding away the one not asked for. */
  private readonly ledge = (() => {
    const P: number[] = [], N: number[] = [], K: number[] = [], I: number[] = []
    const quad = (kind: number, part: number, n: number[], ...p: number[][]) => { const v = P.length / 3; for (const q of p) { P.push(...q); N.push(...n); K.push(kind, part) } I.push(v, v + 1, v + 2, v, v + 2, v + 3) }
    // x stands out from the wall, z runs along it.
    quad(0, 0, [0, 1, 0], [0, 0, -0.5], [0, 0, 0.5], [1, 0, 0.5], [1, 0, -0.5])
    quad(0, 1, [1, 0, 0], [1, -0.18, 0.5], [1, -0.18, -0.5], [1, 0.95, -0.5], [1, 0.95, 0.5])
    quad(0, 1, [0, 0, 1], [0, -0.18, 0.5], [1, -0.18, 0.5], [1, 0.95, 0.5], [0, 0.95, 0.5])
    quad(0, 1, [0, 0, -1], [1, -0.18, -0.5], [0, -0.18, -0.5], [0, 0.95, -0.5], [1, 0.95, -0.5])
    quad(1, 2, [0.35, 0.94, 0], [0, 0.55, -0.5], [0, 0.55, 0.5], [1, 0, 0.5], [1, 0, -0.5])
    quad(1, 2, [1, 0, 0], [1, 0, 0.5], [1, -0.28, 0.5], [1, -0.28, -0.5], [1, 0, -0.5])
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(K, 2)); g.setIndex(I); return g
  })()
  private readonly ledgeMat = (() => {
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, { night: this.night, grow: this.grow, reach: this.reach.balconies, focus: this.focus })
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SEEN} attribute vec4 spot, size; attribute vec2 part; varying vec4 vLook; ${HEIGHT}\n${COAT}\n${AWNING}`)
        .replace('#include <beginnormal_vertex>', 'float ca = cos(spot.w), sa = sin(spot.w);\nvec3 objectNormal = vec3(ca * normal.x - sa * normal.z, normal.y, sa * normal.x + ca * normal.z);')
        .replace('#include <begin_vertex>', `float code = floor(size.w), sort = step(0.25, size.w - code), kind = mod(code, 8.0), seed = floor(code / 32.0);
float k = cityHeight(size.z) / size.z; ${seen}
vec3 q = vec3(position.x * size.y, position.y * k, position.z * size.x) * step(abs(part.x - sort), 0.5) * step(0.001, vSeen);
vec3 transformed = vec3(ca * q.x - sa * q.z + spot.x, q.y + spot.z * k, sa * q.x + ca * q.z + spot.y);
vLook = vec4(sort > 0.5 ? cloth(h11(seed * 7.0 + floor(dot(spot.xy, vec2(0.21, 0.17))))) : coat(kind, seed) * (part.y < 0.5 ? 0.8 : 1.05), part.y > 1.5 ? position.z * size.x : 1e3);`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float night; varying float vSeen; varying vec4 vLook;')
        .replace('#include <color_fragment>', `#include <color_fragment>
${FADE}
if (vLook.w < 500.0) diffuseColor.rgb = mix(vLook.rgb, vec3(0.92), step(0.5, fract(vLook.w * 1.3)) * step(fract(vLook.r * 31.0), 0.5)) * mix(1.0, 0.5, night); else diffuseColor.rgb *= vLook.rgb;`)
    }
    return m
  })()
  private balconies(data: Float32Array, cells: number[], t: Tile) {
    const all = new THREE.InstancedInterleavedBuffer(data, 8), out: Bit[] = []
    for (let c = 0; c < 16; c++) {
      const from = cells[c], n = cells[c + 1] - from
      if (!n) continue
      const g = new THREE.InstancedBufferGeometry(); g.setIndex(this.ledge.index); for (const k of ['position', 'normal', 'part']) g.setAttribute(k, this.ledge.attributes[k])
      g.setAttribute('spot', new THREE.InterleavedBufferAttribute(all, 4, from * 8)); g.setAttribute('size', new THREE.InterleavedBufferAttribute(all, 4, from * 8 + 4)); g.instanceCount = n
      const [ox, oz] = square(c); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(ox, 0, oz), 260)
      const m = new THREE.Mesh(g, this.ledgeMat); m.position.set(t.x, 0, t.z); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.renderOrder = 10.05; m.receiveShadow = true; m.visible = false; t.small!.add(m); out.push({ x: t.x + ox, z: t.z + oz, mesh: m })
    }
    all.onUpload(() => { all.array = NONE })
    return out
  }

  /** Shadows fall from the building as it is drawn, sunken roof included. */
  private readonly depth = (() => {
    const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide })
    m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute float top; attribute vec4 face; ${HEIGHT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nif (position.y > 0.0) transformed.y = (cityHeight(top * 0.1) - step(0.2, normal.y) * (1.0 - mod(floor(face.z / 16.0), 2.0)) * 0.75) * 10.0;`) }
    return m
  })()
  private outlined(d: { key: number; lines: Uint32Array; walk: { p: Int16Array; idx: Uint32Array } }) {
    const f = this.flats[d.key], g = new THREE.BufferGeometry()
    g.setAttribute('position', f.road.geometry.attributes.position); g.setIndex(new THREE.BufferAttribute(d.lines, 1)); g.boundingSphere = f.road.geometry.boundingSphere
    f.line = new THREE.LineSegments(g, this.curbLine); f.line.scale.setScalar(0.1); f.line.position.set(f.x, 0, f.z); f.line.renderOrder = f.road.renderOrder + 0.5; f.line.visible = false; f.line.updateMatrixWorld(); f.line.matrixAutoUpdate = false; this.group.add(f.line)
    const w = new THREE.BufferGeometry()
    w.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(d.walk.p, 4), 3, 0)); w.setAttribute('normal', this.flat(d.walk.p.length / 4)); w.setIndex(new THREE.BufferAttribute(d.walk.idx, 1)); w.boundingSphere = g.boundingSphere
    f.walk = new THREE.Mesh(w, this.mats.walk); f.walk.scale.setScalar(0.1); f.walk.position.copy(f.line.position); f.walk.renderOrder = 5.75; f.walk.receiveShadow = true; f.walk.visible = false; f.walk.updateMatrixWorld(); f.walk.matrixAutoUpdate = false; this.group.add(f.walk); release(g); release(w)
  }

  private ground(d: Data['ground']) {
    const meta = this.meta = d.meta as unknown as Meta; this.flat(d.most)
    // Flat layers are painted in order with no depth, then one invisible plane writes the ground's depth.
    const plane = (mat: THREE.Material, order: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(160000, 160000).rotateX(-Math.PI / 2), mat)
      m.renderOrder = order; m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); return m
    }
    plane(this.mats.base, 0)
    const [x0, z0, x1, z1] = meta.frame, [north, south] = meta.coast, slope = (north - south) / (z0 - z1), far = 60000
    // The sea carries on past the mapped area, along the line of the coast.
    const sea = (pts: number[][]) => {
      const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2)
      const m = new THREE.Mesh(g, this.mats.water); m.renderOrder = 1; m.receiveShadow = true; m.frustumCulled = false; this.group.add(m)
    }
    sea([[x0 + 2, z0 - far], [x0 + 2, z1 + far], [-far, z1 + far], [-far, z0 - far]])
    sea([[x0, z0 + 2], [north, z0 + 2], [north - far * slope * 0.55, z0 - far], [x0, z0 - far]])
    sea([[x0, z1 - 2], [south, z1 - 2], [Math.max(x0, south + 9000 * slope), z1 + 9000], [x0, z1 + 9000]])
    // Land fades into the haze before the mapped area ends, so the city never looks cut out.
    const ring = (a: number[][], b: number[][]) => {
      const g = new THREE.BufferGeometry(), p: number[] = [], s: number[] = [], idx: number[] = []
      a.forEach(([x, z], i) => { p.push(x, 0, z, b[i][0], 0, b[i][1]); s.push(0, 1); if (i) { const v = i * 2; idx.push(v - 2, v - 1, v, v - 1, v + 1, v) } })
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('s', new THREE.Float32BufferAttribute(s, 1)); g.setIndex(idx)
      return g
    }
    const inner = (d: number) => [[-far, z0 + d], [x1 - d, z0 + d], [x1 - d, z1 - d], [-far, z1 - d]]
    const fade = new THREE.ShaderMaterial({
      uniforms: { haze: { value: this.haze }, solid: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute float s; varying float v; void main(){ v = s; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: finish('uniform vec3 haze; varying float v; void main(){ gl_FragColor = vec4(haze, smoothstep(0.0, 1.0, v)); }'), toneMapped: false,
    })
    for (const g of [ring(inner(1500), inner(60)), (() => { const h = ring(inner(60), inner(-90000)); (h.attributes.s.array as Float32Array).fill(1); return h })()]) {
      const m = new THREE.Mesh(g, fade); m.frustumCulled = false; m.renderOrder = 15; this.group.add(m)
    }
    const order = ['water', 'sand', 'paving', 'site', 'park', 'turf', 'court', 'lot', 'ballast', 'road', 'bed']
    for (const { layer, x, z, pos, idx } of d.parts) {
      const g = new THREE.BufferGeometry(), road = layer === 'road'
      g.setAttribute('position', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(pos as Int16Array<ArrayBuffer>, 4), 3, 0)); g.setAttribute('normal', this.flat(0)); g.setIndex(new THREE.BufferAttribute(idx, 1))
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), meta.groundSize * 7.2)
      const m = new THREE.Mesh(g, this.mats[layer as Paint]); m.userData.exhibitLayer = layer
      m.scale.setScalar(0.1); m.position.set(x, 0, z); m.renderOrder = 2 + order.indexOf(layer) / 2; m.receiveShadow = true
      if (road) { const p = pos as Int16Array, flat = new Int16Array(p.length / 2); for (let i = 0; i < flat.length / 2; i++) { flat[2 * i] = p[4 * i]; flat[2 * i + 1] = p[4 * i + 2] } this.flats.push({ x, z, road: m }); this.outlines.push({ pos: flat, idx: idx.slice() }) }
      m.updateMatrixWorld(); m.matrixAutoUpdate = false; release(g); this.group.add(m)
    }
    // Sea, haze and the base plane never move either.
    for (const o of this.group.children) { o.updateMatrixWorld(); o.matrixAutoUpdate = false }
  }
  /** One list of upward normals serves every flat shape that is no longer than it. */
  private flat(n: number) {
    if (this.up && this.up.data.count >= n) return this.up
    const a = new Int8Array(n * 4); for (let i = 1; i < a.length; i += 4) a[i] = 127
    return this.up = new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(a, 4), 3, 0, true)
  }

  /** Tree crowns at their surveyed places and sizes: a trunk and rounded foliage near the camera, one plain shape further off. */
  private plant(cells: Data['trees']) {
    const shade = (g: THREE.BufferGeometry, low: number, high: number) => {
      const p = g.attributes.position, c = new Float32Array(p.count * 3); g.deleteAttribute('uv')
      for (let i = 0; i < p.count; i++) { const v = low + (high - low) * Math.min(1, Math.max(0, (p.getY(i) - 0.7) / 1.8)); c.set([v, v, v], i * 3) }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g
    }
    const trunk = new THREE.CylinderGeometry(0.07, 0.1, 1.1, 5, 1, true).translate(0, 0.5, 0).toNonIndexed(); trunk.deleteAttribute('uv')
    trunk.setAttribute('color', new THREE.BufferAttribute(new Float32Array(trunk.attributes.position.count * 3).map((_, i) => [1.05, 0.66, 0.62][i % 3]), 3))
    // Unit crown radius; foliage from half a radius up.
    const fine = this.plainTrees ? 0 : 1, round = (g: THREE.BufferGeometry) => { if (!fine) { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const l = Math.hypot(p.getX(i), p.getY(i), p.getZ(i)); n.setXYZ(i, p.getX(i) / l, p.getY(i) / l, p.getZ(i) / l) } } return g }
    const leafy = mergeGeometries([shade(new THREE.IcosahedronGeometry(0.82, 1).scale(1, 0.86, 1).translate(0.1, 1.45, 0.06), 0.72, 1.12), shade(round(new THREE.IcosahedronGeometry(0.6, fine)).scale(1, 0.85, 1).translate(-0.42, 1.22, -0.22), 0.7, 1.05), shade(round(new THREE.IcosahedronGeometry(0.52, fine)).scale(1, 0.85, 1).translate(0.3, 1.1, 0.45), 0.68, 1.0), trunk])
    const ball = new THREE.IcosahedronGeometry(0.98, 0), bp = ball.attributes.position, bn = ball.attributes.normal
    for (let i = 0; i < bp.count; i++) { const l = Math.hypot(bp.getX(i), bp.getY(i), bp.getZ(i)); bn.setXYZ(i, bp.getX(i) / l, bp.getY(i) / l, bp.getZ(i) / l) }
    const simple = shade(ball.scale(1, 0.95, 1).translate(0, 1.2, 0), 0.72, 1.08)
    for (const { x, z, spot } of cells) {
      const at = new THREE.InstancedBufferAttribute(spot, 4), ball = new THREE.Sphere(new THREE.Vector3(0, 4, 0), 300)
      const shape = (u: THREE.BufferGeometry) => { const g = new THREE.InstancedBufferGeometry(); for (const n of ['position', 'normal', 'color']) g.setAttribute(n, u.attributes[n]); g.setAttribute('spot', at); g.instanceCount = spot.length / 4; g.boundingSphere = ball; return g }
      const near = shape(leafy), far = shape(simple), m = new THREE.Mesh(far, this.mats.tree)
      m.position.set(x, 0, z); m.updateMatrixWorld(); m.matrixAutoUpdate = false; m.castShadow = true; m.renderOrder = 11; m.visible = false; m.customDepthMaterial = this.treeDepth
      at.onUpload(() => { at.array = NONE }); this.trees.push({ x, z, mesh: m, near, far }); this.group.add(m)
    }
  }
  /** Fewer sides on every tree, for phones. Set before loading. */
  plainTrees = false
  private readonly treeDepth = (() => { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.BackSide }); m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${CROWN}`).replace('#include <begin_vertex>', PLANTED) }; return m })()

  private material(k: Paint) {
    const m = new THREE.MeshLambertMaterial({ color: DAY[k] })
    if (k !== 'block' && k !== 'tree') { m.depthTest = false; m.depthWrite = false }
    if (k === 'tree') {
      m.vertexColors = true
      m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${CROWN}`).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = turned(normal / crown());').replace('#include <begin_vertex>', PLANTED).replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb *= vec3(0.80 + spot.w * 0.42, 0.84 + spot.w * 0.32, 0.74 + fract(spot.w * 7.0) * 0.36);') }
    }
    if (k === 'block') m.side = THREE.DoubleSide
    if (k === 'block') m.onBeforeCompile = s => {
      Object.assign(s.uniforms,this.weather,{ night: this.night, cityTime:this.time })
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
${HEIGHT}
attribute float top; attribute vec4 face; varying vec3 vP; varying float vBay; flat varying float vUp, vReal, vTop; flat varying vec2 vGrid; flat varying vec3 vBalc; flat varying vec4 vDress;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vReal = top * 0.1; vTop = cityHeight(vReal); vUp = step(0.2, normal.y); vDress = vec4(mod(face.z, 8.0), mod(floor(face.z / 8.0), 2.0), mod(floor(face.z / 16.0), 2.0), floor(face.z / 32.0));
// A flat roof lies a little below the top of its walls, which stand round it as a parapet.
if (position.y > 0.0) transformed.y = (vTop - vUp * (1.0 - vDress.z) * 0.75) * 10.0;
vBay = face.x / 64.0; vGrid = vec2(mod(face.y, 64.0), floor(face.y / 64.0)); vBalc = vec3(mod(face.w, 64.0), mod(floor(face.w / 64.0), 64.0), floor(face.w / 4096.0)); vP = (modelMatrix * vec4(transformed, 1.0)).xyz;`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform float night, awake, clearSky, wet, cityTime; uniform vec3 solar;
varying vec3 vP; varying float vBay; flat varying float vUp, vReal, vTop; flat varying vec2 vGrid; flat varying vec3 vBalc; flat varying vec4 vDress;
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float inside(vec2 f, vec2 lo, vec2 hi, vec2 e){ vec2 a = smoothstep(lo - e, lo + e, f) * (1.0 - smoothstep(hi - e, hi + e, f)); return a.x * a.y; }
${COAT}
${AWNING}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float kind = vDress.x, seed = vDress.w; vec3 paint = coat(kind, seed), white = diffuseColor.rgb;
vec3 lightIn = vec3(0.); float glazing = 0.;
if (vUp > 0.5) {
  float r = h11(seed + 29.0);
  if (vDress.z > 0.5) { float s = vP.y * 4.2, w = fwidth(s); diffuseColor.rgb = white * mix(vec3(0.98, 0.36, 0.19), vec3(0.80, 0.28, 0.16), r) * mix(1.0, 0.78 + 0.3 * fract(s), 1.0 - smoothstep(0.3, 0.8, w)); }
  else diffuseColor.rgb *= mix(paint, vec3(1.0), 0.55) * (r < 0.55 ? 0.94 : r < 0.8 ? 0.80 : 0.68);
} else {
  diffuseColor.rgb *= paint; vec3 body = diffuseColor.rgb;
  float up = clamp(vP.y / vTop, 0.0, 1.0), fy = up * vGrid.y; vec2 cell = vec2(floor(vBay), min(floor(fy), vGrid.y - 1.0)), f = vec2(fract(vBay), fy - cell.y), wd = vec2(fwidth(vBay), fwidth(fy)), e = 0.5 * min(wd, vec2(0.3)) + 0.004;
  float far = smoothstep(0.25, 0.8, max(wd.x, wd.y)), dice = h21(cell + seed), wide = step(0.5, vGrid.x);
  bool ground = cell.y < 0.5, tall = vGrid.y > 1.5; float at = cell.x - vBalc.x, balc = ground ? 0.0 : step(-0.5, at) * step(cell.x + 0.5, vBalc.y) * (vBalc.z > 0.5 ? step(mod(at, 3.0), 1.5) : 1.0);
  vec2 lo = vec2(0.24, 0.32), hi = vec2(0.76, 0.80); vec3 glass = vec3(0.13, 0.17, 0.22);
  if (kind < 0.5) { lo = vec2(0.10, 0.36); hi = vec2(0.90, 0.80); }
  else if (kind > 1.5 && kind < 2.5) { lo = vec2(0.33, 0.26); hi = vec2(0.67, 0.80); }
  else if (kind > 2.5 && kind < 3.5) { lo = vec2(0.03, 0.10); hi = vec2(0.97, 0.94); glass = vec3(0.15, 0.27, 0.36); }
  else if (kind > 3.5 && kind < 4.5) { lo = vec2(0.10, 0.16); hi = vec2(0.90, 0.88); glass = vec3(0.15, 0.22, 0.29); }
  else if (kind > 4.5 && kind < 5.5) { lo = vec2(0.08, 0.60); hi = vec2(0.92, 0.82); }
  else if (kind > 5.5) { lo = vec2(0.22, 0.24); hi = vec2(0.78, 0.82); }
  float shop = ground ? vDress.y : 0.0, stilts = ground && tall && shop < 0.5 && kind < 1.5 ? step(h11(seed + 51.0), kind < 0.5 ? 0.3 : 0.55) : 0.0;
  if (balc > 0.5) { lo = vec2(0.06, 0.02); hi = vec2(0.94, 0.90); }
  if (shop > 0.5) { lo = vec2(0.06, 0.08); hi = vec2(0.94, 0.68); }
  if (stilts > 0.5) { lo = vec2(0.07, 0.0); hi = vec2(0.93, 0.90); }
  float pane = wide * inside(f, lo, hi, e), full = (hi.x - lo.x) * (hi.y - lo.y);
  // Louvred shutters are down on some windows; old houses have wooden ones beside theirs.
  float shut = (kind < 2.5 || kind > 5.5) && balc + shop + stilts < 0.5 ? step(0.74, dice) : 0.0;
  vec3 in_ = glass * mix(0.75, 1.35, h21(cell.yx + seed * 1.7)); in_ = mix(in_, vec3(0.30, 0.40, 0.48), 0.35 * smoothstep(lo.y, hi.y, f.y) * step(kind, 4.6));
  in_ = mix(in_, white * vec3(0.72, 0.71, 0.68) * mix(1.0, 0.82, step(0.5, fract(f.y * 14.0)) * (1.0 - smoothstep(0.02, 0.05, wd.y))), shut);
  if (balc > 0.5) in_ = mix(body * 0.42, glass, inside(f, vec2(0.22, 0.02), vec2(0.78, 0.76), e)) * mix(1.0, 0.7, smoothstep(0.55, 0.9, f.y));
  if (shop > 0.5) in_ = mix(vec3(0.16, 0.17, 0.18), vec3(0.62, 0.50, 0.36), 0.35 + 0.4 * h21(cell + seed * 3.1)) * mix(1.0, 0.72, smoothstep(0.3, 0.7, f.y));
  if (stilts > 0.5) in_ = body * 0.22;
  if (kind > 1.5 && kind < 2.5 && !(balc > 0.5) && shop < 0.5) { float s = wide * inside(f, vec2(0.17, 0.26), vec2(0.83, 0.80), e) * (1.0 - pane) * (1.0 - far); vec3 wood = h11(seed + 7.0) < 0.5 ? vec3(0.16, 0.32, 0.24) : h11(seed + 7.0) < 0.75 ? vec3(0.16, 0.30, 0.42) : vec3(0.36, 0.22, 0.14); diffuseColor.rgb = mix(diffuseColor.rgb, wood * mix(1.0, 0.5, night), s * 0.9); }
  // The parapet of a balcony, and a line of shade under each floor slab.
  if (balc > 0.5) { float rail = inside(f, vec2(0.03, -0.1), vec2(0.97, 0.33), e); pane *= 1.0 - rail; }
  if (kind > 3.5 && kind < 4.5) diffuseColor.rgb = mix(diffuseColor.rgb, white * 1.08, (1.0 - smoothstep(0.09, 0.09 + e.y * 2.0, f.y)) * (1.0 - far));
  if (shop > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, cloth(h11(seed * 3.0 + floor(vBay * 0.5))) * mix(1.0, 0.6, night), wide * inside(f, vec2(0.0, 0.72), vec2(1.0, 0.92), e));
  pane = mix(pane, full * wide * 0.85, far);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(in_, glass * 1.1, far) * mix(1.0, 0.45, night), pane);
  // Sills catch light, the wall below the eaves and at the foot is darker.
  float real = up * vReal; diffuseColor.rgb *= mix(0.80, 1.0, smoothstep(0.0, 1.6, real)); diffuseColor.rgb = mix(diffuseColor.rgb, body * 1.10, smoothstep(vReal - 0.62, vReal - 0.5, real) * (1.0 - far * 0.5));
  if (!gl_FrontFacing) diffuseColor.rgb = body * 0.9;
  if (gl_FrontFacing) {
    float office = step(2.5,kind)*step(kind,3.5);
    float r = h21(cell + vec2(seed*0.53,seed+7.));
    float floorLight = h21(vec2(seed,cell.y));
    float occupied = mix(0.12,0.5,awake) + office*(floorLight-0.64)*0.65;
    float lit = smoothstep(r-0.045,r+0.045,occupied+.042*sin(cityTime*.11+seed+cell.x*6.));
    vec3 bulb = mix(vec3(1.18,0.55,0.20),vec3(1.1,0.89,0.59),dice);
    bulb = mix(bulb,vec3(0.71,0.9,1.11),office*(0.2+floorLight*0.67));
    // Vertical mullions, shade from the lintel, and brighter shop windows at street level.
    float frame = 1.-(1.-smoothstep(0.009,0.02+e.x,abs(f.x-0.5)))*(1.-smoothstep(0.015,0.12,wd.x));
    float interior = mix(1.,0.44,smoothstep(hi.y-0.22,hi.y,f.y))*(0.65+0.55*dice);
    if(night>.05 && far<.5 && r<.24 && office<.5) {
      float x=f.x-.5-.21*sin(cityTime*.58+seed+cell.y);
      float head=1.-smoothstep(.046,.07+e.x,length(vec2(x,f.y-.58)));
      float shoulders=(1.-smoothstep(.074,.125+e.x,abs(x)))*(1.-smoothstep(.43,.55,f.y));
      interior*=1.-.76*max(head,shoulders);
      if(r<.065)bulb=mix(bulb,vec3(.44,.72,1.23),.68+.16*sin(cityTime*5.+seed)*sin(cityTime*2.));
    }
    glazing = pane*(1.-stilts)*mix(1.-shut,0.88,far);
    diffuseColor.rgb *= 1.-pane*(1.-frame)*0.48;
    lightIn = glazing*mix(bulb*mix(lit*interior,0.86+0.28*r,shop)*frame,
      vec3(0.95,0.68,0.42)*mix(0.29*max(0.,occupied),0.56,shop),far);
  }
}
`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += night*lightIn;
if (glazing > 0. || (vUp>0.5 && wet>0.)) {
  vec3 look = normalize(vP-cameraPosition);
  vec3 reflected = reflect(look,transformDirectionByInverseViewMatrix(normal,viewMatrix));
  float gold = 1.-smoothstep(0.,0.4,solar.y);
  float glint = pow(max(0.,dot(reflected,solar)),36.)*clearSky;
  vec3 tint = mix(vec3(1.,0.92,0.75),vec3(1.,0.42,0.12),gold);
  totalEmissiveRadiance += (glazing + 0.14*wet*vUp)*(glint*tint*0.73 +
      vec3(0.041,0.089,0.15)*(1.-night)*(0.3+0.7*smoothstep(0.,65.,vP.y)));
}`)
    }
    if (k === 'road' || k === 'walk') m.onBeforeCompile = s => {
      Object.assign(s.uniforms,this.weather,{ night: this.night })
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 street;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nstreet = (modelMatrix*vec4(position,1.)).xyz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 street;
uniform vec3 solar;
uniform float night, wet, clearSky;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (night > 0. || wet > 0.) {
  vec2 p = street.xz;
  vec3 eye = normalize(cameraPosition-street);
  float detail = 1.-smoothstep(550.,3000.,distance(cameraPosition,street));
  // Two staggered runs of light. Only the existing asphalt and sidewalk polygons receive it.
  vec2 q = vec2(dot(p,vec2(0.91,0.41)),dot(p,vec2(-0.41,0.91)));
  vec2 pool = 0.5+0.5*cos(q*vec2(0.183,0.225)+sin(q.yx*0.062)*1.8);
  float lamps = mix(0.24,pool.x*pool.y,detail);
  vec3 amber = mix(vec3(0.96,0.54,0.22),vec3(1.,0.84,0.61),0.45+0.4*sin(q.x*0.044));
  totalEmissiveRadiance += night*amber*(0.028+0.19*lamps);
  if (wet > 0.) {
    float textureM = 0.5+0.25*sin(q.x*1.41+sin(q.y*0.7))+0.25*sin(q.y*2.4+q.x*0.3);
    float water = wet*mix(0.73,0.44+0.56*textureM,detail);
    float fresnel = pow(1.-max(0.,eye.y),3.);
    diffuseColor.rgb *= 1.-0.53*water;
    float shine = max(0.,dot(reflect(-eye,vec3(0.,1.,0.)),solar));
    vec3 reflection = mix(vec3(0.37,0.52,0.68),vec3(0.06,0.10,0.19),night);
    totalEmissiveRadiance += water*(reflection*(0.09+0.63*fresnel)
      + vec3(1.,0.72,0.43)*clearSky*pow(shine,80.)
      + night*amber*lamps*(0.12+0.47*fresnel));
  }
}`)
    }
    if (k === 'water') m.onBeforeCompile = s => {
      s.uniforms.time = this.time; s.uniforms.night = this.night
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = (modelMatrix * vec4(position, 1.0)).xyz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
uniform float time; uniform float night; varying vec3 vP;
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); vec4 h = fract(sin(vec4(dot(i,vec2(127.1,311.7)),dot(i+vec2(1,0),vec2(127.1,311.7)),dot(i+vec2(0,1),vec2(127.1,311.7)),dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float d = distance(vP, cameraPosition), near = 1.0 - smoothstep(400.0, 3500.0, d);
  float swell = n2(vP.xz * vec2(0.012, 0.004) + time * 0.03), rip = n2(vP.xz * vec2(0.11, 0.045) + vec2(time * 0.35, 0.0)) * n2(vP.xz * vec2(0.09, 0.05) - vec2(time * 0.2, 3.0));
  // Pale shallows along the shore, deeper further out. The coast runs almost straight across the map.
  float shore = -2760.0 - 0.35 * vP.z, deep = smoothstep(150.0, 3400.0, shore - vP.x);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.72, 0.82), deep * 0.8);
  diffuseColor.rgb *= 1.0 + 0.16 * (swell - 0.5) * (1.0 - smoothstep(1500.0, 6000.0, d));
  diffuseColor.rgb += near * smoothstep(0.42, 0.7, rip) * mix(vec3(0.10), vec3(0.05, 0.06, 0.08), night); }`)
    }
    return m
  }
}
