import * as THREE from 'three'
import type { Route, RawStop } from './shared/routes.ts'
import type { WorldFrame } from './world.ts'
import { Fittings, panel, person } from './transit-props.ts'

const point = () => ({ x: 0, y: 0, z: 0, a: 0 })
const steel = 0x586470, dark = 0x192633, amber = 0xffc04e
const stationColors = [0x007b81, 0x386391, 0xbc6444, 0x835075, 0x347461]

/** A local frame along the actual track, including the dip under the Ayalon. */
function frame(route: Route, s: number, half = 2) {
  const p = point(), q = point()
  route.line.sample(s - half, p)
  route.line.sample(s + half, q)
  const dx = q.x - p.x, dz = q.z - p.z
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -Math.atan2(dz, dx), Math.atan2(q.y - p.y, Math.hypot(dx, dz)), 'YZX'))
    .setPosition((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2)
}

const arabic: Record<string,string> = {
  'Allenby':'ألِنبي','Carlebach':'كارليباخ','Yehudit':'يهوديت',"Sha'ul HaMelekh":'شاؤول هميلخ',
  'Arlozorov':'أرلوزوروف','Abba Hillel':'أبا هيلل','Bialik':'بياليك','Ben Gurion':'بن غوريون',
  'Aharonovich':'أهارونوفيتش','Aharonovitz':'أهارونوفيتش','Em HaMoshavot':'إم همُوشافوت',
}
function nameplate(stop: RawStop) {
  const { mesh, ctx, texture } = panel(4, 0.83, 1024, 212)
  if (ctx && texture) {
    ctx.fillStyle = '#142234'; ctx.fillRect(0, 0, 1024, 212)
    ctx.fillStyle = '#dc2845'; ctx.fillRect(0, 0, 24, 212)
    ctx.fillStyle = '#fff9ea'; ctx.textAlign = 'right'; ctx.direction = 'rtl'
    ctx.font = 'bold 90px sans-serif'; ctx.fillText(stop[1], 980, 92, 484)
    ctx.font='bold 72px sans-serif';ctx.fillText(arabic[stop[2]]??'القطار الخفيف',463,92,398)
    ctx.direction = 'ltr'; ctx.textAlign = 'left'; ctx.font = 'bold 64px sans-serif'
    ctx.fillText(stop[2], 58, 178, 920)
    texture.needsUpdate = true
  }
  return mesh
}

