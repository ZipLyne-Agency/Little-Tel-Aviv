import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { isHeavyRail } from './shared/routes.ts'
import type { Vehicle } from './live.ts'
import { CLOSED, LIFT, lifted } from './track.ts'
import { finish, OVER } from './works.ts'

export const RED = '#d3122f', BUS = '#1f5fd0', RAIL = '#087f86'
const MAX = 4200, NEAR = 260, TRAMS = 120
/** Metres per pixel beyond which a train is a marker with a direction instead of a model. */
export const MARK = 6
/** One tram from its nose back: which model, whether it faces backwards, where its middle is, and its length. Two run coupled. */
const TRAM: [model: 'cab' | 'mid' | 'panto', turned: boolean, middle: number, length: number][] = [['cab', false, 3.55, 7.1], ['mid', false, 10.825, 7.45], ['panto', false, 17.39, 5.68], ['mid', false, 23.955, 7.45], ['cab', true, 31.23, 7.1]]
const TRAIN = 35.4

const FILES = { bus: 'bus', cab: 'tram-cab', mid: 'tram-mid', panto: 'tram-mid-panto' }
type Model = keyof typeof FILES | 'engine' | 'coach'

/** Double-deck commuter stock. One mesh per car, shared by every train.
 * The same part codes as the GLBs light the saloons and the leading cab. */
export function railwayCar(cab: boolean, detail: boolean) {
  const parts: THREE.BufferGeometry[] = []
  function box(x: number, y: number, z: number, length: number, height: number, width: number, paint: string, part = 0, rake = 0) {
    const g = new THREE.BoxGeometry(length, height, width)
    if (rake) g.rotateZ(rake)
    g.translate(x, y, z)
    const n = g.attributes.position.count, c = new THREE.Color(paint)
    const colors = new THREE.BufferAttribute(new Float32Array(n * 4), 4)
    for (let i = 0; i < n; i++) colors.setXYZW(i, c.r, c.g, c.b, 1)
    g.setAttribute('color', colors)
    g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1))
    parts.push(g)
  }
  const glass = '#1c344a', navy = '#163d69', shell = '#e5ebef', red = '#cd343c'
  const x = cab ? -0.65 : 0, length = cab ? 18.7 : 20
  box(x, 2.38, 0, length, 3.54, 2.96, shell)
  box(x, 4.24, 0, length - 0.3, 0.23, 2.58, '#b6c6d0')
  box(x, 2.27, 0, length, 0.25, 3, navy)
  box(x, 0.78, 0, length, 0.32, 3, red)
  box(-10.15, 2.15, 0, 0.34, 3.15, 2.36, '#394551')
  for (const end of [-1, 1]) {
    box(7.1 * end, 0.4, 0, 3.1, 0.77, 2.54, '#2c3540')
    box(6.8 * end, 1.99, 0, 1.55, 2.69, 3.03, red)
    box(6.8 * end, 2.45, 0, 1.22, 1.04, 3.05, glass, 2)
  }
  for (const y of [1.59, 3.33]) {
    box(0, y, 0, 11.95, 1.03, 2.99, glass)
    if (detail) for (let j = -3; j <= 3; j++) box(j * 1.67, y, 0, 1.42, 0.85, 3.01, '#33546b', 2)
  }
  if (cab) {
    box(9.22, 1.42, 0, 1.51, 1.54, 2.86, navy, 1)
    box(9.05, 2.94, 0, 1.17, 1.97, 2.77, glass, 0, 0.28)
    box(9.98, 1.03, 0, 0.06, 0.27, 2.75, red)
    for (const side of [-1, 1]) {
      box(9.99, 1.78, side * 1.01, 0.06, 0.21, 0.41, shell, 3)
      box(9.99, 1.46, side * 1.01, 0.06, 0.13, 0.25, red, 4)
    }
  }
  return mergeGeometries(parts)
}

