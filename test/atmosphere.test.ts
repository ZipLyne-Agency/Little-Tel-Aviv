import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { Atmosphere } from '../src/atmosphere.ts'
import type { City } from '../src/city.ts'
import { applyLight, weatherLight, type Sky } from '../src/light.ts'
import type { Vehicle } from '../src/live.ts'
import type { WorldFrame } from '../src/world.ts'

function lights() {
  const sky: Sky = { night: 0, dir: new THREE.Vector3(), haze: new THREE.Color() }
  const sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight()
  applyLight(Date.UTC(2026, 5, 21, 10), sun, hemi, sky)
  return { sky, sun, hemi }
}

test('sunset crosses the horizon without snapping the shadows to their night direction', () => {
  const { sky, sun, hemi } = lights()
  const previous = new THREE.Vector3()
  let crossed = false
  for (let m = 0; m <= 240; m++) {
    applyLight(Date.UTC(2026, 5, 21, 15, m), sun, hemi, sky)
    if (m) assert.ok(previous.angleTo(sky.dir) < 0.07)
    if (sky.daylight!.solar.y < 0) crossed = true
    assert.ok(sky.dir.y > 0)
    previous.copy(sky.dir)
  }
  assert.ok(crossed)
  assert.equal(sky.night, 1)
})

test('storm and lightning cannot compound or permanently dim daylight in either render path', () => {
  for (const direct of [true, false]) {
    const { sky, sun, hemi } = lights()
    const raw = sky.haze.clone(), horizon = new THREE.Color()
    if (direct) sky.haze.addScalar(-0.04)
    const clear = sky.haze.clone(), light = sun.intensity, ambient = hemi.intensity
    weatherLight(sky, 1, 1, 1, horizon)
    assert.ok(hemi.intensity > ambient)
    const storm = sun.intensity
    assert.ok(storm < light)
    for (let i = 0; i < 60; i++) weatherLight(sky, 1, 1, 0, horizon)
    assert.equal(sun.intensity, storm)
    weatherLight(sky, 0, 0, 0, horizon)
    assert.equal(sun.intensity, light)
    assert.equal(hemi.intensity, ambient)
    assert.ok(horizon.equals(raw) && sky.haze.equals(clear))
  }
})

test('rain and spray leave the tunnel cutaway clear and disappear when dry', () => {
  const { sky } = lights(), layer = new Atmosphere(), scene = new THREE.Scene()
  scene.matrixWorldAutoUpdate = false
  scene.add(layer.group)
  const bus = { body: [6,0,0,-6,0,0], speed: 10, alpha: 1, route: { rail: false } } as Vehicle
  const f: WorldFrame = { camera: new THREE.PerspectiveCamera(), target: new THREE.Vector3(), low: false,
    dist: 70, dt: 0, hour: 12, time: 2.2, rain: 1, cloud: 1, wind: 5, night: 0, storm: true, vehicles: new Map([['bus', bus]]) }
  const city = { setWeather: (() => {}) as City['setWeather'] } as City
  layer.update(f, sky, city)
  const [dome, drops, spray] = layer.group.children as THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>[]
  assert.equal(dome.material.uniforms.flash.value, 0)
  for (const mesh of [drops, spray]) {
    assert.ok(mesh.visible && mesh.material.stencilWrite && !mesh.material.depthWrite)
    assert.equal(mesh.material.stencilRef, 1)
    assert.equal(mesh.material.stencilFunc, THREE.NotEqualStencilFunc)
  }
  const full = drops.geometry.instanceCount
  f.low = true; bus.speed = 0
  layer.update(f, sky, city)
  assert.ok(drops.geometry.instanceCount < full)
  assert.ok(!spray.visible)
  f.rain = 0; f.storm = false
  layer.update(f, sky, city)
  assert.ok(!drops.visible && !spray.visible)
})
