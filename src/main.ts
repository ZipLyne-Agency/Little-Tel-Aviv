import * as THREE from 'three'
import { Director } from './director.ts'

import { MapControls } from 'three/addons/controls/MapControls.js'
import { BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing'
import { N8AOPostPass } from 'n8ao'
import './style.css'
import { Streets } from './streets.ts'
import { City } from './city.ts'
import { Landmarks } from './landmarks.ts'
import { type Kerb, Stations } from './stations.ts'
import { lang, setLang, t } from './i18n.ts'
import { applyLight, type Sky } from './light.ts'
import { LiveFeed, requestLive, type Vehicle } from './live.ts'
import { Overlay, type Area, type Station, type StopDot, type Street } from './overlay.ts'
import { firstTier, Governor, HANDHELD, handheld, pace, TIERS } from './quality.ts'
import { FRAME, inFrame, Line, toX, toZ } from './shared/geo.ts'
import { readRoutes, type RawRoute, type RawStop, type Route } from './shared/routes.ts'
import { Ui, type Pick } from './ui.ts'
import { Buried, CLOSED, Ribbon, Track } from './track.ts'
import { type Hole, Holes } from './works.ts'
import { BUS, Fleet, RAIL } from './vehicles.ts'

setLang(lang)
const params = new URLSearchParams(location.search), calm = matchMedia('(prefers-reduced-motion: reduce)').matches
const canvas = document.querySelector<HTMLCanvasElement>('#map')!

// A phone draws straight to the screen, which its chip smooths for next to nothing. `?draw=` picks the other way.
const phoneLike = handheld(), direct = params.has('draw') ? params.get('draw') === 'direct' : phoneLike, tiers = phoneLike ? HANDHELD : TIERS, idle = pace()
const renderer = new THREE.WebGLRenderer({ canvas, antialias: direct, powerPreference: 'high-performance', stencil: direct, depth: direct })
renderer.toneMapping = direct ? THREE.NeutralToneMapping : THREE.NoToneMapping
// Most shapes live only on the graphics chip. Should the browser take that back, the map starts over.
canvas.addEventListener('webglcontextrestored', () => location.reload())
renderer.debug.checkShaderErrors = import.meta.env.DEV
renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false
const gl = renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
const best = firstTier(tiers, String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))); let tier = tiers[best], squeeze = 1

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, 10, 60000)
const sky: Sky = { night: 0, dir: new THREE.Vector3(0, 1, 0), haze: new THREE.Color('#dcdad6') }
const fog = scene.fog = new THREE.Fog(sky.haze, 5000, 30000)
scene.background = sky.haze
const sun = new THREE.DirectionalLight(), hemi = new THREE.HemisphereLight()
sun.shadow.normalBias = 1.2; sun.shadow.intensity = 0.8
scene.add(sun, sun.target, hemi)
// Everything in the scene is put in its place once. Only the sun is moved, by hand.
scene.matrixWorldAutoUpdate = false; hemi.updateMatrixWorld()

const controls = new MapControls(camera, canvas)
controls.enableDamping = true; controls.dampingFactor = 0.09; controls.zoomToCursor = true; controls.zoomSpeed = 1.3; controls.rotateSpeed = 0.6
controls.minDistance = 9; controls.maxPolarAngle = 1.48; controls.minPolarAngle = 0.02; controls.screenSpacePanning = false
controls.listenToKeyEvents(canvas); controls.keyPanSpeed = 30

// Picture

