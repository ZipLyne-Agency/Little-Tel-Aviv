import * as THREE from 'three'
import type { Vehicle } from './live.ts'
import type { RawStop, Route } from './shared/routes.ts'
import type { WorldFrame } from './world.ts'
import { Fittings, panel, person } from './transit-props.ts'
import { Underground } from './underground.ts'

type Mode = 'driver' | 'passenger'
const black = 0x111b26, graphite = 0x263342, aluminum = 0xa6b2bb, ivory = 0xe2e4dc, yellow = 0xffbd3f
const lamp = 0xfff7dc, teal = 0x49e4cb
const spot = () => ({ x: 0, y: 0, z: 0, a: 0 })
const p = spot(), q = spot(), aim = new THREE.Vector3()

/** Local origin is the nose in the cab and the door threshold in the saloon. */
function place(group: THREE.Group, v: Vehicle, mode: Mode) {
  const { rail, line } = v.route, s = v.s - v.lag
  const offset = rail ? (mode === 'driver' ? 0 : -8.625) : (mode === 'driver' ? 6 : -1.15)
  const at = rail ? s + offset : s
  line.sample(at - (rail ? 2.8 : 3.1), p)
  line.sample(at + (rail ? 2.8 : 3.4), q)
  const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz)
  group.rotation.set(0, -(d > 0.2 ? Math.atan2(dz, dx) : v.a), Math.atan2(q.y - p.y, d || 1), 'YZX')
  if (rail) {
    line.sample(at, p)
    group.position.set(p.x, p.y, p.z)
  } else {
    group.position.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2)
    group.translateX(offset); group.translateZ(-v.side)
  }
  group.translateY(rail ? 0.95 : 0.37)
}

