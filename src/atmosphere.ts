import * as THREE from 'three'
import type { City } from './city.ts'
import { weatherLight, type Sky } from './light.ts'
import { CLOSED_ONLY, finish } from './works.ts'
import type { WorldFrame } from './world.ts'

// A single repeating field, mipmapped so the far edges of the cloud deck stay soft.
function grain() {
  const pixels = new Uint8Array(256 * 256)
  let seed = 19
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    pixels[i] = seed >>> 24
  }
  const map = new THREE.DataTexture(pixels, 256, 256, THREE.RedFormat)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter
  map.generateMipmaps = true; map.needsUpdate = true
  return map
}

// Reconstruct the celestial sphere at infinity. Only uncovered pixels pass the ground depth test.
const domeVertex = `
uniform mat4 inverseLens;
varying vec3 ray;
void main(){
  ray = (vec4((inverseLens * vec4(position.xy, 1., 1.)).xyz, 0.) * viewMatrix).xyz;
  gl_Position = vec4(position.xy, 1., 1.);
}`
const domeFragment = finish(`
varying vec3 ray;
uniform vec3 solar, horizon;
uniform float night, cloud, drift, flash, bearing;
uniform sampler2D grain;
float noiseAt(vec2 p){ return texture2D(grain, p / 256.).r; }
float deck(vec2 p){
  mat2 r = mat2(1.67, 1.13, -1.13, 1.67);
  float a = noiseAt(p);
  p = r*p; a += 0.52*noiseAt(p);
  p = r*p; a += 0.25*noiseAt(p);
  return (a + 0.13*noiseAt(r*p)) / 1.9;
}
void main(){
  vec3 d = normalize(ray);
  float y = max(0.,d.y), air = smoothstep(0.,0.42,y);
  float facing = max(dot(d,solar),0.);
  float glow = pow(facing, 8.), dusk = 1.-smoothstep(0.01,0.30,abs(solar.y));
  vec3 top = mix(vec3(0.065,0.31,0.68), vec3(0.007,0.012,0.045),night);
  vec3 color = mix(horizon,top,pow(air,0.46));
  color += dusk * vec3(0.54,0.112,0.031) * glow * (1.-air);
  vec3 sunshine = mix(vec3(1.,0.94,0.75),vec3(1.,0.39,0.115),dusk);
  float disc = distance(d, solar), edge = max(0.00025, fwidth(disc));
  color += sunshine * (0.14*glow + 0.46*pow(facing,190.) + 1.2*exp(-disc*48.)
      + 4.5*(1.-smoothstep(0.011-edge,0.011+edge,disc))) * smoothstep(-0.024,0.025,solar.y);

  // Clouds and their sunlit rims move together on a plane above the city.
  vec2 p = (d.xz / (y+0.075) + cameraPosition.xz / 2200.) * 1.9 - vec2(drift,drift*0.27);
  float density = deck(p);
  float threshold = mix(0.82,0.16,cloud);
  float mask = smoothstep(threshold-0.08,threshold+0.1,density) * smoothstep(0.,0.12,cloud);
  float shade = smoothstep(threshold,threshold+0.32,density);
  vec3 pearl = mix(vec3(1.06,1.09,1.13),vec3(0.07,0.085,0.15),night);
  pearl = mix(pearl, sunshine * (1.1-0.6*night), dusk*(0.24+glow*0.73));
  vec3 underside = mix(vec3(0.31,0.39,0.5),vec3(0.022,0.035,0.073),night);
  vec3 clouds = mix(pearl,underside,shade*(0.51+0.49*cloud));
  clouds += sunshine * glow * (1.-shade) * (1.-night);
  color = mix(color,clouds,mask);
  if(flash>0.001) {
    vec2 axis = vec2(cos(bearing),sin(bearing));
    float x = dot(d.xz,vec2(-axis.y,axis.x));
    float front = max(0.,dot(d.xz,axis));
    float bolt = x + 0.09*y + 0.033*(noiseAt(vec2(y*47.,bearing))-0.5)
      + 0.009*(noiseAt(vec2(y*256.,bearing))-0.5);
    float line = min(abs(bolt),abs(bolt+max(0.,0.095-y)*0.48));
    color += flash*vec3(0.52,0.66,1.)*(0.12+pow(front,15.)+
      front*4.*exp(-line*750.)*(1.-smoothstep(0.09,0.19,y)));
  }
  gl_FragColor = vec4(mix(horizon,color,smoothstep(0.,0.032,y)),1.);
}`)