/** One model drawn many times. `info` holds its lights (1 leading, -1 trailing, 2 both), fading, whether it is in a tunnel (1) or part of the diagram (-1), and how far it is from being a plain colored shape. */
class Batch {
  readonly mesh: THREE.InstancedMesh
  n = 0
  private readonly tint: THREE.InstancedBufferAttribute
  private readonly info: THREE.InstancedBufferAttribute
  private readonly max: number
  constructor(g: THREE.BufferGeometry, m: THREE.Material, max: number, order: number) {
    this.max = max
    const own = new THREE.BufferGeometry(); own.index = g.index; for (const k of Object.keys(g.attributes)) own.setAttribute(k, g.attributes[k])
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage); this.info = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage)
    own.setAttribute('tint', this.tint); own.setAttribute('info', this.info)
    this.mesh = new THREE.InstancedMesh(own, m, max); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }
  add(o: THREE.Object3D, c: THREE.Color, lights: number, fade: number, under: number) {
    if (this.n >= this.max) return
    this.mesh.setMatrixAt(this.n, o.matrix); this.tint.setXYZ(this.n, c.r, c.g, c.b); this.info.setXYZ(this.n++, lights, fade, under)
  }
  done() { this.mesh.count = this.n; for (const a of [this.mesh.instanceMatrix, this.tint, this.info]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true } this.mesh.visible = this.n > 0; this.n = 0 }
}

/** Draws every vehicle as instances, at true size up close and never smaller than a few pixels from afar. */
export class Fleet {
  readonly group = new THREE.Group()
  private readonly near = {} as Record<Model, Batch>
  private readonly far = {} as Record<Model, Batch>
  private readonly ghost = {} as Record<Model, Batch>
  private readonly blob: THREE.InstancedMesh
  private readonly streak: Streaks
  private readonly plain = { value: 0 }
  private readonly o = new THREE.Object3D()
  private readonly rail = new THREE.Color(RAIL)
  private readonly red = new THREE.Color(RED)
  private readonly blue = new THREE.Color(BUS)
  private readonly soft = new THREE.Color('#8f97a8')
  private readonly dim = new THREE.Color()
  private ready = false