function glazing(width: number, height: number, front: boolean) {
  const uniforms = { rain: { value: 0 }, clock: { value: 0 }, sweep: { value: 0 }, wind: { value: 0 } }
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms,
    vertexShader: 'varying vec2 pane; void main(){ pane = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      varying vec2 pane;
      uniform float rain, clock, sweep, wind;
      void main() {
        vec2 uv = pane;
        float glint = pow(max(0., sin(uv.x*15. + uv.y*5.)), 24.);
        float alpha = 0.024 + 0.028*glint + 0.055*smoothstep(0.72,1.,uv.y);
        float drop = 0.;
        if (rain > 0.001) {
          vec2 grid = uv * vec2(${width * 27}, ${height * 21});
          grid.x += wind * uv.y * 0.05;
          float col = fract(sin(floor(grid.x)*74.37)*132.7);
          grid.y += clock * (0.28 + 2.2*col*col);
          float seed = fract(sin(dot(floor(grid),vec2(14.17,91.41)))*4213.01);
          vec2 pt = fract(grid)-vec2(0.2+0.58*seed,0.5);
          float r = length(pt * vec2(1.2,0.82));
          drop = (1.-smoothstep(0.04,0.12,r)) * step(seed, rain*0.72);
          ${front ? `vec2 arm = vec2((uv.x - 0.5)*2.4, uv.y*1.56-0.08);
          float angle = atan(abs(arm.x)-1.07, arm.y);
          float cleared = (1.-smoothstep(0.96,1.04,length(arm-vec2(sign(arm.x)*1.07,0.)))) *
            (1.-smoothstep(0.03,0.25,abs(angle-sweep)));
          drop *= 1.-cleared;` : ''}
        }
        gl_FragColor = vec4(mix(vec3(0.42,0.7,0.82),vec3(0.95,0.98,1.),drop),alpha+0.49*drop);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
  mesh.renderOrder = 13
  return { mesh, uniforms }
}

function instrument(driver: boolean) {
  const { mesh, ctx, texture } = panel(driver ? 0.51 : 1.48, driver ? 0.177 : 0.25, 768, driver ? 266 : 130)
  mesh.name = driver ? 'Speed display' : 'Next stop display'
  let last = ''
  return { mesh, paint(v: Vehicle, stop: RawStop | undefined, doors: boolean) {
    if (!ctx || !texture) return
    const speed = Math.round(v.speed * 3.6), key = [v.route.id, stop?.[0], driver && speed, doors].join('/')
    if (key === last) return
    last = key
    const rail = v.route.rail, h = driver ? 266 : 130
    ctx.fillStyle = '#081725'; ctx.fillRect(0, 0, 768, h)
    ctx.fillStyle = rail ? '#c51b38' : '#205ac3'; ctx.fillRect(10, 10, 132, h - 20)
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = 'bold 66px sans-serif'
    ctx.fillText((rail ? 'R' : '') + v.route.short, 76, h / 2 + 22, 120)
    if (driver) {
      ctx.fillStyle = '#dbfff9'; ctx.font = 'bold 128px sans-serif'; ctx.fillText(String(speed), 270, 154)
      ctx.font = 'bold 34px sans-serif'; ctx.fillText('km/h', 270, 209)
      for (let n = 0; n < 36; n++) {
        ctx.fillStyle = n * 2.5 < speed ? '#40d9bf' : '#284557'
        ctx.fillRect(165 + n * 16.3, 234, 12, 14)
      }
    }
    const start = driver ? 395 : 165
    ctx.textAlign = 'right'; ctx.direction = 'rtl'; ctx.fillStyle = doors ? '#6fffc9' : '#ffd37b'
    ctx.font = 'bold 54px sans-serif'; ctx.fillText(stop?.[1] || v.route.dest[0], 750, driver ? 113 : 60, 750 - start)
    ctx.textAlign = 'left'; ctx.direction = 'ltr'; ctx.fillStyle = '#e4f5ff'; ctx.font = 'bold 38px sans-serif'
    ctx.fillText(stop?.[2] || v.route.dest[1], start, driver ? 169 : 107, 750 - start)
    texture.needsUpdate = true
  } }
}

function cockpit(rail: boolean) {
  const b = new Fittings(), group = new THREE.Group(), z = rail ? 0 : -0.43, accent = rail ? 0xc72841 : 0x295caa
  const dash = instrument(true), glass = glazing(2.4, 1.56, true)
  group.name = rail ? 'Tram cab' : 'Bus cab'
  // Deep window returns, the sun shade and two light strips reflected in the rim.
  b.box(graphite, -0.16, 0.41, 0, 0.31, 0.85, 2.54)
  b.box(black, -0.17, 0.845, 0, 0.31, 0.055, 2.51)
  b.box(graphite, -0.3, 2.225, 0, 0.62, 0.265, 2.6)
  b.box(black, -0.12, 2.084, 0, 0.14, 0.067, 2.56)
  b.box(accent, -0.208, 2.094, 0, 0.036, 0.042, 2.48)
  b.box(0x455366, -0.224, 2.047, z, 0.055, 0.12, 1.1)
  for (let i = 0; i < 7; i++) b.box(black, -0.256, 2.047, z + 0.33 + i * 0.026, 0.008, 0.064, 0.014)
  for (const side of [-1, 1]) {
    b.box(graphite, -0.15, 1.53, side * 1.206, 0.24, 1.55, 0.126, -0.083)
    b.box(black, -0.22, 1.53, side * 1.147, 0.11, 1.55, 0.042, 0.075)
    b.box(black, -0.9, 0.76, side * 1.225, 1.8, 0.25, 0.1)
    if (!rail) {
      b.rod(black, 0.044, -0.1, 2.12, side * 1.2, 0.12, 2.1, side * 1.515)
      b.box(black, 0.12, 1.89, side * 1.515, 0.094, 0.43, 0.226)
      b.box(0x819ab0, 0.067, 1.9, side * 1.515, 0.018, 0.37, 0.19)
      b.box(0x455968, 0.055, 1.78, side * 1.515, 0.012, 0.096, 0.19)
    }
  }
  glass.mesh.rotation.y = -Math.PI / 2; glass.mesh.position.set(-0.08, 1.55, 0)
  b.box(graphite, -0.55, 0.77, 0, 0.69, 0.36, 2.32)
  b.box(black, -0.545, 0.953, 0, 0.7, 0.035, 2.3)
  b.box(0x394957, -0.668, 1.027, z, 0.29, 0.21, 0.635)
  b.box(black, -0.748, 1.148, z, 0.218, 0.036, 0.67)
  dash.mesh.position.set(-0.82, 1.034, z); dash.mesh.rotation.y = -Math.PI / 2
  for (const side of [-1, 1]) {
    for (let k = 0; k < 6; k++) {
      const x = -0.852 + Math.floor(k / 3) * 0.078, lateral = z + side * (0.381 + 0.068 * (k % 3))
      b.box(0x34404d, x, 0.98, lateral, 0.062, 0.034, 0.054)
      b.lamp([teal, yellow, 0xf16455][k % 3], x, 1, lateral, 0.028, 0.009, 0.023)
    }
  }
  const wheel = new THREE.Group(), hub = new THREE.Group()
  if (rail) {
    b.rod(aluminum, 0.036, -0.815, 0.97, -0.573, -0.916, 1.155, -0.573)
    b.rod(black, 0.065, -0.916, 1.155, -0.665, -0.916, 1.155, -0.502)
    b.rod(yellow, 0.096, -0.675, 0.972, 0.68, -0.675, 1.015, 0.68)
    b.rod(0xe42e37, 0.075, -0.675, 1.015, 0.68, -0.675, 1.066, 0.68)
  } else {
    const spokes = new Fittings()
    spokes.oval(graphite, 0, 0, 0, 0.079, 0.129, 0.155)
    for (const a of [0.2, Math.PI - 0.2, 1.5 * Math.PI]) spokes.rod(black, 0.042, 0, 0, 0, 0, 0.22 * Math.sin(a), 0.22 * Math.cos(a))
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.219, 0.021, 10, 48), new THREE.MeshLambertMaterial({ color: 0x18232d }))
    rim.name = 'Steering wheel'; rim.rotation.y = Math.PI / 2; rim.renderOrder = 12.75
    hub.add(spokes.build('Spokes'))
    wheel.add(rim, hub)
    wheel.position.set(-1.045, 0.851, z); wheel.rotation.z = -0.65
    b.rod(black, 0.069, -0.85, 0.74, z, -1.045, 0.851, z)
  }
  const wipers = [-1, 1].map(side => {
    const arm = new Fittings()
    arm.rod(black, 0.018, 0, 0, 0, 0, 0.48, 0.035)
    arm.box(black, 0, 0.64, 0.035, 0.025, 0.62, 0.022)
    const pivot = arm.build('Wiper')
    pivot.position.set(-0.05, 0.85, side * 1.07); return pivot
  })
  group.add(b.build('Dashboard'), dash.mesh, wheel, glass.mesh, ...wipers)
  return { group, eye: new THREE.Vector3(-1.515, 1.46, z), yaw: 0, pitch: -0.145,
    animate(f: WorldFrame, v: Vehicle, stop: RawStop | undefined, open: number, time: number, rain: number) {
      const sweep = -1.49 + (rain > 0 ? 0.74 * (1 + Math.sin(time * (3.2 + rain * 2.4))) : 0)
      for (const wiper of wipers) wiper.rotation.x = Math.sign(wiper.position.z) * sweep
      glass.uniforms.sweep.value = sweep; glass.uniforms.clock.value = time
      glass.uniforms.wind.value = f.wind; glass.uniforms.rain.value = rain
      v.route.line.sample(v.s - v.lag + 10, p)
      hub.rotation.x = THREE.MathUtils.clamp(Math.sin(p.a - v.a) * 2.3, -1.8, 1.8)
      dash.paint(v, stop, open > 0.25)
    } }
}

