import * as THREE from 'three'
import type { WorldFrame } from './world.ts'
import { cloth, coral, court, lemon, Model, navy, palm, parasol, tower, yacht } from './coast-models.ts'
import { shore, surf } from './coast-water.ts'
import { Bathers } from './coast-people.ts'

// Clear pockets along the mapped sand, in metres. The bays narrow and turn
// sharply near the groynes, so measure each umbrella row at its own latitude.
const sites = [
  // z, usable width, lookout
  [-2533, 39, true], [-2172, 17, false], [-1468, 51, true], [-1286, 62, true],
  [-1114, 34, false], [-989, 79, true], [-911, 73, false], [-751, 53, true],
  [-619, 54, false], [-505, 68, true], [-286, 55, true], [-182, 58, false],
  [-27, 39, true], [997, 33, false], [1102, 28, false], [1360, 18, false],
] as const
// Footprints in the buildings layer that extend onto the active beach.
const huts = [
  [-1858,-2581,-1848,-2571], [-1836,-2580,-1829,-2571], [-1796,-2510,-1781,-2487],
  [-2221,-1135,-2210,-1125],
  [-2218,-1082,-2209,-1066], [-2508,-158,-2498,-149], [-2537,12,-2528,21],
  [-2924,1036,-2895,1063], [-2854,948,-2826,981],
]
function clear(x:number,z:number) {
  return !huts.some(([a,b,c,d])=>x>a-3 && x<c+3 && z>b-3 && z<d+3)
}

function furnishings(id:number, mat:THREE.Material) {
  const [z,width,lookout] = sites[id], x = shore(z)
  const m = new Model()
  let seed = id+195
  const rnd = () => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  if (lookout) tower(m,x+26,z)
  if (width>=53) court(m,x+44,z)
  for (let row=0;row<5;row++) {
    const setback = 15+row*9
    if (setback>width-1) break
    const hue = Math.floor(rnd()*cloth.length)
    for (let k=-5;k<=5;k++) {
      const dz = k*6.8 + 1.7*rnd(), at = z+dz
      const px = shore(at)+setback+2.2*rnd()-1.1
      if (Math.abs(dz)<12 && (row===0 || (lookout && Math.abs(px-x-26)<10) || (width>=53 && Math.abs(px-x-44)<9))) continue
      if (!clear(px,at) || rnd()<.29) continue
      const c = rnd()<.63 ? cloth[hue] : cloth[Math.floor(rnd()*cloth.length)]
      parasol(m,px,at,c,1.35+.4*rnd(),rnd()*.59-.17,row>0 && rnd()<.72)
    }
  }
  if (width>=34) {
    for (const dz of [-29,-23,20,28]) {
      const at = z+dz, px = shore(at)+width+2
      if (clear(px,at)) palm(m,px,at,5.7+2.9*rnd(),rnd()*6.28)
    }
  }
  const mesh = m.build(mat)
  mesh.name = 'Beach'
  return mesh
}

// Moorings and short reaches in open water. Each hull rocks about its own
// waterline. A small swing around the mooring avoids reversals and teleports.
const fleet = [
  [-2040,-2528,.98,coral],[-2274,-1467,1.27,navy],[-2399,-1210,.85,lemon],
  [-2321,-1048,.81,navy],[-2346,-949,1.05,coral],[-2505,-881,1.19,lemon],
  [-2420,-743,.83,coral],[-2630,-473,1.23,navy],[-2594,-228,.88,lemon],
  [-2786,-36,1.34,coral],[-3090,1002,1.08,navy],[-3277,1370,.92,coral],
]

