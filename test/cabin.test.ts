import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { Cabin } from '../src/cabin.ts'
import { Line } from '../src/shared/geo.ts'
import { readRoutes, type RawStop, type Route } from '../src/shared/routes.ts'
import type { Vehicle } from '../src/live.ts'
import type { WorldFrame } from '../src/world.ts'

function frame(): WorldFrame {
  return { dt: 0, time: 0, hour: 9, night: 0, wind: 3, rain: 0, cloud: 0, storm: false,
    dist: 70, low: false, camera: new THREE.PerspectiveCamera(32, 16 / 9, 10, 60000), target: new THREE.Vector3(), vehicles: new Map() }
}
function vehicle(route: Route, s: number): Vehicle {
  return { route, s, id: 'ride', speed: 10, side: 0, lag: 0, hit: false, hid: false, moved: 0, out: false,
    fixes: [], seen: 0, x: 0, y: 0, z: 0, a: 0, alpha: 1, body: [] }
}

const stops: RawStop[] = [['1', 'א', 'Test', 0, 300]]
function straight(rail: boolean): Route {
  return { id: 1, rail, short: '1', agency: 1, dest: ['א', 'Test'], clip: 0, under: [], pass: [],
    stops: [{ stop: 0, s: 300, t: 0 }], line: new Line(new Float32Array([0, 0, 0, 600])) }
}

function clearView(camera: THREE.Camera, root: THREE.Object3D) {
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(0, 0), camera)
  ray.far = 2.5
  const hits = ray.intersectObject(root).filter(({ object }) => object instanceof THREE.Mesh && !object.material.transparent)
  assert.equal(hits.length, 0, hits[0]?.object.parent?.name + ' obstructs the center of the view')
}

function inFrame(camera: THREE.Camera, root: THREE.Object3D, name: string, point = new THREE.Vector3()) {
  const projected = point.applyMatrix4(root.getObjectByName(name)!.matrixWorld).project(camera)
  assert.ok(Math.max(Math.abs(projected.x), Math.abs(projected.y), Math.abs(projected.z)) < 1, name + ' out of frame')
}

for (const rail of [false, true]) test((rail ? 'Tram' : 'Bus') + ' follows its own axle or nose through clear front and side windows', () => {
  const route = straight(rail), cabin = new Cabin(new Map([[1, route]]), stops), f = frame(), v = vehicle(route, 290)
  v.lag = 2; v.side = rail ? 0 : 3
  cabin.update(f, v, 'driver')
  const driver = cabin.group.children.find(g => g.visible && g.name.endsWith('cab'))!
  assert.ok(f.camera.getWorldDirection(new THREE.Vector3()).z > 0.98)
  assert.ok(Math.abs(f.camera.position.z - (rail ? 286.485 : 292.635)) < 0.02)
  assert.ok(Math.abs(f.camera.position.x - (rail ? 0 : 3.43)) < 0.02)
  clearView(f.camera, driver)
  inFrame(f.camera, driver, 'Speed display', new THREE.Vector3(0, -0.088, 0))
  if (!rail) inFrame(f.camera, driver, 'Steering wheel', new THREE.Vector3(0, 0.219, 0))
  f.rain = 1; f.dt = 0.35; cabin.update(f, v, 'driver')
  const arm = driver.getObjectByName('Wiper')!, moving = arm.rotation.x
  f.dt = 0; cabin.update(f, v, 'driver')
  assert.equal(arm.rotation.x, moving)
  f.dt = 0.08; cabin.update(f, v, 'driver')
  assert.notEqual(arm.rotation.x, moving)
  cabin.update(f, v, 'passenger')
  assert.equal(driver.visible, false)
  const side = cabin.group.children.find(g => g.visible && g.name.endsWith('saloon'))!
  assert.ok(f.camera.getWorldDirection(new THREE.Vector3()).x < -0.65)
  clearView(f.camera, side)
  inFrame(f.camera, side, 'Next stop display', new THREE.Vector3(0, 0.125, 0))
  const door = side.getObjectByName('Sliding door')!, closed = door.position.x
  v.s = 302; f.dt = 1; cabin.update(f, v, 'passenger')
  assert.equal(door.position.x, closed, 'passing at speed must keep doors closed')
  v.speed = 0; cabin.update(f, v, 'passenger')
  assert.ok(Math.abs(door.position.x - closed) > 0.6)
  clearView(f.camera, side)
  v.speed = 7; cabin.update(f, v, 'passenger')
  assert.equal(door.position.x, closed)
  const before = f.camera.matrixWorld.clone()
  cabin.update(f, undefined, undefined)
  assert.ok(before.equals(f.camera.matrixWorld))
  assert.equal(side.visible, false)
})