let composer: EffectComposer | undefined, bloom: BloomEffect | undefined
function picture() {
  if (!direct) compose()
  renderer.shadowMap.enabled = sun.castShadow = tier.shadow > 0
  sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.setScalar(tier.shadow || 1)
  scene.traverse(o => { if (o instanceof THREE.Mesh && !Array.isArray(o.material)) o.material.needsUpdate = true })
  resize()
}
function compose() {
  composer?.dispose()
  composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: tier.smooth && !tier.ao ? 4 : 0, stencilBuffer: true })
  const pass = new RenderPass(scene, camera); pass.clearPass.setClearFlags(true, true, true); composer.addPass(pass)
  if (tier.ao) {
    const ao = new N8AOPostPass(scene, camera, 1, 1)
    Object.assign(ao.configuration, { halfRes: true, depthAwareUpsampling: true, intensity: 2.6, aoRadius: 7, distanceFalloff: 1, aoSamples: 12, denoiseSamples: 6, denoiseRadius: 10 })
    ao.configuration.color = new THREE.Color('#1a1c24')
    composer.addPass(ao)
  }
  bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.0, luminanceSmoothing: 0.25, intensity: 0, radius: 0.6 })
  const look = [new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }), new VignetteEffect({ offset: 0.32, darkness: 0.28 })]
  composer.addPass(new EffectPass(camera, ...(tier.name === 'low' ? look : [bloom, ...look])))
  if (tier.ao) composer.addPass(new EffectPass(camera, new SMAAEffect()))
}
/** Has the programs for a shape built in the background, so the picture does not stop when it first appears. */
const small = new THREE.WebGLRenderTarget(1, 1)
async function prepare(o: THREE.Object3D, shadow = false) {
  renderer.setRenderTarget(shadow ? small : composer?.inputBuffer ?? null)
  const done = renderer.compileAsync(o, camera, scene); renderer.setRenderTarget(null); await done
}
const labels = new Overlay(document.querySelector<HTMLCanvasElement>('#labels')!)
let W = 1, H = 1
function resize() {
  W = innerWidth; H = innerHeight
  const ratio = Math.min(devicePixelRatio, tier.ratio, Math.sqrt(tier.pixels / (W * H))) * squeeze
  renderer.setPixelRatio(ratio); if (composer) composer.setSize(W, H); else renderer.setSize(W, H, false); labels.resize(W, H)
  // No further out than the whole Red Line.
  controls.maxDistance = Math.max(14500 / Math.min(W, 1.6 * H) * H, 14000) / (2 * Math.tan(16 * Math.PI / 180)) * 1.15
  camera.aspect = W / H; camera.updateProjectionMatrix(); frameShift(true)
}

const city = new City(sky.haze), landmarks = new Landmarks(city.night)
let shadowKey = ''
function light(ms = Date.now()) {
  applyLight(ms, sun, hemi, sky)
  // Drawn straight to the screen, the haze skips the tone curve everything else goes through, so it is given here.
  if (direct) { const h = sky.haze, x = Math.min(h.r, h.g, h.b), o = x < 0.08 ? x - 6.25 * x * x : 0.04; h.setRGB(h.r - o, h.g - o, h.b - o) }
  city.setNight(sky.night); shadowKey = ''
  document.documentElement.toggleAttribute('data-night', sky.night > 0.5)
  // Safari on iPhone paints the bars above and below the page from these two.
  const haze = `#${sky.haze.getHexString()}`
  document.querySelector('meta[name=theme-color]')!.setAttribute('content', haze); document.body.style.background = document.documentElement.style.background = haze
}

// Camera

/** Ride-along: how far the camera sits behind the vehicle, and how its last heading turns it. */
const ride = { heading: 0 }
const flight = { on: false, t: 0, time: 1, from: { x: 0, z: 0, d: 1, p: 0, a: 0 }, to: { x: 0, z: 0, d: 1, p: 0, a: 0 } }
const S = new THREE.Spherical(), D = new THREE.Vector3()
const pose = () => { S.setFromVector3(D.copy(camera.position).sub(controls.target)); return { x: controls.target.x, z: controls.target.z, d: S.radius, p: S.phi, a: S.theta } }
function place(p: { x: number; z: number; d: number; p: number; a: number }) {
  controls.target.set(p.x, 0, p.z); camera.position.setFromSpherical(S.set(p.d, p.p, p.a)).add(controls.target); camera.lookAt(controls.target)
}
function fly(to: Partial<typeof flight.to>, time = 1.1) {
  flight.from = pose(); flight.to = { ...flight.from, ...to }
  const turn = flight.to.a - flight.from.a; flight.to.a = flight.from.a + Math.atan2(Math.sin(turn), Math.cos(turn))
  if (calm) return place(flight.to)
  flight.on = true; flight.t = 0; flight.time = time
}
let halts: Stations | undefined, following: string | undefined, picked: Pick | undefined, focus: ((v: Vehicle) => boolean) | undefined, ribbon: Ribbon | undefined, routeStops: { x: number; z: number; y: number }[] | undefined, stopTag: { x: number; z: number; y: number; name: string } | undefined, me: { x: number; z: number } | undefined, buses = true, trains=true, before: ReturnType<typeof pose> | undefined, moved = false
/** Slides the picture so what is selected sits in the middle of the area the panel leaves free. */
const shift = { x: 0, y: 0 }
let room: DOMRect | undefined, measured = 0
function frameShift(now = false) {
  const hello = !document.documentElement.hasAttribute('data-scene') && document.documentElement.hasAttribute('data-welcome'), phone = W <= 720
  if (now || performance.now() > measured + 120) { measured = performance.now(); room = document.querySelector<HTMLElement>(hello ? '#welcome' : '.panel:not([hidden])')?.getBoundingClientRect() }
  const r = room
  const x = r && !phone && !hello ? (lang === 'he' ? 1 : -1) * (r.width + 14) / 2 : 0, y = r && hello ? r.height / 2 : r && phone ? r.height / 2 - 40 : 0, k = now || calm ? 1 : 0.12
  shift.x += (x - shift.x) * k; shift.y += (y - shift.y) * k
  if (Math.abs(shift.x) + Math.abs(shift.y) < 0.5) camera.clearViewOffset(); else camera.setViewOffset(W, H, shift.x, shift.y, W, H)
}

