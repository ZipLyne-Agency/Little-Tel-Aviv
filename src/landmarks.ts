import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { HEIGHT, shown } from './height.ts'
import { OVER } from './works.ts'

interface Landmark { name: string; file: string; x: number; z: number; rotation: number; height: number }

/** The buildings people know, as models. */
export class Landmarks {
  readonly group = new THREE.Group()
  /** Shared, immutable source geometry for the exhibition, independent of map culling. */
  private readonly models = new Map<string, THREE.BufferGeometry>()
  model(name: string) { return this.models.get(name) }
  get modelCount() { return this.models.size }
  private readonly all: { x: number; z: number; r: number; h: number; mesh: THREE.Mesh }[] = []
  private readonly mat: THREE.MeshLambertMaterial
  constructor(night: { value: number }) {
    const m = this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, ...OVER })
    m.onBeforeCompile = s => {
      s.uniforms.night = night
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HEIGHT}\nattribute float _part; varying float vPart; varying vec3 vO;`).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y = position.y < 0.0 ? position.y : cityHeight(position.y); vPart = _part; vO = (modelMatrix * vec4(position, 0.0)).xyz;')
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float night; varying float vPart; varying vec3 vO;\nfloat h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }')
        .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), vec3(0.42, 0.46, 0.56), night);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vPart > 6.5) { // Some offices are lit after dark, floor by floor and bay by bay.
  vec3 cell = floor(vec3(vO.x / 5.0, vO.y / 3.6, vO.z / 5.0) + 0.01); float lit = step(0.56, h31(cell + 7.0)); totalEmissiveRadiance += night * lit * vec3(1.0, 0.82, 0.56) * 0.75; }`)
    }
  }
  /** Shadows fall from the same height the building is drawn at. */
  private readonly depth = (() => { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide }); m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${HEIGHT}`).replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y = position.y < 0.0 ? position.y : cityHeight(position.y);') }; return m })()
  async load() {
    const list = await fetch(`/models/landmarks.json?v=${__DATA__}`).then(r => { if (!r.ok) throw new Error('landmarks'); return r.json() as Promise<Landmark[]> }), loader = new GLTFLoader()
    await Promise.allSettled(list.map(async l => {
      const g = await loader.loadAsync(`/${l.file}?v=${__DATA__}`)
      g.scene.updateMatrixWorld(true)
      g.scene.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return
        this.models.set(l.name, o.geometry)
        const m = new THREE.Mesh(o.geometry, this.mat); m.position.set(l.x, 0, l.z); m.rotation.y = l.rotation;  m.customDepthMaterial = this.depth; m.renderOrder = 10.1; m.castShadow = m.receiveShadow = true; m.updateMatrixWorld(); m.matrixAutoUpdate = false
        // Buses drive on top of the bus station, so that one always stands.
        const stays = l.name === 'central-bus-station'
        { const b = new THREE.Box3().setFromObject(m), w = b.max.x - b.min.x, d = b.max.z - b.min.z; this.all.push({ x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, r: (Math.min(w, d) + (w + d) / 2) / 4.2, h: stays ? -1e3 : shown(b.max.y), mesh: m }) }; this.group.add(m)
      })
    }))
  }
  /** Whether one of the tall ones stands between the camera and a spot on the ground. */
  hidden(cam: THREE.Vector3, x: number, z: number) {
    const dx = cam.x - x, dz = cam.z - z, l2 = dx * dx + dz * dz || 1
    for (const a of this.all) {
      if (a.h < 25) continue
      const u = ((a.x - x) * dx + (a.z - z) * dz) / l2, r = Math.min(a.r, 24)
      if (u > 0 && u * cam.y < a.h && Math.hypot(x + dx * u - a.x, z + dz * u - a.z) < r && Math.hypot(a.x - x, a.z - z) > r * 0.6) return true
    }
    return false
  }
  update(target: THREE.Vector3, dist: number) {
    for (const a of this.all) {
      a.mesh.visible = Math.hypot(a.x - target.x, a.z - target.z) < 2500 + dist * 1.8
    }
  }
}