function platform(route: Route, s: number, stop: RawStop, seed: number) {
  const group = new THREE.Group(), b = new Fittings(), roof = new Fittings(), sign = nameplate(stop)
  group.name = 'Platform ' + stop[2]
  const accent = stationColors[seed % stationColors.length]
  // The street cutaway already supplies the slab at +0.95 m and the yellow platform edge.
  for (let j = 0; j < 20; j++) {
    const at = s + 2 - 4 * j
    b.base.copy(frame(route, at)); roof.base.copy(b.base)
    b.box(j % 2 ? 0xcbcfcb : 0xd6d9d4, 0, 2.8, 5.84, 4.13, 4.1, 0.22)
    b.box(accent, 0, 2.65, 5.7, 4.13, 0.84, 0.09)
    // A complete floor also serves the interior view with the surface hidden.
    b.box(0xa3a6a5,0,.84,3.66,4.12,.16,4.23)
    b.box(0x222b37,0,2,-3.1,4.2,5.6,.21)
    if(j===7||j===15){
      b.box(steel,0,2.24,5.36,2.72,2.65,.41)
      for(const side of [-1,1]) b.box(0xbec7ce,side*.49,2.12,5.14,.955,2.35,.07)
      b.lamp(0xa6ffcd,0,3.42,5.115,.48,.15,.07)
    }
    b.box(steel, 0, 1.1, 5.68, 4.1, 0.32, 0.11)
    b.box(dark, 0, 0.91, 1.54, 4.12, 0.085, 0.06)
    b.lamp(amber, 0, 0.865, 1.505, 3.89, 0.042, 0.022)
    for (const z of [2.35, 5.32]) {
      b.box(steel, 0, 4.36, z, 4.1, 0.12, 0.23)
      b.lamp(0xfff5cf, 0, 4.28, z, 3.86, 0.05, 0.15)
    }
    const stairwell = [19, 55].some(offset => Math.abs(at - (s - offset + 3)) < 4)
    const span = stairwell ? 6.89 : 9.29, center = -3.215 + span / 2
    roof.box(0x434e58, 0, 4.76, center, 4.35, 0.18, span)
    roof.box(steel, 0, 4.58, center, 0.17, 0.2, span)
    if (stairwell) roof.box(0x344052, 0, 6.27, 4.86, 4.35, 0.15, 2.45)
    if (j % 3 === 1) {
      b.rod(0xe2dfd4, 0.45, 0, 0.93, 3.43, 0, 4.55, 3.43)
      b.rod(accent, 0.46, 0, 1.89, 3.43, 0, 2.62, 3.43)
      b.rod(steel, 0.48, 0, 0.94, 3.43, 0, 1.17, 3.43)
    }
    if (j % 5 === 1) {
      const board = sign.clone()
      board.position.set(0, 2.66, 5.64); board.rotation.y = Math.PI
      board.applyMatrix4(b.base); group.add(board)
    }
    if (j === 2 || j === 9 || j === 18) {
      b.box(steel, 0, 1.39, 4.44, 2.38, 0.1, 0.53)
      for (const x of [-0.9, 0.9]) b.box(dark, x, 1.17, 4.44, 0.09, 0.45, 0.35)
      for (const x of [-0.8, 0, 0.8]) b.box(accent, x, 1.66, 4.68, 0.76, 0.52, 0.09)
    }
    if (j % 4 !== 0) {
      const pose = b.base.clone()
      b.base.multiply(new THREE.Matrix4().makeTranslation((j % 3 - 1) * 1.1, 0.96, 2.31 + 0.2 * (j % 3)))
        .multiply(new THREE.Matrix4().makeRotationY(1.3 + 0.35 * Math.sin(j)))
      person(b, seed + j)
      b.base.copy(pose)
    }
  }

  // Both flights end at a mezzanine under the street. The combs move in opposite directions.
  const steps: THREE.Group[] = []
  for (const [idx, offset] of [19, 55].entries()) {
    const flight = new THREE.Group(), side = new Fittings(), treads = new Fittings()
    flight.name = 'Escalator'
    flight.applyMatrix4(frame(route, s - offset, 4))
    for (const z of [3.87, 5.25]) {
      side.box(0x8397a0, 0, 2.93, z, 8.95, 0.91, 0.12, Math.atan(0.5))
      side.rod(dark, 0.089, -4, 1.47, z, 4, 5.47, z)
      side.rod(0xffda7a, 0.042, -4, 1.38, z - 0.068, 4, 5.38, z - 0.068)
    }
    side.box(dark, 0, 2.68, 4.56, 8.97, 0.5, 1.28, Math.atan(0.5))
    side.box(steel, 4.98, 4.9, 4.56, 2.1, 0.14, 1.56)
    for (let i = 0; i < 20; i++) {
      treads.box(0xa4adb2, -4 + i * 0.4, 0.87 + i * 0.2, 4.56, 0.402, 0.21, 1.27)
      treads.box(amber, -4.18 + i * 0.4, 0.98 + i * 0.2, 4.56, 0.038, 0.016, 1.27)
    }
    steps[idx] = treads.build('Moving steps')
    flight.add(side.build('Balustrade'), steps[idx]); group.add(flight)
  }
  const rider = new Fittings()
  person(rider, seed + 2)
  const walker = rider.build('Walking passenger')
  const ceiling = roof.build('Station ceiling')
  group.add(b.build('Platform furniture'), walker, ceiling)
  group.updateMatrixWorld(true)
  return { group, animate(time: number, inside: boolean) {
    ceiling.visible = inside
    const cycle = time * 1.5 % 1
    steps.forEach((step, i) => {
      const d = 0.4 * (i ? cycle : 1 - cycle)
      step.position.set(d, d * 0.5, 0); step.updateMatrixWorld()
    })
    const t = time * 0.16 + seed, at = s - 32 + Math.sin(t) * 10
    walker.matrixAutoUpdate = false
    walker.matrix.copy(frame(route, at)).multiply(new THREE.Matrix4().makeTranslation(0, 0.96 + 0.019 * Math.sin(time * 11), 3.01))
      .multiply(new THREE.Matrix4().makeRotationY(Math.PI * (1 - Math.tanh(8 * Math.cos(t))) / 2))
    walker.updateMatrixWorld(true)
  } }
}