function saloon(rail: boolean) {
  const b = new Fittings(), group = new THREE.Group(), trim = rail ? 0xb5253d : 0x1865a1, pole = rail ? aluminum : yellow
  const half = rail ? 0.78 : 0.63, sign = instrument(false), straps = new Fittings()
  group.name = rail ? 'Tram saloon' : 'Bus saloon'
  b.box(0x465762, 0.5, -0.045, 0, 9, 0.09, 2.55)
  b.box(ivory, 0.5, 2.31, 0, 9, 0.1, 2.55)
  for (const side of [-1, 1]) {
    b.box(0xc9cecc, 0.5, 2.19, side * 1.078, 9, 0.27, 0.42)
    b.box(trim, 0.5, 2.023, side * 1.13, 9, 0.065, 0.25)
    b.lamp(lamp, 0.5, 2.235, side * 0.78, 8.98, 0.046, 0.125)
    b.rod(pole, 0.04, -4, 2.03, side * 0.51, 5, 2.03, side * 0.51)
    for (const end of [-1, 1]) {
      const length = (end === 1 ? 5 : 4) - half, x = end * (half + length / 2)
      b.box(0xd8dcd6, x, 0.37, side * 1.223, length, 0.74, 0.109)
      b.box(black, x, 0.759, side * 1.197, length, 0.062, 0.143)
      b.box(black, x, 1.982, side * 1.218, length, 0.056, 0.124)
      for (const edge of [half, 2.71, 3.91]) {
        b.box(black, edge * end, 1.36, side * 1.212, 0.085, 1.31, 0.093)
      }
    }
    for (const x of [-2.37, 1.31, 2.27, 3.23, 4.19]) {
      const z = side * 0.91
      b.box(steelSeat, x, 0.25, z, 0.21, 0.5, 0.34)
      b.box(black, x, 0.455, z, 0.478, 0.082, 0.48)
      b.oval(trim, x, 0.51, z, 0.59, 0.13, 0.564)
      b.box(steelSeat, x - 0.224, 0.788, z, 0.088, 0.66, 0.48, 0.12)
      b.oval(trim, x - 0.155, 0.783, z, 0.18, 0.762, 0.49)
      b.rod(pole, 0.03, x - 0.258, 1.136, z - 0.18, x - 0.258, 1.136, z + 0.18)
    }
    for (const x of [-half - 0.09, half + 0.09, 2.85]) {
      b.rod(pole, 0.038, x, 0, side * 0.57, x, 2.04, side * 0.57)
      for (const y of [0.1, 1.98]) b.rod(black, 0.061, x, y, side * 0.57, x, y + 0.05, side * 0.57)
    }
  }
  b.box(black, 0, 2.067, 1.003, 1.58, 0.309, 0.17)
  sign.mesh.position.set(0, 2.066, 0.913); sign.mesh.rotation.y = Math.PI
  b.box(yellow, 0, 0.013, 1.136, half * 2, 0.023, 0.17)
  b.box(graphite, half + 0.09, 1.229, 0.577, 0.136, 0.254, 0.128)
  b.lamp(0xff4e35, half + 0.09, 1.245, 0.506, 0.09, 0.087, 0.016)
  for (const x of [-0.52, 0.13, 0.65, 1.46, 2.04]) {
    straps.rod(black, 0.025, x, 0, 0, x, -0.127, 0)
    for (const sign of [-1, 1]) straps.rod(pole, 0.019, x, -0.11, 0, x + sign * 0.084, -0.242, 0)
    straps.rod(pole, 0.024, x - 0.084, -0.242, 0, x + 0.084, -0.242, 0)
  }
  const handles = straps.build('Hanging straps')
  handles.position.set(0, 2.03, 0.51)
  const panes: ReturnType<typeof glazing>[] = []
  const leaves = [-1, 1].map(side => {
    const leaf = new Fittings(), pane = glazing(half - 0.067, 1.69, false)
    for (const edge of [-1, 1]) leaf.box(black, edge * (half / 2 - 0.021), 0.986, 0, 0.042, 1.97, 0.072)
    leaf.box(graphite, 0, 0.126, 0, half, 0.23, 0.07)
    leaf.box(black, 0, 1.927, 0, half, 0.083, 0.07)
    leaf.rod(yellow, 0.023, -side * (half / 2 - 0.083), 0.73, -0.048, -side * (half / 2 - 0.083), 1.24, -0.048)
    const model = leaf.build('Sliding door')
    pane.mesh.rotation.y = Math.PI; pane.mesh.position.y = 1.065
    panes.push(pane); model.add(pane.mesh); group.add(model)
    const window = glazing(3.25, 1.206, false)
    window.mesh.rotation.y = Math.PI; window.mesh.position.set(side * (half + 1.625), 1.37, 1.227)
    panes.push(window); group.add(window.mesh)
    return model
  })
  const people = [[1.31, 0.91], [2.27, -0.91], [3.23, 0.91], [1.31, -0.91], [0.57, -0.21]].map(([x, z], i) => {
    const figure = new Fittings()
    person(figure, i + (rail ? 2 : 0), i < 4)
    const passenger = figure.build(i < 4 ? 'Seated passenger' : 'Standing passenger')
    passenger.position.set(x, 0, z)
    group.add(passenger); return passenger
  })
  group.add(b.build('Saloon fittings'), sign.mesh, handles)
  return { group, eye: new THREE.Vector3(-1.02, 1.37, -0.11), yaw: 0.805, pitch: -0.045,
    animate(f: WorldFrame, v: Vehicle, stop: RawStop | undefined, open: number, time: number, rain: number) {
      sign.paint(v, stop, open > 0.25)
      handles.rotation.x = 0.047 * Math.sin(time * 2.7) * Math.min(1, v.speed / 5)
      for (const pane of panes) {
        pane.uniforms.clock.value = time; pane.uniforms.rain.value = rain; pane.uniforms.wind.value = f.wind
      }
      leaves.forEach((leaf, i) => leaf.position.set((i ? 1 : -1) * half * (0.5 + open), 0, 1.221 + open * 0.108))
      people.forEach((rider, i) => {
        rider.rotation.x = 0.012 * Math.sin(time * 1.85 + i)
        rider.rotation.y = i < 4 ? 0.13 * Math.sin(time * 0.53 + i) : -1.2 - open * 0.37
      })
      people[4].position.set(0.57 - open * 0.18, 0.016 * Math.sin(open * Math.PI * 5), -0.21 + open * 1.03)
    } }
}

