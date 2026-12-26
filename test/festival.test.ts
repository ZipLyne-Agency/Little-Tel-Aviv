import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { Festival } from '../src/festival.ts'
import type { WorldFrame } from '../src/world.ts'

function frame():WorldFrame {
  return {time:0,dt:0,hour:12,rain:0,night:0,wind:0,cloud:0,storm:false,target:new THREE.Vector3(),
    camera:new THREE.PerspectiveCamera(),dist:100,low:false,vehicles:new Map()}
}

test('preview is opt-in, frozen poses hold, and a reported jet moves in the supplied heading',()=>{
  const scene=new Festival(), f=frame()
  scene.update(f,undefined)
  assert.equal(scene.group.children.some(g=>g.visible),false)
  scene.update(f,'flight')
  assert.equal(scene.plane().call,'DEMO')
  const start=scene.plane()
  f.dt=1; scene.update(f,'flight')
  assert.ok(Math.abs(Math.hypot(scene.plane().x-start.x,scene.plane().z-start.z)-112)<.1)
  const jet={x:110,y:800,z:-700,speed:90,a:Math.PI/2,call:'TEST1'}
  scene.flights([jet])
  scene.update(f,'flight')
  assert.equal(scene.demo,false)
  assert.equal(scene.plane().z,-610)
  assert.equal(jet.z,-700)
  const held=scene.plane()
  f.dt=0; scene.update(f,'flight')
  assert.deepEqual(scene.plane(),held)
  scene.flights([{...jet,call:'TEST2'},jet])
  assert.equal(scene.plane().call,jet.call)
  f.dt=46; scene.update(f,'flight')
  assert.equal(scene.demo,true)
  scene.flights([{...jet,x:NaN},{...jet,y:-1},{...jet,z:30000}])
  assert.equal(scene.demo,true)
})

test('staged scenes have valid world transforms and switch without leaking visible objects',()=>{
  const scene=new Festival(),f=frame()
  const city=new THREE.Scene()
  city.matrixWorldAutoUpdate=false; city.add(scene.group)
  for(const [mode,x,z] of [['marathon',-2256,-725],['match',-2681.5,2021.7],['holiday',-2720,-725]] as const) {
    f.target.set(x,0,z); f.time=9.32
    scene.update(f,mode)
    const visible=scene.group.children.filter(g=>g.visible)
    assert.equal(visible.length,1)
    const layer=visible[0]
    assert.equal(layer.matrixWorld.elements[12],x)
    assert.equal(layer.matrixWorld.elements[14],z)
    let count=0
    layer.traverse(m=>{
      if(!(m instanceof THREE.InstancedMesh)) return
      assert.ok(m.count>0 && m.count<=m.instanceMatrix.count)
      assert.ok(m.instanceMatrix.array.every(Number.isFinite))
      count+=m.count
    })
    assert.ok(count>0)
    scene.update(f,undefined)
    assert.equal(layer.visible,false)
  }
})

test('sound is lazy, reuses a bounded graph and closes on disable',async t=>{
  let created=0, closed=0, sources=0
  const param={value:0,setTargetAtTime(value:number){assert.ok(Number.isFinite(value))}}
  class Node {
    gain=param; pan=param; frequency=param; Q=param
    connect(node:Node){return node}
    start(){sources++}
  }
  class Context {
    sampleRate=8000; currentTime=1; state='running'; destination=new Node()
    constructor(){created++}
    createBuffer(){return {duration:6,getChannelData:()=>new Float32Array(100)}}
    createBufferSource(){return new Node()}
    createGain(){return new Node()}
    createBiquadFilter(){return new Node()}
    createStereoPanner(){return new Node()}
    createOscillator(){return new Node()}
    createDynamicsCompressor(){return new Node()}
    async resume(){}
    async close(){closed++}
  }
  const prior=Object.getOwnPropertyDescriptor(globalThis,'AudioContext')
  Object.defineProperty(globalThis,'AudioContext',{configurable:true,value:Context})
  t.after(()=>{
    if(prior) Object.defineProperty(globalThis,'AudioContext',prior)
    else Reflect.deleteProperty(globalThis,'AudioContext')
  })
  const scene=new Festival()
  assert.equal(created,0)
  await scene.sound(true)
  const n=sources
  await scene.sound(true)
  scene.update(frame(),'flight')
  assert.equal(created,1); assert.ok(n>0); assert.equal(sources,n)
  await scene.sound(false); await scene.sound(false)
  assert.equal(closed,1)
})