  constructor(night: { value: number }) {
    const shade = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...OVER,
      vertexShader: 'varying vec2 q; void main(){ q = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: finish('varying vec2 q; void main(){ vec2 e = smoothstep(vec2(1.0), vec2(0.55), abs(q)); gl_FragColor = vec4(0.05, 0.05, 0.09, 0.5 * e.x * e.y); }'),
    })
    shade.transparent = false
    this.blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shade, MAX)
    this.blob.frustumCulled = false; this.blob.renderOrder = 11; this.blob.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.blob.count = 0
    this.streak = new Streaks(night); this.group.add(this.blob, this.streak.mesh)
    this.o.rotation.order = 'YZX'
    this.paint = this.livery(night); this.faint = new THREE.ShaderMaterial({
      depthFunc: THREE.GreaterDepth, depthWrite: false, ...OVER, vertexShader: 'attribute vec3 tint; attribute vec3 info; varying vec4 c; void main(){ c = vec4(tint, info.y * 0.6); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }', fragmentShader: finish('varying vec4 c; void main(){ gl_FragColor = c; }'),
    })
  }
  private readonly paint: THREE.Material
  private readonly faint: THREE.Material

  async load() {
    const loader = new GLTFLoader(), get = async (f: string) => { let g: THREE.BufferGeometry | undefined; (await loader.loadAsync(`/models/${f}.glb?v=${__DATA__}`)).scene.traverse(o => { if (o instanceof THREE.Mesh) g = o.geometry }); return g! }
    await Promise.all(([...Object.keys(FILES), 'engine', 'coach'] as Model[]).map(async k => {
      const [a, b] = k === 'engine' || k === 'coach'
        ? [railwayCar(k === 'engine', true), railwayCar(k === 'engine', false)]
        : await Promise.all([get(FILES[k]), get(`${FILES[k]}-far`)])
      const many = k === 'bus' ? MAX : TRAMS * 4
      this.near[k] = new Batch(a, this.paint, k === 'bus' ? NEAR : 80, 12); this.far[k] = new Batch(b, this.paint, many, 12)
      // A faint copy of the vehicle being ridden, where a building hides it. Drawn before the bridges, so nothing ever shows through a road.
      this.ghost[k] = new Batch(b, this.faint, many, 10.35)
      this.group.add(this.near[k].mesh, this.far[k].mesh, this.ghost[k].mesh)
    }))
    this.ready = true
  }

  private livery(night: { value: number }) {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...OVER })
    m.onBeforeCompile = s => {
      s.uniforms.night = night; s.uniforms.plain = this.plain; s.uniforms.lift = LIFT
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float lift; attribute float _part; attribute vec3 tint; attribute vec3 info; varying float vPart; varying vec3 vTint, vInfo, vL, vM;')
        // Under the glass street the pantograph folds down to the wire.
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = _part; vTint = tint; vInfo = info; vL = position; vM = normal; if (info.z > 0.5) transformed.y = min(transformed.y, 4.2);')
        .replace('#include <project_vertex>', `#include <project_vertex>\nif (info.z < -0.5) ${lifted('(modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz')}`)
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float night, plain; varying float vPart; varying vec3 vTint, vInfo, vL, vM;')
        .replace('#include <color_fragment>', `#include <color_fragment>
int P = int(vPart + 0.5); vec3 glow = vec3(0.0), warm = vec3(1.0, 0.90, 0.72); bool pane = P == 2, wind = pane && diffuseColor.a > 0.78 && diffuseColor.a < 0.95;
float keep = 0.0;
if (P == 1) { diffuseColor.rgb = vTint * mix(0.9, 1.1, step(0.5, vM.y)); keep = 0.35; }
if (pane) glow = warm * night * (wind ? 0.10 : 0.62);
if (P == 6) glow = diffuseColor.rgb * warm * mix(0.22, 0.95, night);
if (P == 5) glow = vec3(1.0, 0.58, 0.12) * mix(0.9, 1.5, night);
if (P == 3) { float on_ = step(0.5, vInfo.x); diffuseColor.rgb = vec3(0.85); glow = vec3(1.0, 0.95, 0.86) * on_ * mix(1.0, 3.2, night); }
if (P == 4) { float on_ = step(vInfo.x, -0.5) + step(1.5, vInfo.x); diffuseColor.rgb = vec3(0.35, 0.02, 0.02); glow = vec3(1.0, 0.05, 0.03) * on_ * mix(0.7, 1.9, night); }
if (vInfo.z > 0.5) glow += diffuseColor.rgb * 0.45;
// From further away the line's own color takes over, edged in white so it stands off the street.
{ vec3 n0 = normalize(vM); float w = max(fwidth(vL.z), 1e-4), e = (1.32 - abs(vL.z)) / w, key = step(0.55, n0.y) * (1.0 - smoothstep(0.7, 1.5, e)) * smoothstep(3.0, 6.0, 1.32 / w);
  vec3 flat_ = mix(vTint * mix(0.72, 1.0, step(0.4, n0.y)), vec3(1.0), key);
  diffuseColor.rgb = mix(diffuseColor.rgb, flat_, plain); keep = mix(keep, 0.85, plain); glow *= 1.0 - plain; diffuseColor.a = mix(diffuseColor.a, 1.0, plain); }
diffuseColor.a *= vInfo.y;`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glow;')
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb * mix(1.0, 0.86, night) + glow, keep);\n#include <opaque_fragment>')
    }
    return m
  }

  /** `mpp` is metres per CSS pixel at the point the camera looks at, `held` the vehicle being ridden: only that one shows through buildings. */
  update(list: Iterable<Vehicle>, mpp: number, buses: boolean, focus: ((v: Vehicle) => boolean) | undefined, stale: (v: Vehicle) => boolean, eye: { x: number; z: number }, inView: (x: number, z: number, r: number) => boolean, held?: string, inside?: string) {
    if (!this.ready) return
    const S = THREE.MathUtils.smoothstep, o = this.o, far = S(mpp, 0.8, 7), up = CLOSED(mpp), sunk = 1 - up
    // True size until a bus would be only a few pixels wide; then both grow, trains more than buses.
    const kb = Math.max(1, THREE.MathUtils.lerp(4.6, 1.9, far) * mpp / 2.55), kt = Math.max(1, THREE.MathUtils.lerp(6.5, 10, far) * mpp / 2.65), lt = Math.max(1, kt * 0.34)
    this.plain.value = S(mpp, 0.32, 0.75)
    const p = { x: 0, y: 0, z: 0, a: 0 }, q = { x: 0, y: 0, z: 0, a: 0 }, reach = Math.min(430, 160 + mpp * 900), close = mpp < 0.42
    let d = 0
    this.streak.begin()
    const shadow = (length: number, width: number) => { if (d < MAX) { o.position.y += 0.05; o.scale.set(length, 1, width); o.updateMatrix(); this.blob.setMatrixAt(d++, o.matrix) } }
    for (const v of list) {
      if (v.id === inside) { v.body.length = 0; continue }
      v.body.length = 0
      const heavy = isHeavyRail(v.route)
      if (!v.alpha || !inView(v.x, v.z, v.route.rail ? (heavy ? 125 : 80) * lt + 20 : 14 * kb + 20)) continue
      const lit = !focus || mpp < 0.5 || focus(v), own = heavy ? this.rail : v.route.rail ? this.red : this.blue, color = !lit ? this.soft : stale(v) ? this.dim.copy(own).lerp(this.soft, 0.6) : own
      const detail = close && Math.hypot(v.x - eye.x, v.z - eye.z) < reach
      if (!v.route.rail) {
        if (!buses && !(focus && lit)) continue
        const k = kb * (lit ? (focus ? 1 + 0.25 * far : 1) : 0.8), line = v.route.line, s = v.s - v.lag
        // Placed by its two axles, so it turns the way a bus does and leans with the slope of a bridge.
        line.sample(Math.min(line.length, s + 3.4), p); line.sample(Math.max(0, s - 3.1), q)
        const flat = Math.hypot(p.x - q.x, p.z - q.z), a = flat > 1 ? Math.atan2(p.z - q.z, p.x - q.x) : v.a, cos = Math.cos(a), sin = Math.sin(a), y = (p.y + q.y) / 2
        o.position.set((p.x + q.x) / 2 + sin * v.side, y, (p.z + q.z) / 2 - cos * v.side); o.rotation.set(0, -a, flat > 1 ? Math.atan2(p.y - q.y, flat) : 0); // Grown wider more than longer, so a queue still reads as separate buses.
        const kl = 1 + (k - 1) * 0.4; o.scale.set(kl, 1 + (k - 1) * 0.55, k); o.updateMatrix()
        for (const e of [6, -6]) v.body.push(o.position.x + cos * e * kl, y, o.position.z + sin * e * kl)
        ;(detail && this.near.bus.n < NEAR ? this.near : this.far).bus.add(o, color, 2, v.alpha, 0)
        if (v.id === held) this.ghost.bus.add(o, color, 0, v.alpha, 0)
        if (mpp < 0.7 && Math.hypot(v.x - eye.x, v.z - eye.z) < mpp * 2600) this.streak.beam(v.body[0], v.body[1], v.body[2], cos, sin, 1.1 * k, 11 * k, v.alpha * 0.7)
        shadow(13.4 * kl, 3.7 * k)
        continue
      }
      if (mpp > MARK) { v.body.push(v.x, 0, v.z); continue }
      // Once enlarged, the two directions stand apart, each on its own right-hand side.
      const line = v.route.line, k = kt * (lit ? 1 : 0.8), side = (k - 1) * 0.9
      const front = v.s - v.lag; let tail = front
      if (heavy) {
        // Each coach rides on its own pair of bogies. Keep the real elevation
        // through the Ayalon cutting even when the light rail diagram opens.
        for (let i = 0; i < 6; i++) {
          const at = front - (10 + i * 20.4) * lt, half = 7.1 * lt
          if (at < half) break
          line.sample(at + half, p); line.sample(at - half, q)
          const a = Math.atan2(p.z - q.z, p.x - q.x), cos = Math.cos(a), sin = Math.sin(a)
          const pitch = Math.atan2(p.y - q.y, Math.hypot(p.x - q.x, p.z - q.z))
          const model = i === 0 || i === 5 ? 'engine' : 'coach'
          o.position.set((p.x + q.x) / 2 + sin * side, (p.y + q.y) / 2, (p.z + q.z) / 2 - cos * side)
          o.rotation.set(0, -a + (i === 5 ? Math.PI : 0), i === 5 ? -pitch : pitch)
          o.scale.set(lt, 1 + (k - 1) * 0.35, k); o.updateMatrix()
          const batch = detail && this.near[model].n < 80 ? this.near : this.far
          batch[model].add(o, color, i === 0 ? 1 : i === 5 ? -1 : 0, v.alpha, 0)
          if (v.id === held) this.ghost[model].add(o, color, 0, v.alpha, 0)
          if (i === 0) {
            v.body.push(o.position.x + cos * 10 * lt, p.y, o.position.z + sin * 10 * lt)
            this.streak.beam(v.body[0], p.y, v.body[2], cos, sin, 1.4 * k, 22 * k, v.alpha * (1 - S(mpp, 0.6, 1.1)))
          }
          v.body.push(o.position.x - cos * 10 * lt, q.y, o.position.z - sin * 10 * lt)
          shadow(20.4 * lt, 4.1 * k)
        }
        continue
      }
      for (let u = 0; u < 2; u++) for (const [model, turned, middle, length] of TRAM) {
        const at = front - (u * TRAIN + middle) * lt, half = length / 2 * lt * 0.86
        if (at < half) break
        line.sample(Math.min(line.length, at + half), p); line.sample(at - half, q)
        const flat = Math.hypot(p.x - q.x, p.z - q.z) || 1, a = Math.atan2(p.z - q.z, p.x - q.x), ox = -Math.sin(a) * side, oz = Math.cos(a) * side, deep = S(-(p.y + q.y) / 2, 4.2, 4.5), top = deep > 0 && up > 0, y = top ? 0 : (p.y + q.y) / 2 * sunk, under = y < -3.4 ? 1 : 0, show = top ? 1 - deep * sunk : 1, lead = u === 0 && model === 'cab' && !turned, last = u === 1 && turned
        o.position.set((p.x + q.x) / 2 + ox, y, (p.z + q.z) / 2 + oz); o.rotation.set(0, -a + (turned ? Math.PI : 0), top ? 0 : Math.atan2(p.y - q.y, flat) * sunk * (turned ? -1 : 1)); o.scale.set(lt, 1 + (k - 1) * (under ? 0.05 : 0.45), k); o.updateMatrix()
        if (lead) { v.body.push(p.x + ox, p.y * sunk, p.z + oz); this.streak.beam(p.x + ox, p.y * sunk, p.z + oz, Math.cos(a), Math.sin(a), 1.25 * k, 15 * k, v.alpha * (1 - S(mpp, 0.6, 1.1))) }
        v.body.push(q.x + ox, q.y * sunk, q.z + oz); tail = at - half
        ;(detail && this.near[model].n < 78 ? this.near : this.far)[model].add(o, color, lead ? 1 : last ? -1 : 0, v.alpha * show, under || (up > 0 ? -1 : 0))
        if (v.id === held && y > -0.4) this.ghost[model].add(o, color, 0, v.alpha * show, 0)
        shadow(length * lt * 1.04, 3.9 * k)
      }
      if (lit && mpp > 0.3) this.streak.trail(line, tail, side, 0.62 * k, 40 + 70 * mpp, Math.min(1, v.speed / 5) * v.alpha * S(mpp, 0.3, 0.8), sunk)
    }
    this.streak.end(); this.blob.count = d; this.blob.instanceMatrix.needsUpdate = true
    for (const set of [this.near, this.far, this.ghost]) for (const b of Object.values(set)) b.done()
  }
}

