import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as THREE from 'three'
import { Coast } from '../src/coast.ts'
import { shore } from '../src/coast-water.ts'
import type { WorldFrame } from '../src/world.ts'

function opening(): WorldFrame {
  const camera = new THREE.PerspectiveCamera(32, 16/9, 1, 20000)
  const target = new THREE.Vector3(-2290,0,-980)
  camera.position.set(-2326,24,-918)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  return { camera, target, time:0, dt:1/60, hour:12, cloud:.24, night:0, rain:0, storm:false,
    wind:5, dist:76, low:true, vehicles:new Map() }
}

test('the opening animates on the shared clock with automatic scene updates off', () => {
  const coast = new Coast(), f = opening(), scene = new THREE.Scene()
  scene.matrixWorldAutoUpdate = false
  scene.add(coast.group)
  coast.update(f)
  const people = coast.group.getObjectByName('Bathers') as THREE.InstancedMesh
  const sea = coast.group.getObjectByName('Surf') as THREE.Mesh<THREE.BufferGeometry,THREE.ShaderMaterial>
  const boat = coast.group.children.find(m=>m.name==='Yacht' && m.visible)!
  assert.ok(people.visible && people.count>0 && people.count<1000)
  assert.ok(boat.matrixWorld.elements[12] < -2000)
  const started = boat.matrixWorld.clone(), poses = people.instanceMatrix.array.slice(0,people.count*16)
  f.time = 1.7
  coast.update(f)
  assert.ok(!started.equals(boat.matrixWorld))
  assert.notDeepEqual(poses,people.instanceMatrix.array.slice(0,people.count*16))
  assert.equal(sea.material.uniforms.clock.value,f.time)
  const paused = boat.matrixWorld.clone(), frozen = people.instanceMatrix.array.slice(0,people.count*16)
  f.dt = 0
  coast.update(f)
  assert.ok(paused.equals(boat.matrixWorld))
  assert.deepEqual(frozen,people.instanceMatrix.array.slice(0,people.count*16))
  f.storm = true
  coast.update(f)
  assert.equal(people.count,0)
  f.camera.position.set(400,450,100)
  f.camera.updateMatrixWorld()
  coast.update(f)
  assert.equal(coast.group.children.filter(m=>m.visible && m.name!=='Surf').length,0)
})

// Query the actual packed ground, independent of the ribbon used by the renderer.
function contains(layer:'water'|'sand') {
  const meta = JSON.parse(readFileSync(new URL('../public/data/city.json',import.meta.url),'utf8'))
  const data = readFileSync(new URL('../public/data/ground.bin',import.meta.url))
  const faces: THREE.Triangle[] = []
  for (const [x,z,n,count,offset] of meta.ground[layer]) {
    if (x>0 || Math.abs(z)>4500) continue
    const points = Array.from({length:n},(_,i)=>new THREE.Vector3(x+data.readInt16LE(offset+i*4)/10,0,z+data.readInt16LE(offset+i*4+2)/10))
    const point = (i:number)=>points[data.readUInt32LE(offset+4*(n+i))]
    for (let i=0;i<count;i+=3) {
      const a=point(i), b=point(i+1), c=point(i+2)
      if (Math.min(a.x,b.x,c.x)<-1700) faces.push(new THREE.Triangle(a,b,c))
    }
  }
  const p = new THREE.Vector3()
  return (x:number,z:number) => {
    p.set(x,0,z)
    return faces.some(({a,b,c})=>z>=Math.min(a.z,b.z,c.z) && z<=Math.max(a.z,b.z,c.z) && THREE.Triangle.containsPoint(p,a,b,c))
  }
}

test('beach furniture touches mapped sand and the moorings stay offshore through a complete swing', () => {
  const sand = contains('sand'), water = contains('water'), coast = new Coast(), f = opening()
  for (const z of [-2533,-2172,-1468,-1286,-1114,-989,-911,-751,-619,-505,-286,-182,-27,997,1102,1360]) {
    const x = shore(z)
    assert.ok(water(x-2,z) && sand(x+2,z), 'waterline at '+z)
    f.camera.position.set(x,70,z+5)
    f.camera.lookAt(x,0,z)
    f.camera.updateMatrixWorld()
    for (let step=0;step<12;step++) {
      f.time = step*8
      coast.update(f)
      for (const boat of coast.group.children) {
        if (boat.name!=='Yacht' || !boat.visible) continue
        const {x,z} = boat.position
        assert.ok(water(x+7,z) && water(x,z+7) && water(x,z-7), 'moorings at '+z)
      }
    }
  }
  const beaches = coast.group.children.filter(o=>o.name==='Beach') as THREE.Mesh[]
  assert.equal(beaches.length,16)
  for (const beach of beaches) {
    const p = beach.geometry.attributes.position
    for (let i=0;i<p.count;i++) {
      if (p.getY(i)>.08) continue
      const x = p.getX(i), z = p.getZ(i)
      assert.ok(sand(x,z), 'furniture off sand at '+x+', '+z)
    }
  }
})
