import * as THREE from 'three'
import type { WorldFrame } from './world.ts'
import type { Landmarks } from './landmarks.ts'
import { shown } from './height.ts'
import { atlas, historyModel } from './heritage-history.ts'
import { base, blockBuildings, blockGround, Miniatures } from './heritage-model.ts'
import { places, type ExhibitionData, type Place } from './heritage-sites.ts'

type Mode = 'history' | 'block' | 'landmark'
type Center = { x: number; z: number }
const blockHalf = 238, lift = 95
const pick = (index: number) => places[index] ?? places[0]

/** Slice in model space before applying the separation. Clipping the real
 * triangles avoids stretching windows or tearing long continuous facades. */
function section(geometry: THREE.BufferGeometry, height: number, part: number, amount: { value: number }) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  material.onBeforeCompile = s => {
    s.uniforms.bounds = { value: new THREE.Vector2(part ? part * .25 : -10, part === 3 ? 10 : (part + 1) * .25) }
    s.uniforms.sectionHeight = { value: height }
    s.uniforms.separation = amount
    s.vertexShader = 'varying float vLevel; uniform float sectionHeight;\n' + s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nvLevel = position.y / sectionHeight;')
    s.fragmentShader = 'varying float vLevel; uniform vec2 bounds; uniform float separation;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        if (vLevel < bounds.x || vLevel >= bounds.y) discard;
        float rim = 1. - smoothstep(.002, .009, min(vLevel - bounds.x, bounds.y - vLevel));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.,.49,.08), separation * rim);
      `)
  }
  const m = new THREE.Mesh(geometry, material)
  m.name = 'section-' + part
  return m
}

export class Heritage {
  readonly group = new THREE.Group()
  readonly places = places
  data?: ExhibitionData
  blockCenter?: Center
  rotation = 0
  explode = 0
  private readonly landmarks: Landmarks
  private readonly amount = { value: 0 }
  private key = ''
  private buffer?: ArrayBuffer
  private seen = -1
  private shared = new Set<THREE.BufferGeometry>()
  private models = new Map<Place, THREE.Mesh>()
  private parts: THREE.Mesh[] = []
  private timeline?: (year: number, time: number) => void
  private opened = 0
  private traffic?:THREE.InstancedMesh
  private vehiclePose=new THREE.Object3D()
  private paint=new THREE.Color()
  private moveTraffic(f:WorldFrame,center:Center){
    const mesh=this.traffic
    if(!mesh||!f.vehicles)return
    mesh.count=0
    const pose=this.vehiclePose
    for(const v of f.vehicles.values()){
      if(v.alpha<.4||v.hid||v.y<-.5||Math.max(Math.abs(v.x-center.x),Math.abs(v.z-center.z))>blockHalf*.88)continue
      pose.position.set(v.x-center.x,2.3+v.y,v.z-center.z)
      pose.rotation.y=-v.a
      pose.scale.set(v.route.rail?14:11.8,3.2,2.7)
      pose.updateMatrix()
      mesh.setMatrixAt(mesh.count,pose.matrix)
      mesh.setColorAt(mesh.count++,this.paint.setHex(v.route.rail?0xd62943:0x2457c5))
      if(mesh.count===mesh.instanceMatrix.count)break
    }
    mesh.instanceMatrix.needsUpdate=true
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
  }

  constructor(landmarks: Landmarks) {
    this.landmarks = landmarks
    this.group.visible = false
  }

  /** A 32° vertical lens, looking down toward a point above the model. */
  frame(mode: Mode, index: number) {
    const p = pick(index)
    if (mode === 'history') return { x: atlas.x, y: 65, z: atlas.z, d: 10000, p: .73, a: -.19 }
    if (mode === 'block') {
      const { x, z } = this.blockCenter ?? p
      return { x, y: lift + 45, z, d: 1320, p: .93, a: -.55 }
    }
    return { x: p.x, y: p.height * .63, z: p.z, d: Math.max(p.height * 3.35, p.radius * 5.4), p: 1.13, a: -.65 }
  }

  /** The parent restores the map for this view. The roof clearance accounts
   * for the compressed vertical scale used by its landmark shader. */
  observation(index: number, azimuthRadians = -Math.PI / 2) {
    const p = pick(index)
    const eye = new THREE.Vector3(p.x, shown(p.height) + 5, p.z)
    const target = eye.clone().add(new THREE.Vector3(Math.sin(azimuthRadians) * 500, -Math.min(85, eye.y * .64), Math.cos(azimuthRadians) * 500))
    return { eye, target }
  }

  /** A single active exhibit owns its batches. GLB geometry belongs to the map. */
  dispose() {
    const materials = new Set<THREE.Material>()
    this.group.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      if (o instanceof THREE.InstancedMesh) o.dispose()
      if (!this.shared.has(o.geometry)) o.geometry.dispose()
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m)
    })
    for (const m of materials) m.dispose()
    this.group.clear()
    this.traffic=undefined
    this.group.visible = false
    this.shared.clear()
    this.models.clear()
    this.parts = []
    this.timeline = undefined
    this.seen = -1
    this.key = ''
    this.buffer = undefined
  }

  private build(mode: Mode, center: Center, p: Place) {
    if (mode === 'history') {
      this.timeline = historyModel(this.group, this.data)
      return
    }
    const batch = new Miniatures()
    if (mode === 'block') {
      base(batch, blockHalf)
      const traffic=this.traffic=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),160)
      traffic.count=0;traffic.frustumCulled=false;traffic.name='Local transit'
      this.group.add(traffic)
      if (this.data?.ground) blockGround(this.group, this.shared, this.data.ground, center.x, center.z, blockHalf)
      if (this.data) blockBuildings(this.group, batch, this.data, center.x, center.z, blockHalf)
    } else {
      const radius = Math.max(p.radius * 1.19, p.height * .30)
      base(batch, radius, true)
      batch.put('disc', 0xb69357, 0, .002 * radius, 0, radius * 1.78, .005 * radius, radius * 1.78)
      batch.put('disc', 0xece6d3, 0, .005 * radius, 0, radius * 1.75, .005 * radius, radius * 1.75)
    }
    batch.build(this.group)
  }

  /** GLBs arrive independently. Attach newly available models without
   * rebuilding the atlas, even if opened while the city is streaming. */
  private attach(mode: Mode, center: Center, selected: Place) {
    if (mode === 'landmark') {
      const g = this.landmarks.model(selected.id)
      if (!g || this.parts.length) return
      this.shared.add(g)
      for (let i = 0; i < 4; i++) {
        const m = section(g, selected.height, i, this.amount)
        this.parts.push(m)
        this.group.add(m)
      }
      return
    }
    for (const site of places) {
      if (this.models.has(site)) continue
      const x = site.x - center.x, z = site.z - center.z
      const half = mode === 'block' ? blockHalf * .96 : atlas.half
      if (Math.max(Math.abs(x), Math.abs(z)) + site.radius > half) continue
      const g = this.landmarks.model(site.id)
      if (!g) continue
      this.shared.add(g)
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }))
      m.position.set(x, mode === 'history' ? 5 : 0, z)
      m.scale.y = shown(site.height) / site.height * (mode === 'history' ? 1.65 : 1)
      m.castShadow = m.receiveShadow = true
      this.models.set(site, m)
      this.group.add(m)
    }
  }

  update(f: WorldFrame, mode: Mode | undefined, year: number, index: number) {
    if (!mode) {
      if (this.key) this.dispose()
      return
    }
    const p = pick(index)
    const center = mode === 'history' ? atlas : mode === 'block' ? this.blockCenter ?? p : p
    const key = mode + '/' + center.x + '/' + center.z
    const buffer = mode === 'landmark' ? undefined : this.data?.buffer
    if (this.key !== key || this.buffer !== buffer) {
      this.dispose()
      this.build(mode, center, p)
      this.key = key
      this.buffer = buffer
      this.opened = f.time
      this.group.visible = true
    }
    if (this.seen !== this.landmarks.modelCount) {
      this.attach(mode, center, p)
      this.seen = this.landmarks.modelCount
    }
    this.group.position.set(center.x, 0, center.z)
    this.group.rotation.y = 0
    if (mode === 'history') {
      const t = THREE.MathUtils.clamp(year, 1909, 2100)
      this.timeline?.(t, f.time)
      for (const [site, m] of this.models) m.visible = t >= site.era
    } else if (mode === 'block') {
      const progress = THREE.MathUtils.smootherstep(f.time - this.opened, 0, .85)
      this.group.position.y = progress * (lift + 4 * Math.sin(f.time * 1.15))
      this.group.rotation.y = this.rotation
      this.moveTraffic(f,center)
    } else {
      this.amount.value = THREE.MathUtils.clamp(this.explode, 0, 1)
      const gap = Math.max(p.height * .14, p.radius * .15)
      this.parts.forEach((m, i) => { m.position.y = i * gap * this.amount.value })
    }
    this.group.updateMatrixWorld(true)
  }
}