test('the platform camera descends to the track and returns to the street cutaway',()=>{
  const data=(name:string)=>readFileSync(new URL('../public/data/'+name,import.meta.url))
  const lines=data('lines.bin')
  const routes=readRoutes(JSON.parse(data('routes.json').toString()),new Int16Array(lines.buffer,lines.byteOffset,lines.byteLength/2))
  const cabin=new Cabin(routes,JSON.parse(data('stops.json').toString())),f=frame()
  const i=cabin.stations.findIndex(h=>h.stop[2]==='Yehudit')
  assert.ok(i>=0)
  cabin.visit(f,i,0)
  const start=f.camera.position.clone()
  cabin.visit(f,i,1)
  assert.ok(start.y-f.camera.position.y>3)
  assert.ok(f.camera.position.y<0&&f.target.toArray().every(Number.isFinite))
  const roof=cabin.group.getObjectByName('Station ceiling')!
  assert.equal(roof.visible,true)
  cabin.update(f,undefined,undefined)
  assert.equal(roof.visible,false)
})

test('Yehudit has lit tunnel fittings and moving escalators, with the roof removed for the map cutaway', () => {
  const data = (name: string) => readFileSync(new URL('../public/data/' + name, import.meta.url))
  const lines = data('lines.bin')
  const routes = readRoutes(JSON.parse(data('routes.json').toString()), new Int16Array(lines.buffer, lines.byteOffset, lines.byteLength / 2))
  const names: RawStop[] = JSON.parse(data('stops.json').toString())
  const route = [...routes.values()].find(r => r.rail && r.stops.some(s => names[s.stop][2] === 'Yehudit'))!
  const at = route.stops.find(s => names[s.stop][2] === 'Yehudit')!.s
  const cabin = new Cabin(routes, names), f = frame(), v = vehicle(route, at - 30)
  const p = { x: 0, y: 0, z: 0, a: 0 }
  route.line.sample(v.s, p); f.target.set(p.x, p.y, p.z)
  cabin.update(f, v, 'driver')
  const hall = cabin.group.getObjectByName('Platform Yehudit')!
  const roof = hall.getObjectByName('Station ceiling')!, steps = hall.getObjectByName('Moving steps')!
  assert.ok(roof.visible && hall.visible && f.camera.position.y < -4)
  assert.ok(cabin.group.getObjectByName('Tunnel lining')!.children.some(m => m instanceof THREE.InstancedMesh && m.material instanceof THREE.MeshBasicMaterial && m.count > 0))
  const old = steps.matrixWorld.clone()
  f.time = f.dt = 0.15; cabin.update(f, v, 'passenger')
  assert.ok(!old.equals(steps.matrixWorld))
  const ray = new THREE.Raycaster()
  ray.setFromCamera(new THREE.Vector2(0, 0), f.camera)
  assert.ok(ray.intersectObject(hall).some(hit => hit.distance > 2 && hit.distance < 15), 'platform is visible through the side window')
  cabin.update(f, v, undefined)
  assert.ok(hall.visible && !roof.visible)
  assert.equal(cabin.group.getObjectByName('Tunnel lining')!.visible, false)
  f.dist = 2500; cabin.update(f, undefined, undefined)
  assert.equal(hall.visible, false)
})
