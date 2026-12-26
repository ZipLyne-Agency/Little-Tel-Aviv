import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { Population } from '../src/population.ts'
import { crossings, walks } from '../src/population-streets.ts'
import { Local, Traffic, type Zebra } from '../src/population-traffic.ts'
import { Line } from '../src/shared/geo.ts'
import type { RawStop, Route } from '../src/shared/routes.ts'
import type { Vehicle } from '../src/live.ts'
import type { WorldFrame } from '../src/world.ts'

const route:Route = {
  id:7,short:'7',agency:1,rail:false,dest:['ב','B'],clip:0,under:[],pass:[],
  line:new Line(new Float32Array([-400,0,600,0])),
  stops:[{stop:0,s:400,t:0},{stop:1,s:500,t:90}],
}
const routes = new Map([[route.id,route]])
const stops:RawStop[] = [['A','א','A',0,4],['B','ב','B',100,4]]
function frame():WorldFrame {
  const camera = new THREE.PerspectiveCamera(45,1,.1,2000)
  camera.position.set(0,7,14); camera.lookAt(0,1,4); camera.updateMatrixWorld()
  return {camera,target:new THREE.Vector3(-1,0,4),time:0,hour:10,dt:.1,dist:14,night:0,wind:0,cloud:0,rain:0,storm:false,low:false,vehicles:new Map()}
}

test('pedestrian paths stay outside the road mesh, split at walls and ignore interior triangle seams',() => {
  const buf = new ArrayBuffer(40)
  new Int16Array(buf,0,8).set([0,0,900,0,900,100,0,100])
  new Uint32Array(buf,16).set([0,1,2,2,3,0])
  const paths = walks([0,0,4,6,0],buf,x => x >= 40 && x <= 52)
  assert.ok(paths.length)
  for (let i = 0; i < paths.length;) {
    const n = paths[i++], start = paths[i]
    for (let j = 0; j < n; j++) {
      const x = paths[i++], z = paths[i++]
      assert.ok(x < 0 || x > 90 || z < 0 || z > 10)
      assert.ok(start < 40 ? x < 40 : x > 52)
    }
  }
})
test('paint parsing uses stop bars for signals and skips duplicate glass markings',() => {
  const stripe = [3,3.6,2,0,0,-6,0,0,6]
  const result = crossings(new Float32Array([0,...stripe,0,4,.4,2,-3,0,0,-3,0,6,1,...stripe,0,...stripe]))
  assert.equal(result.length,12)
  assert.equal(result[4],12); assert.equal(result[5],1); assert.equal(result[11],0)
})
test('a picked passenger keeps their identity through boarding, a pause, a bus ride and arrival',() => {
  const pop = new Population(routes,stops), f = frame()
  pop.update(f)
  const p = pop.person()!
  assert.equal(p.activity[1],'Waiting for the bus')
  const ndc = new THREE.Vector3(p.x,p.y+.98,p.z).project(f.camera)
  assert.equal(pop.pick(f.camera,new THREE.Vector2(ndc.x,ndc.y)),p.id)
  const bus = {id:'live',route,s:400,lag:0,speed:0,hid:false,alpha:1,x:0,y:0,z:0,a:0} as Vehicle
  f.vehicles.set(bus.id,bus)
  pop.update(f)
  assert.equal(pop.person(p.id)?.activity[1],'Boarding the bus')
  for (let i = 0; i < 50; i++) { f.time += f.dt; pop.update(f) }
  const rider = pop.person(p.id)!
  assert.equal(rider.activity[1],'Riding bus 7')
  assert.equal(rider.name,p.name)
  const x = rider.x
  bus.x = 55; bus.s = 455; f.dt = 0; pop.update(f)
  assert.equal(pop.person(p.id)?.x,x)
  f.dt = .1; pop.update(f)
  assert.equal(pop.person(p.id)?.x,x+55)
  bus.x = 100; bus.s = 500; f.target.x = 100; pop.update(f)
  assert.equal(pop.person(p.id)?.activity[1],'Getting off the bus')
  for (let i = 0; i < 45; i++) { f.time += f.dt; pop.update(f) }
  assert.equal(pop.person(p.id)?.activity[1],'Arrived at the stop')
  assert.equal(pop.person(p.id)?.name,p.name)
})
test('traffic brakes at a red crossing, waits, then moves on green',() => {
  const traffic = new Traffic(routes), f = frame(), signals = new Local<Zebra>()
  const drivers = traffic.update(f,signals)
  assert.ok(drivers.length)
  const lead = drivers.reduce((a,b) => a.x>b.x ? a : b)
  const q = {x:lead.x+25,z:0,y:0,a:Math.PI/2,half:5,id:1,signals:true,green:15,period:50,phase:2}
  signals.add(q)
  for (let i = 0; i < 80; i++) traffic.update(f,signals)
  assert.ok(lead.x < q.x-3 && lead.x > q.x-7)
  assert.equal(lead.speed,0)
  q.phase = 25
  for (let i = 0; i < 40; i++) traffic.update(f,signals)
  assert.ok(lead.x > q.x)
})
test('the overview finds a followable resident and mobile rain uses bounded, finite instance data',() => {
  const f = frame(), pop = new Population(routes,stops)
  f.dist = 4500; pop.update(f)
  const p = pop.person()!
  assert.ok(p.name); assert.equal(pop.group.visible,false)
  f.low = true; f.rain = 1; f.wind = 9; f.dist = 20; pop.update(f)
  assert.equal(pop.person(p.id)?.name,p.name)
  assert.equal(pop.group.visible,true)
  assert.ok(pop.group.children.length <= 8)
  for (const m of pop.group.children as THREE.InstancedMesh[]) {
    assert.ok(m.count <= m.instanceMatrix.count)
    assert.ok(m.instanceMatrix.array.subarray(0,m.count*16).every(Number.isFinite))
  }
})