export class Coast {
  readonly group = new THREE.Group()
  private readonly water = surf()
  private readonly people = new Bathers()
  private readonly paint = new THREE.MeshLambertMaterial({ vertexColors:true, side:THREE.DoubleSide })
  private readonly breeze={value:0}
  private readonly clock={value:0}
  private readonly sandPaint=this.paint.clone()
  private readonly boats = fleet.map(([,,scale,c]) => {
    const boat = yacht(c).build(this.paint)
    boat.name = 'Yacht'
    boat.scale.setScalar(scale)
    return boat
  })
  private readonly beaches: (THREE.Mesh | undefined)[] = []
  private readonly lens = new THREE.Matrix4()
  private readonly frustum = new THREE.Frustum()
  private readonly bounds = new THREE.Sphere()

  constructor() {
    this.group.name = 'Mediterranean'
    this.sandPaint.onBeforeCompile=s=>{
      s.uniforms.breeze=this.breeze;s.uniforms.clock=this.clock
      s.vertexShader='uniform float breeze, clock;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
        float gust=sin(clock*2.1+position.z*.13)+.28*sin(clock*5.+position.x);
        float leaf=step(color.r,color.g*.84)*smoothstep(3.,6.,position.y);
        float flag=step(.67,color.r)*step(color.g,.16)*step(7.8,position.y);
        transformed.x+=leaf*(.2+.75*breeze)*(.55+.45*gust);
        transformed.z+=flag*(.07+.21*breeze)*sin(clock*5.+position.x*2.);
      `)
    }
    this.water.mesh.name = 'Surf'
    this.people.mesh.name = 'Bathers'
    this.group.add(this.water.mesh,this.people.mesh,...this.boats)
    this.group.updateMatrixWorld(true)
  }

  update(f:WorldFrame):void {
    const { camera, time, rain, night, low } = f
    const eye = camera.position, u = this.water.uniforms
    this.clock.value=u.clock.value = time
    this.breeze.value=Math.min(1,f.wind/12)
    u.night.value = night
    u.breeze.value = Math.min(1,Math.max(0,f.wind)/12)
    u.weather.value = Math.max(rain,.49*(f.cloud ?? 0))
    const nearWater = eye.y<240 && Math.abs(eye.x+2700+.35*eye.z)<640
    this.water.mesh.visible = eye.y<5600
    this.water.mesh.geometry = !low && nearWater ? this.water.waves : this.water.flat
    this.paint.color.setScalar(1-.46*night-.19*rain)
    this.sandPaint.color.copy(this.paint.color)
    this.frustum.setFromProjectionMatrix(this.lens.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    this.people.mesh.count = 0
    for (let id=0;id<sites.length;id++) {
      const [z,width] = sites[id], x = shore(z)
      const distance = Math.hypot(eye.x-x-width*.5,eye.y,eye.z-z)
      this.bounds.center.set(x+width*.5,3,z)
      this.bounds.radius = 92
      const show = distance<(low ? 390 : 760) && this.frustum.intersectsSphere(this.bounds)
      let beach = this.beaches[id]
      if (show && !beach) {
        beach = this.beaches[id] = furnishings(id,this.sandPaint)
        this.group.add(beach)
        beach.updateMatrixWorld(true)
      }
      if (beach) beach.visible = show
      if (show && distance<(low ? 220 : 285) && rain<.78 && !f.storm && (f.hour>=5 && f.hour<22)) {
        this.people.beach(z,id,width>=53,time,low)
      }
    }
    this.people.upload()
    for (let i=0;i<this.boats.length;i++) {
      const boat = this.boats[i], [x,z] = fleet[i]
      boat.visible = Math.hypot(eye.x-x,eye.y,eye.z-z)<(low ? 680 : 1450)
      if (!boat.visible) continue
      const a = time*.066+i*2.15, swell = time*1.43+i, rough = 1+u.breeze.value
      boat.position.set(x+Math.cos(a)*4,.055+.072*Math.sin(swell)*rough,z+6*Math.sin(a))
      boat.rotation.set(.041*Math.sin(swell)*rough,.65+2.1*i+.35*Math.sin(a),.057*Math.cos(swell*1.21)*rough,'YXZ')
      boat.updateMatrixWorld(true)
    }
  }
}