// Start

async function start() {
  // The ground and the vehicles are asked for first, together with the lines they run on. Everything else comes after the first picture.
  city.plainTrees = phoneLike
  light(); picture(); city.prepare = prepare
  const firstReport = requestLive().catch(()=>undefined)
  const fleet = new Fleet(city.night), ground = Promise.all([city.load(), fleet.load()]); ground.catch(() => {})
  const samples = city.samples(), early = [prepare(samples.looks), prepare(samples.shadows, true), prepare(new Ribbon(new Float32Array([0, 0, 9, 0]), new Float32Array([0, 9]), new Float32Array(2), BUS).group)]
  const json = <T>(f: string) => fetch(`/data/${f}?v=${__DATA__}`).then(r => { if (!r.ok) throw new Error(f); return r.json() as Promise<T> })
  const [raw, lines, stops, streets, areas, kerb] = await Promise.all([json<RawRoute[]>('routes.json'), fetch(`/data/lines.bin?v=${__DATA__}`).then(r => r.arrayBuffer()), json<RawStop[]>('stops.json'), json<Street[]>('streets.json'), json<Area[]>('areas.json'), json<Kerb[]>('kerb.json'), document.fonts.load('600 14px "IBM Plex Sans Hebrew"', 'אA'), document.fonts.load('500 14px "IBM Plex Sans Hebrew"', 'אA')])
  const routes = readRoutes(raw, new Int16Array(lines)), railStops = new Set<number>(), floor = new Map<number, number>(), stations = new Map<string, Station>()
  const rail = [...routes.values()].filter(r => r.rail && r.agency!==2).sort((a, b) => b.line.length - a.line.length)
  // Bus stops stand at their own kerb, which the published positions often miss by a few metres.
  kerb.forEach(([x, z, y], i) => { stops[i][3] = x; stops[i][4] = z; if (y) floor.set(i, y) })
  for (const r of routes.values()) if(r.rail) for (const { stop } of r.stops) {
    if (railStops.has(stop)) continue
    railStops.add(stop)
    const [, he, en, x, z] = stops[stop], s = stations.get(he)
    if (s) { s.stops.push(stop); s.x += (x - s.x) / s.stops.length; s.z += (z - s.z) / s.stops.length } else stations.set(he, { he, en, x, z, stops: [stop], heavy:r.agency===2 })
  }
  const stationList = [...stations.values()], dots: StopDot[] = stops.map(([, he, en, x, z], i) => ({ i, x, z, y: floor.get(i) ?? 0, he, en, shelter: kerb[i]?.[4] === 2 })).filter(s => !railStops.has(s.i))

  // From afar the Red Line is one line down the middle of its two tracks, and each stretch is painted once, however many services share it.
  const painted: Line[] = [], red: Track[] = [], buried: Buried[] = [], other = { x: 0, y: 0, z: 0, a: 0 }
  for (const r of rail) {
    const { p: own, n } = r.line, p = own.slice()
    for (let i = 0; i < n; i++) for (const o of rail) {
      if (o === r) continue
      const m = o.line.match(own[2 * i], own[2 * i + 1])
      if (m.off < 2 || m.off > 24) continue
      o.line.sample(m.s, other); p[2 * i] = (own[2 * i] + other.x) / 2; p[2 * i + 1] = (own[2 * i + 1] + other.z) / 2; break
    }
    let from = -1
    for (let i = 0; i <= n; i++) {
      const own = i < n && painted.every(l => l.match(p[2 * i], p[2 * i + 1]).off > 26)
      if (own && from < 0) from = i
      if (!own && from >= 0) {
        const a = Math.max(0, from - 1), b = Math.min(n, i + 1)
        if (r.line.at[b - 1] - r.line.at[a] > 120) { red.push(new Track(p.slice(a * 2, b * 2), r.line.at.slice(a, b), r.line.h.slice(a, b), city.night)); buried.push(new Buried(p.slice(a * 2, b * 2), r.line.at.slice(a, b), r.line.h.slice(a, b))) }
        from = -1
      }
    }
    painted.push(r.line)
  }

  const mid = stationList.find(s => s.en === 'Yehudit') ?? stationList[0]
  const feed = new LiveFeed(routes, () => {}), holes = new Holes()
  feed.search = 3; feed.start(firstReport)
  scene.add(city.group, fleet.group, holes.group, ...red.map(r => r.mesh), ...buried.map(r => r.mesh))

  const layers=new Streets()
  scene.add(layers.group)
  let director:Director|undefined
  const ui = new Ui(document.querySelector('#ui')!, feed, stops, stationList, {
    layers,
    replay: async()=>{if(!director)throw Error('loading');await director.replay(pose())},
    cabin(id,mode){director?.ride(id,mode)},
    select(p) {
      layers.setStop(p?.kind==='stop')
      layers.select(p?.kind==='street'?p.pin:undefined)
      layers.rebuild()
      // Closing the panel returns to the view it was opened from, unless the map was moved since.
      if (p && !picked) { before = pose(); moved = false }
      if (!p) { if (before && !moved) fly(before, 1.6); before = undefined }
      picked = p; ribbon?.dispose(); ribbon = undefined; focus = routeStops = stopTag = following = undefined
      if (!p) return
      if(p.kind==='street'){
        const {x,z,taxiRoute,rental}=p.pin
        if(taxiRoute)fly({x,z,d:Math.max(14500,12500*H/W),a:0,p:.35})
        else fly({x,z,d:rental?42:220,p:.65})
        return
      }
      if(p.kind==='network')return
      if (p.kind === 'stop') {
        const s = p.stops.map(i => stops[i]), x = s.reduce((n, q) => n + q[3], 0) / s.length, z = s.reduce((n, q) => n + q[4], 0) / s.length
        stopTag = { x, z, y: floor.get(p.stops[0]) ?? 0, name: (lang === 'en' && s[0][2]) || s[0][1] }
        fly({ x, z, d: Math.min(pose().d, W <= 720 ? 900 : 700), p: Math.min(0.95, pose().p) })
        return
      }
      const v = p.kind === 'vehicle' ? feed.vehicles.get(p.id) : undefined, r: Route | undefined = v?.route ?? (p.kind === 'route' ? routes.get(p.id) : undefined)
      if (!r) return
      focus = q => q.route.short === r.short && q.route.agency === r.agency
      routeStops = r.stops.map(c => ({ x: stops[c.stop][3], z: stops[c.stop][4], y: floor.get(c.stop) ?? 0 }))
      if (!r.rail || r.agency===2) { ribbon = new Ribbon(r.line.p, r.line.at, r.line.h, r.rail?RAIL:BUS); scene.add(ribbon.group) } else routeStops = undefined
      if (v) board(v); else {
        const q = r.line.p; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9
        for (let i = 0; i < q.length; i += 2) { x0 = Math.min(x0, q[i]); x1 = Math.max(x1, q[i]); z0 = Math.min(z0, q[i + 1]); z1 = Math.max(z1, q[i + 1]) }
        const phone = W <= 720, tan = 2 * Math.tan(16 * Math.PI / 180), w = phone ? W : W - 400, h = phone ? H * 0.42 : H
        fly({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, a: 0, p: 0.45, d: Math.min(controls.maxDistance, Math.max(900, Math.max((x1 - x0) / w, (z1 - z0) / h) * H / tan * (phone ? 1.12 : 1.25))) })
      }
    },
    near() {
      navigator.geolocation?.getCurrentPosition(g => {
        const x = toX(g.coords.longitude), z = toZ(g.coords.latitude)
        if (!inFrame(x, z)) return ui.toast(t('outside'))
        me = { x, z }; following = undefined; moved = true; fly({ x, z, d: 750 })
      }, () => ui.toast(t('noLocation')), { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 })
    },
    follow(on) { const v = picked?.kind === 'vehicle' ? feed.vehicles.get(picked.id) : undefined; if (on && v) board(v); else following = undefined },
    following: () => !!following,
    north() { fly({ a: 0 }, 0.5) },
    language() { layers.rebuild(); labels.forget(); const p = picked; if (p?.kind === 'stop' && stopTag) stopTag.name = (lang === 'en' && stops[p.stops[0]][2]) || stops[p.stops[0]][1] },
    filter(b,t) { buses=b;trains=t },
    // A train in the open, on the move and with a way still to go shows a first-time rider the most.
    ride() {
      const all = [...feed.vehicles.values()].filter(v => v.alpha > 0.3), trains = all.filter(v => v.route.rail)
      const cost = (v: Vehicle) => Math.hypot(v.x - mid.x, v.z - mid.z) + (v.speed > 2 ? 0 : 1500) + (v.y < -2 ? 6000 : 0) + (v.route.stops.at(-1)!.s - v.s < 2000 ? 9000 : 0)
      const best = (trains.length ? trains : all).reduce<Vehicle | undefined>((a, v) => (!a || cost(v) < cost(a) ? v : a), undefined)
      return best && { kind: 'vehicle', id: best.id }
    },
  })

  /** Drops down beside the vehicle, looking along the way it is going. */
  function board(v: Vehicle) {
    following = v.id; ride.heading = v.a
    const back = v.a + Math.PI + (lang === 'he' ? -1 : 1) * 0.4, phone = W <= 720
    fly({ x: v.x, z: v.z, d: v.route.rail ? (phone ? 104 : 80) : phone ? 84 : 62, p: v.y < -2 ? 0.74 : 0.92, a: Math.atan2(Math.cos(back), Math.sin(back)) }, 1.9)
  }

  // The street is cut open over each train in the tunnel, further along for the one being ridden, and over a station while a train is there or its times are open.
  const p0 = { x: 0, y: 0, z: 0, a: 0 }, halls: Hole[] = [], hallAt: [number, number][] = [], wide: number[] = []
  for (const r of rail) for (const { s } of r.stops) { r.line.sample(Math.max(0, s - 36), p0); const { x, y, z } = p0; if (y > -3.6 || hallAt.some(q => Math.hypot(q[0] - x, q[1] - z) < 90)) continue; hallAt.push([x, z]); halls.push({ line: r.line, from: s - 78, to: s + 7, left: 11, right: 6.4 }) }
  function* openings(mpp: number): Generator<Hole> {
    const reach = 1100 * mpp + 300
    for (const [i, [x, z]] of hallAt.entries()) {
      if (Math.hypot(x - controls.target.x, z - controls.target.z) > reach * 1.6) { wide[i] = 0; continue }
      let near = picked?.kind === 'stop' && picked.stops.some(q => Math.hypot(stops[q][3] - x, stops[q][4] - z) < 80) ? 1 : 0
      for (const v of visible()) if (v.route.rail && v.route.agency!==2 && v.y < -2 && v.alpha > 0.3) near = Math.max(near, Math.min(1, (150 - Math.hypot(v.x - x, v.z - z)) / 60))
      // It slides open and shut rather than popping.
      const k = wide[i] = near > (wide[i] ?? 0) ? Math.min(near, (wide[i] ?? 0) + 0.03) : Math.max(near, (wide[i] ?? 0) - 0.03)
      if (k > 0.02) yield { ...halls[i], left: halls[i].left * k, right: halls[i].right * k }
    }
    for (const v of visible()) if (v.route.rail && v.route.agency!==2 && v.y < -2 && v.alpha > 0.05 && Math.hypot(v.x - controls.target.x, v.z - controls.target.z) < reach * 1.6) { const s = v.s - v.lag, on = v.id === following || v === director?.vehicle; yield { line: v.route.line, from: s - (on ? 110 : 80), to: s + (on ? 60 : 9), left: 8.2, right: 3.7 } }
  }

  /** Buses at street level near the view: what they stand on stays closed. */
  function* decked(mpp: number): Generator<number[]> {
    for (const v of visible()) if (!v.route.rail && v.y < 1 && v.body.length > 5 && v.alpha > 0.3 && Math.hypot(v.x - controls.target.x, v.z - controls.target.z) < 700 * mpp + 200) yield v.body
  }

  // Tap: only a press that did not drag.
  let press: { x: number; y: number; many: boolean } | undefined
  const fingers = new Set<number>()
  canvas.addEventListener('pointerdown', e => { fingers.add(e.pointerId); press = { x: e.clientX, y: e.clientY, many: fingers.size > 1 || e.button !== 0 }; flight.on = false; (document.activeElement as HTMLElement | null)?.blur?.() })
  for (const k of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(k, e => {
    fingers.delete(e.pointerId)
    if (k === 'pointercancel' || !press || press.many || Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7) { press = undefined; return }
    press = undefined
    if(director?.mode)return
    const pin=layers.pick(e.clientX,e.clientY)
    if(pin){ui.open({kind:'street',pin});return}
    const h = labels.pick(e.clientX, e.clientY, e.pointerType !== 'mouse')
    ui.open(!h ? undefined : h.kind === 'vehicle' ? { kind: 'vehicle', id: h.id as string } : { kind: 'stop', stops: h.kind === 'stop' ? [h.id as number] : stations.get(h.id as string)!.stops })
  })
  canvas.addEventListener('wheel', () => { flight.on = false; moved ||= !following }, { passive: true })
  canvas.addEventListener('pointermove', e => { if (press && !following && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) moved = true })
  canvas.addEventListener('pointermove', e => {
    // Dragging the map lets go of the vehicle; turning and zooming do not.
    if (press && !press.many && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7) following = undefined
    if (e.pointerType === 'mouse' && !e.buttons) canvas.style.cursor = layers.pick(e.clientX,e.clientY)||labels.pick(e.clientX, e.clientY, false) ? 'pointer' : ''
  })
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && picked) ui.open(undefined) })

  // Opens over the middle of the line, close enough to see trains running.
  const phone = W <= 720, home = { x: mid.x - 40, z: mid.z + 60, d: phone ? 940 : 980, p: 0.9, a: -0.42 }
  place({ ...home, d: calm ? home.d : 5200, p: calm ? home.p : 0.4, a: calm ? home.a : -0.05 }); if (!calm) fly(home, 3)
  addEventListener('resize', resize)
  await ground; await Promise.all([...early, prepare(scene)])
  halts = new Stations(city.night, [...routes.values()].filter(r => r.rail && r.agency!==2 && r.line.length > 15000).map(r => r.line), kerb, city.focus)
  const join = async (loaded: Promise<unknown>, o: THREE.Object3D) => { await loaded; await prepare(o); scene.add(o) }
  void (async () => { let more: Promise<unknown> | undefined; await Promise.all([join(landmarks.load(), landmarks.group), city.fill(() => { more = Promise.all([join(halts!.load(), halts!.group)]); more.catch(() => {}) })]); await more })().catch(error=>console.warn('Scenery incomplete',error))

  const hidden = (x: number, z: number) => city.hidden(camera.position, x, z) || landmarks.hidden(camera.position, x, z)
  // As soon as the first positions arrive, the opening view settles on a train that is running near the middle of town.
  let opening = !location.hash
  director=new Director({city,scene,landmarks,sky,ui,stops,feed,camera,target:controls.target,place,light,calm,
    cancel(){flight.on=false;opening=false;following=undefined;controls.target.y=0}})
  // Replay needs a transit layer even when the visitor was looking only at street data.
  const replayAll=()=>director?.mode==='replay'&&!buses&&!trains
  const visible=()=>director!.visible(buses||replayAll(),trains||replayAll(),focus)
  for (const k of ['pointerdown', 'wheel', 'keydown'] as const) addEventListener(k, () => { opening = false }, { passive: true })
  let last = performance.now(), keepAt = 0, tiles = 0, castAt = 0, casting = ''
  const frustum = new THREE.Frustum(), ball = new THREE.Sphere(), lens = new THREE.Matrix4(), governor = new Governor(best * 2 + 1, Math.max(phoneLike ? 24 : 27, idle() * 1.4))
  const inView = (x: number, z: number, r: number) => { ball.center.set(x, 0, z); ball.radius = r; return frustum.intersectsSphere(ball) }
  const tick = (now: number) => {
    requestAnimationFrame(tick)
    if(!director)return
    if (document.hidden || renderer.xr.isPresenting) { last = now; return }
    if (tier.fps === 30 && now - last < 30) return
    const raw = now - last, dt = Math.min(0.1, raw / 1000); last = now

    camera.fov=32
    controls.enabled=!director.inside
    director.tick(dt,raw>3000,tier.name==='phone-low'||tier.name==='low',layers.roads)
    if(!director.mode)layers.tick()
    else layers.group.visible=false
    if(!director.inside){
    if (opening && feed.vehicles.size) {
      let near: Vehicle | undefined, best = 6000
      for (const v of feed.vehicles.values()) { const d = Math.hypot(v.x - mid.x, v.z - mid.z) + (v.speed > 2 ? 0 : 1500); if (v.route.rail && v.alpha > 0.3 && d < best) { near = v; best = d } }
      if (near) { opening = false; if (!picked) { if (flight.on) { flight.to.x = near.x; flight.to.z = near.z } else fly({ x: near.x, z: near.z }) } }
    }
    controls.zoomToCursor = !following
    if (flight.on) {
      flight.t = Math.min(1, flight.t + dt / flight.time)
      const v = following ? feed.vehicles.get(following) : undefined, u = flight.t, e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2, f = flight.from, g = flight.to, m = (a: number, b: number) => a + (b - a) * e
      if (v) { g.x = v.x; g.z = v.z; const turn = Math.atan2(Math.sin(v.a - ride.heading), Math.cos(v.a - ride.heading)); g.a -= turn; ride.heading = v.a }
      place({ x: m(f.x, g.x), z: m(f.z, g.z), d: Math.exp(m(Math.log(f.d), Math.log(g.d))), p: m(f.p, g.p), a: m(f.a, g.a) })
      if (u === 1) flight.on = false
    } else {
      const v = following ? feed.vehicles.get(following) : undefined
      if (v) { D.set(v.x, 0, v.z).sub(controls.target).multiplyScalar(1 - Math.exp(-dt * 6)); controls.target.add(D); camera.position.add(D)
        // The view turns with the vehicle, keeping whatever angle the rider chose.
        const turn = Math.atan2(Math.sin(v.a - ride.heading), Math.cos(v.a - ride.heading)) * (1 - Math.exp(-dt * 1.6))
        if (Math.abs(turn) > 1e-5 && !calm) { ride.heading += turn; camera.position.sub(controls.target).applyAxisAngle(camera.up, -turn).add(controls.target) }
      }
      controls.update(dt)
      const c = controls.target, x = THREE.MathUtils.clamp(c.x, FRAME.x0, FRAME.x1) - c.x, z = THREE.MathUtils.clamp(c.z, FRAME.z0, FRAME.z1) - c.z
      if (x || z || (c.y)) { D.set(x, -c.y, z); c.add(D); camera.position.add(D) }
    }
    }
    if(director.inside)camera.clearViewOffset()
    else frameShift()
    const dist = director.inside?70:camera.position.distanceTo(controls.target), mpp = 2 * Math.tan(16 * Math.PI / 180) * dist / H
    if(!director.inside)camera.near = Math.max(.18, dist * 0.012); camera.far = dist * 8 + 20000; camera.updateProjectionMatrix(); camera.updateMatrixWorld(); frustum.setFromProjectionMatrix(lens.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    fog.near = dist * 1.5 + 1500; fog.far = dist * 4.5 + 9000

    city.group.visible=landmarks.group.visible=fleet.group.visible=holes.group.visible=true
    city.update(controls.target, dist, tier, director.clock); landmarks.update(controls.target, dist); halts?.update(dist, controls.target)
    // A station roof opens over the train being ridden.
    { const w = city.focus.value, go = following || director.vehicle ? 1 : 0; w.w += (go - w.w) * Math.min(1, dt * 4); if (w.w < 0.01) w.w = 0 }
    fleet.update(visible(), mpp, true, focus, v => director?.mode!=='replay'&&feed.stale(v), controls.target, inView, following,director.inside?director.vehicle?.id:undefined)
    holes.update(CLOSED(mpp) < 0.5 ? openings(mpp) : [], decked(mpp))
    for (const r of red) r.update(mpp, picked && ribbon ? 0.6 : 1)
    for (const r of buried) r.update(mpp)
    ribbon?.update(mpp, 6)

    director.draw(dist)
    const showRail=(trains||replayAll())&&!director.underground,showBus=buses||replayAll()
    if(!showRail)for(const r of [...red,...buried])r.mesh.visible=false
    halts!.group.visible=holes.group.visible=showRail
    // While the city is still coming in, its shadows follow in steps.
    if (now - castAt > 700) { castAt = now; casting = `${city.group.children.length},${landmarks.group.children.length}` }
    if (tier.shadow) {
      const r = THREE.MathUtils.clamp(dist * 0.85, 180, 5200), step = r / 5, k = `${Math.round(controls.target.x / step)},${Math.round(controls.target.z / step)},${Math.round(Math.log(r) * 6)},${casting}`
      if (k !== shadowKey) {
        shadowKey = k; sun.target.position.copy(controls.target); sun.position.copy(controls.target).addScaledVector(sky.dir, 9000)
        const c = sun.shadow.camera; c.left = c.bottom = -r * 1.5; c.right = c.top = r * 1.5; const deep = r * 1.7 + 350; c.near = 9000 - deep; c.far = 9000 + deep; c.updateProjectionMatrix(); sun.shadow.bias = -(0.35 + r * 3 / tier.shadow * 1.3) / (2 * deep)
        sun.shadow.normalBias = r * 3 / tier.shadow * 0.7; renderer.shadowMap.needsUpdate = true
      }
    } else { sun.target.position.copy(controls.target); sun.position.copy(controls.target).addScaledVector(sky.dir, 9000) }
    sun.updateMatrixWorld(); sun.target.updateMatrixWorld()
    if (bloom) bloom.intensity = 0.12 + sky.night * 0.5
    if (composer) composer.render(dt); else renderer.render(scene, camera)

    if (now - keepAt > 400) { keepAt = now; labels.keepOut = [...document.querySelectorAll('.card:not([hidden]), .dock')].map(e => e.getBoundingClientRect()); ui.heading(controls.getAzimuthalAngle()) }
    if(!director.inside)labels.draw(camera, { layers:director.mode?undefined:layers,target:controls.target,stations: showRail?stationList:[], streets, areas, stops: showBus?dots:[], vehicles: visible(), name: i => (lang === 'en' && stops[i][2]) || stops[i][1] }, { mpp, dist, night: sky.night, buses:showBus, selected: picked?.kind === 'vehicle' ? picked.id : undefined, stop: stopTag, me, focus, hidden, routeStops }, dt)

    if (city.group.children.length !== tiles) { tiles = city.group.children.length; governor.reset() }
    else if (tier.fps > 30 && !params.has('q') && governor.frame(raw)) {
      const next = tiers[Math.max(0, best - (governor.level >> 1))]; squeeze = governor.level % 2 ? 0.8 : 1
      if (next === tier) resize(); else { tier = next; picture(); shadowKey = '' }
    }
  }
  requestAnimationFrame(tick)
  if (params.has('debug')) Object.assign(window, { tlv: { frame: FRAME, layers,director, feed, controls, camera, renderer, city, ui, fly, pose, scene, get tier() { return tier.name }, get squeeze() { return squeeze }, labels } })
}

function fatal(e: unknown) {
  console.error(e)
  const d = document.createElement('div'); d.className = 'fatal'
  d.innerHTML = lang === 'he' ? '<h2>המפה לא נטענה</h2><button class="tile">ניסיון נוסף</button>' : '<h2>The map did not load</h2><button class="tile">Try Again</button>'
  d.querySelector('button')!.onclick = () => location.reload(); document.body.append(d)
}
start().catch(fatal)