/** Light on the ground: a pool ahead of each vehicle and a fading red wake behind each train. */
class Streaks {
  readonly mesh: THREE.Mesh
  private readonly pos = new THREE.BufferAttribute(new Float32Array(9000 * 3), 3).setUsage(THREE.DynamicDrawUsage)
  private readonly info = new THREE.BufferAttribute(new Float32Array(9000 * 4), 4).setUsage(THREE.DynamicDrawUsage)
  private n = 0
  constructor(night: { value: number }) {
    const g = new THREE.BufferGeometry(), idx: number[] = []
    for (let i = 0; i < 2250; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2)
    g.setAttribute('position', this.pos); g.setAttribute('info', this.info); g.setIndex(idx)
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { night, red: { value: new THREE.Color(RED) } }, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec4 info; varying vec4 v; void main(){ v = info; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      // info: across (-1 to 1), along (0 at the vehicle, 1 at the end), kind (0 beam, 1 wake), strength
      fragmentShader: finish(`uniform float night; uniform vec3 red; varying vec4 v; void main(){
        float a = abs(v.x), t = v.y;
        if (v.z < 0.5) { float k = exp(-t * 1.5) * (1.0 - t) * (1.0 - smoothstep(0.35 + 0.4 * t, 1.0, a)); gl_FragColor = vec4(vec3(1.0, 0.96, 0.87) * mix(1.15, 1.5, night), k * v.w * mix(0.8, 0.95, night)); }
        else gl_FragColor = vec4(red * 1.1, (1.0 - t) * (1.0 - t) * (1.0 - smoothstep(0.55, 1.0, a)) * v.w * 0.75);
      }`),
    }))
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10.8
  }
  begin() { this.n = 0 }
  private quad(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, ax: number, az: number, bx: number, bz: number, t0: number, t1: number, kind: number, w: number) {
    if (this.n + 4 > 9000) return
    const i = this.n; this.n += 4
    this.pos.setXYZ(i, x0 + ax, y0, z0 + az); this.pos.setXYZ(i + 1, x0 - ax, y0, z0 - az); this.pos.setXYZ(i + 2, x1 + bx, y1, z1 + bz); this.pos.setXYZ(i + 3, x1 - bx, y1, z1 - bz)
    this.info.setXYZW(i, 1, t0, kind, w); this.info.setXYZW(i + 1, -1, t0, kind, w); this.info.setXYZW(i + 2, 1, t1, kind, w); this.info.setXYZW(i + 3, -1, t1, kind, w)
  }
  beam(x: number, y: number, z: number, cos: number, sin: number, half: number, reach: number, w: number) {
    for (let i = 0; i < 3; i++) { const a = i / 3, b = (i + 1) / 3, wa = half * (1 + a * 0.7), wb = half * (1 + b * 0.7); this.quad(x + cos * reach * a, y + 0.1, z + sin * reach * a, x + cos * reach * b, y + 0.1, z + sin * reach * b, -sin * wa, cos * wa, -sin * wb, cos * wb, a, b, 0, w) }
  }
  trail(line: Vehicle['route']['line'], s: number, side: number, half: number, length: number, w: number, sunk: number) {
    if (w < 0.05) return
    const N = 10, p = { x: 0, y: 0, z: 0, a: 0 }, at = (i: number): [number, number, number, number, number] => { line.sample(Math.max(0, s - length * i / N), p); const nx = -Math.sin(p.a), nz = Math.cos(p.a); return [p.x + nx * side, p.z + nz * side, nx * half, nz * half, p.y * sunk + 0.1] }
    let a = at(0)
    for (let i = 1; i <= N; i++) { const b = at(i); this.quad(a[0], a[4], a[1], b[0], b[4], b[1], a[2], a[3], b[2], b[3], (i - 1) / N, i / N, 1, w); a = b }
  }
  end() { this.pos.needsUpdate = this.info.needsUpdate = true; this.mesh.geometry.setDrawRange(0, this.n / 4 * 6) }
}