const steelSeat = 0x667780

/** Reuses one model per viewpoint. Camera and model are in the same vehicle frame, so cornering never clips the glass. */
export class Cabin {
  readonly group = new THREE.Group()
  private readonly underground: Underground
  private readonly stops: RawStop[]
  private readonly models = new Map<string, ReturnType<typeof cockpit> | ReturnType<typeof saloon>>()
  private current?: THREE.Group
  seat = 0
  private held?: string
  private open = 0
  private clock = 0

  constructor(routes: Map<number, Route>, stops: RawStop[]) {
    this.stops = stops
    this.underground = new Underground(routes, stops)
    this.group.add(this.underground.group)
  }

  get stations(){return this.underground.stations}
  visit(f:WorldFrame, index:number, phase:number){
    if(this.current)this.current.visible=false
    this.underground.visit(f,index,phase)
  }
  update(f: WorldFrame, v: Vehicle | undefined, mode: Mode | undefined) {
    const riding = v && mode && Number.isFinite(v.s) ? v : undefined
    this.underground.update(f, riding?.route, riding ? riding.s - riding.lag : 0)
    if (this.current) this.current.visible = false
    if (!riding || !mode) { this.held = undefined; return }
    const rail = riding.route.rail, key = mode + (rail ? 'rail' : 'bus')
    let model = this.models.get(key)
    if (!model) {
      model = mode === 'driver' ? cockpit(rail) : saloon(rail)
      this.group.add(model.group); this.models.set(key, model)
    }
    const s = riding.s - riding.lag, next = riding.route.stops.find(stop => stop.s >= s - 7)
    const reported = riding.path ? riding.fixes.at(-1)! : s
    const stopped = !!next && Math.abs(next.s - s) < 7 && Math.abs(next.s - reported) < 30 && riding.speed < 0.85
    if (this.held !== riding.id) { this.open = stopped ? 1 : 0; this.held = riding.id }
    this.clock += f.dt
    this.open = THREE.MathUtils.clamp(this.open + (stopped ? 1 : -1) * f.dt * 1.24, 0, 1)
    const open = THREE.MathUtils.smoothstep(this.open, 0, 1)
    this.current = model.group; model.group.visible = true
    place(model.group, riding, mode)
    const sheltered = rail && riding.route.under.some(([start, end]) => s > start && s < end)
    model.animate(f, riding, next && this.stops[next.stop], open, this.clock, sheltered ? 0 : f.rain)
    model.group.updateMatrixWorld(true)
    const camera = f.camera, shake = Math.min(1, riding.speed / 8) * (rail ? 0.45 : 1)
    camera.position.copy(model.eye)
    if(mode==='passenger' && this.seat)camera.position.set(-3.22,1.4,-.26)
    camera.position.y += 0.008 * Math.sin(this.clock * 4.63) * shake
    camera.position.z += 0.013 * Math.sin(this.clock * 2.41) * shake
    camera.position.applyMatrix4(model.group.matrixWorld)
    const yaw = mode === 'passenger' ? (this.seat ? .155 + open*.18 : model.yaw + open*.088) : model.yaw
    aim.set(Math.cos(yaw), model.pitch, Math.sin(yaw)).applyQuaternion(model.group.quaternion).add(camera.position)
    camera.lookAt(aim)
    camera.near = 0.055
    camera.fov = THREE.MathUtils.clamp(73 + 9 * (1 - camera.aspect), 68, 80)
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true)
  }
}