function tunnel(route: Route, center: number, halls: number[]) {
  const b = new Fittings(), p = point()
  for (let s = center - 104; s < center + 324; s += 4) {
    route.line.sample(s, p)
    if (p.y > -4.2 || !route.under.some(([start, end]) => s >= start && s <= end)) continue
    b.base.copy(frame(route, s))
    const hall = halls.some(stop => s > stop - 76 && s < stop + 5)
    b.box(0x252d36, 0, -0.115, 0, 4.28, 0.15, 3.08)
    for (const z of [-0.72, 0.72]) {
      b.box(0x8799a6, 0, 0.024, z, 4.1, 0.074, 0.099)
      for (const x of [-1.5, -0.5, 0.5, 1.5]) b.box(0x464a4e, x, -0.009, z, 0.24, 0.045, 1.42)
    }
    b.rod(0xbc9775, 0.033, -2.05, 4.08, 0, 2.05, 4.08, 0)
    if (hall) continue
    b.box(0x222c37, 0, 4.37, 0, 4.38, 0.16, 6.35)
    for (const side of [-1, 1]) {
      const z = side * 2.91
      b.box(s % 12 ? 0x37424d : 0x475665, 0, 2.05, z, 4.45, 4.66, 0.22)
      b.box(0x283341, 0, 2.2, z * 0.947, 0.14, 4.42, 0.18)
      b.box(0x566471, 0, 3.89, z * 0.89, 4.31, 0.94, 0.21, 0, side * -0.76)
      for (const y of [0.61, 0.81, 1.01]) b.box(0x161e28, 0, y, z * 0.918, 4.2, 0.09, 0.095)
      b.box(0x707c85, 0, 1.27, z * 0.919, 4.22, 0.06, 0.09)
      if(side===1 && s%64===0) {
        b.box(0x101821,0,2.18,2.42,.24,.9,.38)
        b.lamp(0x4effaf,-.14,2.39,2.42,.06,.22,.22)
        b.lamp(0x42acff,-.14,1.95,2.42,.06,.12,.23)
      }
      if (s % 12 === 0) {
        b.lamp(0xfff4dc, 0, 3.08, z * 0.912, 2.76, 0.13, 0.12)
        b.lamp(0xa3e4ff, 0, 0.37, z * 0.918, 0.32, 0.067, 0.07)
      }
    }
  }
  return b.build('Tunnel lining')
}

type Hall = { route: Route; s: number; stop: RawStop; x: number; z: number; model?: ReturnType<typeof platform> }

/** Keep cutaway stations visible from the street. Only build a tunnel roof for the train being ridden. */
export class Underground {
  readonly group = new THREE.Group()
  private readonly halls: Hall[] = []
  private readonly byRoute = new Map<Route, number[]>()
  private lining?: { route: Route; center: number; mesh: THREE.Group }
  constructor(routes: Map<number, Route>, stops: RawStop[]) {
    const p = point()
    for (const route of routes.values()) if (route.rail && route.agency!==2) {
      const positions: number[] = []
      this.byRoute.set(route, positions)
      for (const { s, stop } of route.stops) {
        route.line.sample(s - 36, p)
        if (p.y > -4.2) continue
        positions.push(s)
        if (stops[stop][2] === 'Elifelet' || this.halls.some(h => Math.hypot(p.x - h.x, p.z - h.z) < 2)) continue
        this.halls.push({ route, s, stop: stops[stop], x: p.x, z: p.z })
      }
    }
  }
  get stations(){return this.halls}
  visit(f:WorldFrame,index:number,phase:number){
    const h=this.halls[index]
    if(!h)return
    // Descend alongside the moving steps, then look along the active track.
    const t=THREE.MathUtils.smootherstep(phase,0,1)
    const origin=frame(h.route,h.s-19,4)
    const eye=new THREE.Vector3(3.7-t*9.4,6.33-3.82*t,4.56-t*2.65).applyMatrix4(origin)
    const look=new THREE.Vector3(-8-15*t,1.78,4.4-t*5.8).applyMatrix4(origin)
    f.target.copy(look); f.camera.position.copy(eye);f.camera.lookAt(look)
    f.camera.fov=76;f.camera.near=.06;f.dist=70
    this.update(f,h.route,h.s-23)
  }
  update(f: WorldFrame, route?: Route, s = 0) {
    const inside = !!route?.rail && route.agency!==2
    for (const [i, hall] of this.halls.entries()) {
      const close = f.dist < 800 && Math.hypot(f.target.x - hall.x, f.target.z - hall.z) < (inside ? 344 : f.dist * 1.25 + 125)
      if (close && !hall.model) {
        hall.model = platform(hall.route, hall.s, hall.stop, i)
        this.group.add(hall.model.group)
      }
      if (!hall.model) continue
      hall.model.group.visible = close
      if (close) hall.model.animate(f.time, inside)
    }
    const visible = inside && route.under.some(([start, end]) => s >= start - 310 && s <= end + 65)
    if (visible && route) {
      const center = Math.floor(s / 80) * 80
      if (this.lining?.route !== route || this.lining.center !== center) {
        if (this.lining) {
          this.lining.mesh.removeFromParent()
          for (const m of this.lining.mesh.children) if (m instanceof THREE.InstancedMesh) m.dispose()
        }
        const mesh = tunnel(route, center, this.byRoute.get(route) ?? [])
        this.group.add(mesh); mesh.updateMatrixWorld(true)
        this.lining = { route, center, mesh }
      }
    }
    if (this.lining) this.lining.mesh.visible = visible
  }
}