// A box moving with the eye, with drops anchored in world space as the camera pans.
const rainVertex = `
uniform float elapsed, travel, offsetM, sizeM, rain;
attribute vec4 seed;
varying vec2 local;
varying float alpha;
void main(){
  vec3 velocity = vec3(travel, -1., travel*0.27);
  vec3 center = cameraPosition - vec3(viewMatrix[0].z,viewMatrix[1].z,viewMatrix[2].z)*sizeM*0.47;
  vec3 delta = fract(seed.xyz + vec3(offsetM, -elapsed, offsetM*0.27)
    * (0.8+seed.w*0.4) / sizeM - center/sizeM + 0.5)-0.5;
  vec3 point = center+delta*sizeM;
  vec4 mv = viewMatrix*vec4(point,1.);
  vec3 fall = mat3(viewMatrix)*velocity;
  vec2 dir = fall.xy + fall.z*mv.xy/max(0.05,-mv.z);
  vec2 right = normalize(vec2(dir.y,-dir.x)+vec2(0.00001));
  mv.xy += position.y*dir*(0.17+seed.w*0.18) + position.x*right*max(0.009,-mv.z*0.00055);
  local = position.xy;
  alpha = rain*(0.16+seed.w*0.42)*smoothstep(0.,0.8,point.y)
    *(1.-smoothstep(0.37,0.50,max(max(abs(delta.x),abs(delta.y)),abs(delta.z))))
    *smoothstep(0.04,0.17,-mv.z/sizeM);
  gl_Position = projectionMatrix*mv;
}`
const rainFragment = finish(`
varying vec2 local;
varying float alpha;
uniform float night;
void main(){
  float strength = (1.-abs(local.x))*(1.-abs(local.y));
  gl_FragColor = vec4(mix(vec3(0.86,0.94,1.),vec3(0.42,0.57,0.8),night),alpha*strength);
}`)

function particles(count: number) {
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3))
  g.setIndex([0,1,2,0,2,3]); g.instanceCount = count
  return g
}

const sprayVertex = `
attribute vec4 tail;
attribute vec2 heading;
varying vec2 local;
varying float alpha;
void main(){
  local = position.xy; alpha = tail.w;
  vec2 p = tail.xz + heading*(local.y*2.7-1.8) + vec2(-heading.y,heading.x)*local.x*2.35;
  gl_Position = projectionMatrix*viewMatrix*vec4(p.x,tail.y+0.6-0.38*local.y,p.y,1.);
}`
const sprayFragment = finish(`
uniform sampler2D grain;
uniform float elapsed, night;
varying vec2 local;
varying float alpha;
void main(){
  float track = abs(local.x)-(0.56-0.12*local.y);
  float mist = texture2D(grain,vec2(local.x*0.024,local.y*0.037+elapsed*0.009)).r;
  gl_FragColor = vec4(vec3(0.82,0.9,1.)*(1.-0.63*night),
    alpha*exp(-track*track*29.)*(1.-local.y*local.y)*mist);
}`)

export class Atmosphere {
  readonly group = new THREE.Group()
  private readonly uniforms = {
    inverseLens: { value: new THREE.Matrix4() }, solar: { value: new THREE.Vector3() }, horizon: { value: new THREE.Color() },
    grain: { value: grain() }, night: { value: 0 }, cloud: { value: 0 }, rain: { value: 0 },
    drift: { value: 0 }, elapsed: { value: 0 }, travel: { value: 0 }, offsetM: { value: 0 }, sizeM: { value: 1 },
    flash: { value: 0 }, bearing: { value: 0 },
  }
  private readonly drops = particles(4608)
  private readonly wakes = particles(64)
  private readonly tail = new THREE.InstancedBufferAttribute(new Float32Array(64*4),4).setUsage(THREE.DynamicDrawUsage)
  private readonly heading = new THREE.InstancedBufferAttribute(new Float32Array(64*2),2).setUsage(THREE.DynamicDrawUsage)
  private readonly rain: THREE.Mesh
  private readonly spray: THREE.Mesh

