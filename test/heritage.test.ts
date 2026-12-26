import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as THREE from 'three'
import { Heritage } from '../src/heritage.ts'
import { places, type ExhibitionData } from '../src/heritage-sites.ts'
import { Landmarks } from '../src/landmarks.ts'
import type { WorldFrame } from '../src/world.ts'
import { shown } from '../src/height.ts'

const frame = (time: number) => ({ time, dt: 0 } as WorldFrame)
function city(): ExhibitionData {
  const meta = JSON.parse(readFileSync('public/data/city.json', 'utf8'))
  const buffer = Uint8Array.from(readFileSync('public/data/buildings.bin')).buffer
  return { buffer, tiles: meta.buildings.tiles, modelled: meta.modelled }
}
const landmarks = () => new Landmarks({ value: 0 })

test('every landmark, observation point and inspection base matches its local GLB', () => {
  const list: { name: string; file: string; x: number; z: number; height: number; rotation: number }[] =
    JSON.parse(readFileSync('public/models/landmarks.json', 'utf8'))
  const exhibit = new Heritage(landmarks())
  assert.deepEqual(places.map(p => p.id).sort(), list.map(p => p.name).sort())
  for (const [index, p] of places.entries()) {
    const l = list.find(l => l.name === p.id)!
    assert.deepEqual([p.x, p.z, p.height, 0], [l.x, l.z, l.height, l.rotation])
    const b = readFileSync('public/' + l.file), n = b.readUInt32LE(12)
    const glb = JSON.parse(b.toString('utf8', 20, 20 + n))
    assert.equal(glb.meshes.length, 1)
    assert.equal(glb.meshes[0].primitives.length, 1)
    const a = glb.accessors[glb.meshes[0].primitives[0].attributes.POSITION]
    const pos = new Float32Array(b.buffer, b.byteOffset + 28 + n + (glb.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0), 3 * a.count)
    let radius = 0
    for (let k = 0; k < pos.length; k += 3) radius = Math.max(radius, Math.hypot(pos[k], pos[k + 2]))
    assert.ok(radius <= p.radius, p.id)
    const { eye, target } = exhibit.observation(index, 0)
    assert.ok(eye.y > shown(a.max[1]) && target.z > eye.z)
    const pose = exhibit.frame('landmark', index)
    const camera = new THREE.PerspectiveCamera(32, 1, 1, 20000)
    const aim = new THREE.Vector3(pose.x, pose.y, pose.z)
    camera.position.setFromSphericalCoords(pose.d, pose.p, pose.a).add(aim)
    camera.lookAt(aim)
    camera.updateMatrixWorld()
    const point = new THREE.Vector3()
    let extent = 0
    for (let k = 0; k < pos.length; k += 3) {
      const section = Math.min(3, Math.max(0, Math.floor(4 * pos[k + 1] / p.height)))
      const gap = Math.max(p.height * .14, p.radius * .15)
      point.set(p.x + pos[k], pos[k + 1] + section * gap, p.z + pos[k + 2]).project(camera)
      extent = Math.max(extent, Math.abs(point.x), Math.abs(point.y))
    }
    assert.ok(extent < 1, p.id + ' clipped at ' + extent)
  }
})

test('scrubbing from the survey to today and the future is reversible without rebuilding', () => {
  const exhibit = new Heritage(landmarks())
  exhibit.data = city()
  const counts = (year: number) => {
    exhibit.update(frame(2), 'history', year, 0)
    let pieces = 0, trains = 0
    exhibit.group.traverseVisible(o => {
      if (o instanceof THREE.InstancedMesh) pieces += o.count
      if (o instanceof THREE.Mesh && o.geometry instanceof THREE.CapsuleGeometry) trains++
    })
    return { pieces, trains }
  }
  const early = counts(1909), root = exhibit.group.children[0]
  const mid = counts(1950), now = counts(2026), future = counts(2040)
  assert.ok(early.pieces < mid.pieces && mid.pieces < now.pieces && now.pieces < future.pieces)
  assert.deepEqual([early.trains, mid.trains, now.trains, future.trains], [0, 0, 1, 3])
  const metro=exhibit.group.getObjectByName('Metro concept')!
  assert.equal(metro.children.length,3)
  assert.equal(metro.parent!.visible,true)
  assert.deepEqual(counts(1909), early)
  assert.equal(metro.parent!.visible,false)
  assert.equal(exhibit.group.children[0], root)
  exhibit.dispose()
})

test('the turntable moves the neighborhood as one and never disposes borrowed tiles', () => {
  const exhibit = new Heritage(landmarks()), ground = new THREE.Group()
  const tile = new THREE.Mesh(new THREE.PlaneGeometry(30, 30))
  tile.userData.exhibitLayer = 'road'
  tile.position.set(-1914, 0, 641)
  ground.add(tile)
  let disposed = false
  tile.geometry.addEventListener('dispose', () => { disposed = true })
  exhibit.data = { ...city(), ground }
  exhibit.blockCenter = { x: -1914, z: 641 }
  exhibit.update(frame(0), 'block', 2026, 0)
  const houses = exhibit.group.children.find(o => o instanceof THREE.Mesh && o.geometry.attributes.uv && o.geometry.attributes.color) as THREE.Mesh
  houses.geometry.computeBoundingBox()
  const bounds = houses.geometry.boundingBox!
  assert.ok(bounds.min.x < -100 && bounds.max.x > 100 && bounds.max.y > 10)
  exhibit.rotation = Math.PI / 2
  exhibit.update(frame(1), 'block', 2026, 0)
  const point = new THREE.Vector3(10, 0, 0).applyMatrix4(houses.matrixWorld)
  assert.ok(point.y > 90 && Math.abs(point.z - 631) < .001)
  exhibit.update(frame(1), undefined, 2026, 0)
  assert.equal(disposed, false)
  assert.equal(exhibit.group.children.length, 0)
  assert.equal(tile.parent, ground)
})

test('a delayed landmark can separate, reassemble and return to the live scene intact', () => {
  const models = new Map<string, THREE.BufferGeometry>()
  class Source extends Landmarks {
    override get modelCount() { return models.size }
    override model(name: string) { return models.get(name) }
  }
  const exhibit = new Heritage(new Source({ value: 0 }))
  exhibit.update(frame(1), 'landmark', 2026, 0)
  const g = new THREE.BoxGeometry(10, 190, 10)
  let disposed = false
  g.addEventListener('dispose', () => { disposed = true })
  models.set(places[0].id, g)
  exhibit.explode = 1
  exhibit.update(frame(1), 'landmark', 2026, 0)
  const top = exhibit.group.getObjectByName('section-3')!
  assert.ok(top.position.y > 70)
  exhibit.explode = 0
  exhibit.update(frame(1), 'landmark', 2026, 0)
  assert.equal(top.position.y, 0)
  exhibit.dispose()
  assert.equal(disposed, false)
})
