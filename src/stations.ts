import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Line } from './shared/geo.ts'
import { finish, OVER } from './works.ts'

const SIZE = 1000
type Kind = 'shelter' | 'canopy' | 'mast' | 'elifelet'
type Stand = [kind: Kind, x: number, y: number, z: number, heading: number, wide: number]

/** Where a bus stop stands: place, height, heading, and 0 nothing, 1 a sign, 2 a shelter. */
export type Kerb = [x: number, z: number, y: number, heading: number, kind: number]

/** What stands at the stations and along the Red Line: shelters, platform canopies, poles and their wires, Elifelet's fabric roof. */
export class Stations {
  readonly group = new THREE.Group()
  private readonly near = new THREE.Group()
  private readonly reach = { value: 1 }
  constructor(night: { value: number }, lines: Line[], kerb: Kerb[], focus: { value: THREE.Vector4 }) {
    this.night = night; this.kerb = kerb; this.focus = focus
    // The wire the trams draw their power from, over every stretch above ground.
    const p: number[] = [], a = { x: 0, y: 0, z: 0, a: 0 }, b = { x: 0, y: 0, z: 0, a: 0 }
    for (const l of lines) for (let s = 0; s + 12 < l.length; s += 12) { l.sample(s, a); l.sample(s + 12, b); if (a.y > -0.5 && b.y > -0.5) p.push(a.x, a.y + 5.6, a.z, b.x, b.y + 5.6, b.z) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    const wire = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: { night: this.night, reach: this.reach }, depthWrite: false, ...OVER,
      vertexShader: 'void main(){ gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: finish('uniform float night, reach; void main(){ gl_FragColor = vec4(mix(vec3(0.16, 0.17, 0.19), vec3(0.62, 0.66, 0.76), night), 0.55 * reach); }'),
    }))
    wire.frustumCulled = false; wire.renderOrder = 12.7; this.near.add(wire); this.group.add(this.near)
  }
  private readonly night: { value: number }
  private readonly kerb: Kerb[]
  private readonly focus: { value: THREE.Vector4 }
  private readonly mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...OVER })
  private readonly stops: { x: number; z: number; mesh: THREE.Mesh; far: number }[] = []

  async load() {
    const list = await fetch(`/data/stations.json?v=${__DATA__}`).then(r => { if (!r.ok) throw new Error('stations'); return r.json() as Promise<Stand[]> }), loader = new GLTFLoader()
    const open = this.mat.clone()
    for (const mat of [this.mat, open]) mat.onBeforeCompile = s => {
      s.uniforms.night = this.night
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float _part; varying float vPart;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = _part;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float night; varying float vPart;')
        // Lamps under the roofs and lit signs.
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nint P = int(vPart + 0.5); if (P == 6) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.86, 0.62) * mix(0.12, 0.85, night); if (P == 5) totalEmissiveRadiance += diffuseColor.rgb * mix(0.25, 1.0, night);')
      // Cut away the canopy for the chase camera. Inside, the camera is below it.
      if (mat === open) {
        s.uniforms.focus = this.focus
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = vec3((modelMatrix * instanceMatrix * vec4(position, 1.0)).xz, position.y);')
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec4 focus; varying vec3 vSpot;').replace('#include <map_fragment>', '#include <map_fragment>\nif (vSpot.z > 2.3 && cameraPosition.y > focus.y + 4.0 && distance(vSpot.xy, focus.xz) < 62.0 * focus.w) discard;')
      }
    }
    open.customProgramCacheKey = () => 'open-roof'
    const shelters = this.shelters(loader)
    const o = new THREE.Object3D()
    await Promise.all((['shelter', 'canopy', 'mast', 'elifelet'] as Kind[]).map(async kind => {
      const mine = list.filter(s => s[0] === kind); let g: THREE.BufferGeometry | undefined
      ;(await loader.loadAsync(`/models/${kind}.glb?v=${__DATA__}`)).scene.traverse(q => { if (q instanceof THREE.Mesh) g = q.geometry })
      const own = kind === 'elifelet' || kind === 'canopy', cells = new Map<string, Stand[]>()
      for (const q of mine) { const c = `${Math.floor(q[1] / SIZE)},${Math.floor(q[3] / SIZE)}`, l = cells.get(c); if (l) l.push(q); else cells.set(c, [q]) }
      for (const [c, list] of cells) {
        const m = new THREE.InstancedMesh(g!, own ? open : this.mat, list.length), [i, j] = c.split(',').map(Number)
        list.forEach(([, x, y, z, a, wide], n) => { o.position.set(x, y, z); o.rotation.y = -a; o.scale.set(1, 1, wide); o.updateMatrix(); m.setMatrixAt(n, o.matrix) })
        m.computeBoundingSphere(); m.matrixAutoUpdate = false; m.renderOrder = 10.42; m.castShadow = kind !== 'mast'; m.receiveShadow = true; m.visible = false
        ;(own ? this.group : this.near).add(m); this.stops.push({ x: (i + 0.5) * SIZE, z: (j + 0.5) * SIZE, mesh: m, far: own ? 1400 : 750 })
      }
    }))
    await shelters
  }
  /** Bus stops, in squares of a kilometre. */
  private async shelters(loader: GLTFLoader) {
    const o = new THREE.Object3D(), size = SIZE
    for (const [kind, model] of [[1, 'busflag'], [2, 'busstop']] as const) {
      const cells = new Map<string, Kerb[]>(); let g: THREE.BufferGeometry | undefined
      for (const k of this.kerb) if (k[4] === kind) { const c = `${Math.floor(k[0] / size)},${Math.floor(k[1] / size)}`, l = cells.get(c); if (l) l.push(k); else cells.set(c, [k]) }
      ;(await loader.loadAsync(`/models/${model}.glb?v=${__DATA__}`)).scene.traverse(q => { if (q instanceof THREE.Mesh) g = q.geometry })
      for (const [c, list] of cells) {
        const m = new THREE.InstancedMesh(g!, this.mat, list.length), [i, j] = c.split(',').map(Number)
        list.forEach(([x, z, y, a], n) => { o.position.set(x, y, z); o.rotation.y = -a - Math.PI; o.updateMatrix(); m.setMatrixAt(n, o.matrix) })
        m.computeBoundingSphere(); m.matrixAutoUpdate = false; m.renderOrder = 10.42; m.castShadow = m.receiveShadow = true; m.visible = false; this.near.add(m); this.stops.push({ x: (i + 0.5) * size, z: (j + 0.5) * size, mesh: m, far: 750 })
      }
    }
  }
  update(dist: number, at: { x: number; z: number }) {
    for (const s of this.stops) s.mesh.visible = Math.hypot(s.x - at.x, s.z - at.z) < s.far + dist * 1.3
    this.group.visible = dist < 3200; this.near.visible = dist < 1100; this.reach.value = 1 - THREE.MathUtils.smoothstep(dist, 300, 700) }
}