  constructor() {
    const sky = new THREE.BufferGeometry()
    sky.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0],3))
    const seeds = new Float32Array(this.drops.instanceCount*4)
    let state = 537
    for (let i=0;i<seeds.length;i++) {
      state = (Math.imul(state,1664525)+1013904223) >>> 0
      seeds[i] = state / 4294967296
    }
    this.drops.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds,4))
    this.wakes.setAttribute('tail',this.tail); this.wakes.setAttribute('heading',this.heading)
    const add = (geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, order: number, transparent: boolean) => {
      const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader, fragmentShader, transparent, depthWrite: false,
        ...(transparent ? CLOSED_ONLY : {}) })
      const mesh = new THREE.Mesh(geometry,mat)
      mesh.frustumCulled = false; mesh.renderOrder = order; mesh.matrixAutoUpdate = false
      this.group.add(mesh); return mesh
    }
    add(sky,domeVertex,domeFragment,14,false)
    this.rain = add(this.drops,rainVertex,rainFragment,17,true)
    this.spray = add(this.wakes,sprayVertex,sprayFragment,14,true)
    this.rain.visible = this.spray.visible = false
  }

  update(f: WorldFrame, sky: Sky, city: City) {
    const u = this.uniforms, t = f.time
    u.inverseLens.value.copy(f.camera.projectionMatrixInverse)
    u.solar.value.copy(sky.daylight?.solar ?? sky.dir)
    u.night.value = f.night; u.cloud.value = Math.max(f.cloud,f.rain)
    const phase = t%13 - 2.2 - 1.7*Math.sin(Math.floor(t/13)*17)
    u.flash.value = f.storm && f.dt > 0 ? Math.exp(-phase*phase*32) : 0
    u.bearing.value = Math.floor(t/13)*2.4
    weatherLight(sky,u.cloud.value,f.rain,u.flash.value,u.horizon.value)
    const scene = this.group.parent
    if (scene instanceof THREE.Scene && scene.fog) {
      scene.fog.color.copy(sky.haze)
      if(scene.fog instanceof THREE.Fog){
        const mist=Math.min(1,f.rain*.8+(f.haze??0)*.7)
        scene.fog.near=THREE.MathUtils.lerp(scene.fog.near,Math.max(22,f.dist*.6),mist)
        scene.fog.far=THREE.MathUtils.lerp(scene.fog.far,Math.max(420,f.dist*2.7),mist)
      }
    }
    city.setWeather(f.rain,u.solar.value,u.cloud.value,f.hour)
    u.drift.value += f.dt*f.wind*0.001
    u.elapsed.value = t*13
    u.travel.value = Math.min(0.85,f.wind*0.045)
    u.offsetM.value += 13*f.dt*u.travel.value
    u.sizeM.value = Math.min(185,Math.max(28,f.dist*0.83))
    u.rain.value = Math.sqrt(f.rain)*(1-THREE.MathUtils.smoothstep(f.dist,600,2200))
    this.rain.visible = u.rain.value > 0.001
    this.drops.instanceCount = f.low ? (f.storm?3072:1536) : 4608
    this.spray.visible = false
    if (!this.rain.visible || f.dist >= 400) return
    let n = 0
    for (const v of f.vehicles.values()) {
      if (v.route.rail || v.body.length !== 6 || v.speed < 1 || v.alpha <= 0 || v.body[4] < -0.3) continue
      const [x,,z,tx,y,tz] = v.body
      const dist = Math.hypot(tx-f.camera.position.x,tz-f.camera.position.z,y-f.camera.position.y)
      if (dist >= 400) continue
      const len = Math.max(1,Math.hypot(x-tx,z-tz))
      this.heading.setXY(n,(x-tx)/len,(z-tz)/len)
      this.tail.setXYZW(n++,tx,y,tz,v.alpha*f.rain*Math.min(0.85,v.speed*0.065)*(1-THREE.MathUtils.smoothstep(dist,160,400)))
      if (n === this.tail.count) break
    }
    this.spray.visible = n > 0; this.wakes.instanceCount = n
    if (n) this.tail.needsUpdate = this.heading.needsUpdate = true
  }
}
