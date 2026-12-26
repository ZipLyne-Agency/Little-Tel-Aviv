import * as THREE from 'three'
import { LAT0, LON0 } from './shared/geo.ts'

/** Sun elevation and compass azimuth in radians for central Tel Aviv. */
export function sunAt(ms: number) {
  const d = ms / 86400000 - 10957.5, r = Math.PI / 180
  const g = (357.529 + 0.98560028 * d) * r, l = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = 23.439 * r
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l))
  const h = (280.46061837 + 360.98564736629 * d + LON0) * r - ra, lat = LAT0 * r
  return { el: Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(h)), az: Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(h)) }
}

type Stop = [el: number, sun: string, sunI: number, sky: string, soil: string, hemiI: number, haze: string]
/** Light by sun height. The city keeps its own quiet colors; light only warms it at the ends of the day. */
const STOPS: Stop[] = [
  [-12, '#a4c3ff', 0.95, '#bccff9', '#777da2', 1.65, '#364467'],
  [-6, '#a0b6ed', 0.46, '#a8bdee', '#867b94', 1.68, '#776e93'],
  [-2, '#ff9970', 0.44, '#b3c5ed', '#ae8192', 1.86, '#ec9e87'],
  [0, '#ff965a', 1.65, '#c1d1f5', '#c69286', 1.96, '#ffbd91'],
  [6, '#ffbc77', 2.72, '#d3e3ff', '#dcb89f', 2.04, '#f8d5b1'],
  [20, '#ffe6c4', 3.12, '#e1f0ff', '#d2c4b7', 2.06, '#d4e0e7'],
  [50, '#fff6e7', 3.15, '#e6f3ff', '#d0ccc4', 2.1, '#c7deeb'],
]
const a = new THREE.Color(), b = new THREE.Color()
const mix = (out: THREE.Color, x: string, y: string, t: number) => out.copy(a.set(x)).lerp(b.set(y), t)

interface Daylight {
  sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight
  direct: number; diffuse: number; ambient: THREE.Color
  solar: THREE.Vector3; horizon: THREE.Color; fresh: boolean; corrected: boolean
}
export interface Sky { night: number; dir: THREE.Vector3; haze: THREE.Color; daylight?: Daylight }
const overcast = new THREE.Color('#a6b5c5'), dark = new THREE.Color('#34405a'), grey = new THREE.Color()

/** Start from the last astronomical sample, even if the weather is updated much more often. */
export function weatherLight(sky: Sky, cover: number, rain: number, flash: number, horizon: THREE.Color) {
  const d = sky.daylight
  if (!d) { horizon.copy(sky.haze); return }
  if (d.fresh) {
    // In direct mode the caller has already mapped the horizon for the background.
    d.corrected = sky.haze.r < d.horizon.r
    d.fresh = false
  }
  const shade = Math.max(cover * cover, rain)
  d.sun.intensity = d.direct * (1 - 0.89 * shade)
  d.hemi.intensity = d.diffuse * (1 + 0.16 * shade - 0.23 * rain) + 1.25 * flash
  d.hemi.color.copy(d.ambient).lerp(overcast, shade * 0.28)
  sky.haze.copy(d.horizon).lerp(grey.copy(overcast).lerp(dark, sky.night), shade * 0.84)
  sky.haze.addScalar(0.14 * flash)
  horizon.copy(sky.haze)
  if (d.corrected) {
    const x = Math.min(sky.haze.r, sky.haze.g, sky.haze.b)
    sky.haze.addScalar(-(x < 0.08 ? x - 6.25 * x * x : 0.04))
  }
}
export function applyLight(ms: number, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, sky: Sky) {
  const { el, az } = sunAt(ms), deg = el * 180 / Math.PI
  let i = 0
  while (i < STOPS.length - 2 && deg > STOPS[i + 1][0]) i++
  const p = STOPS[i], q = STOPS[i + 1], t = THREE.MathUtils.clamp((deg - p[0]) / (q[0] - p[0]), 0, 1)
  mix(sun.color, p[1], q[1], t); sun.intensity = THREE.MathUtils.lerp(p[2], q[2], t)
  mix(hemi.color, p[3], q[3], t); mix(hemi.groundColor, p[4], q[4], t); hemi.intensity = THREE.MathUtils.lerp(p[5], q[5], t)
  mix(sky.haze, p[6], q[6], t)
  sky.night = 1 - THREE.MathUtils.smoothstep(deg, -8, 4)
  const d = sky.daylight ??= { sun, hemi, direct: 0, diffuse: 0, solar: new THREE.Vector3(), ambient: new THREE.Color(), horizon: new THREE.Color(), fresh: true, corrected: false }
  d.sun = sun; d.hemi = hemi; d.direct = sun.intensity; d.diffuse = hemi.intensity
  d.ambient.copy(hemi.color); d.horizon.copy(sky.haze); d.fresh = true
  d.solar.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
  // Keep the disk on the true horizon. Only the shadow light rises into moonlight at dusk.
  const moon = 1 - THREE.MathUtils.smoothstep(deg, -10, -1)
  sky.dir.copy(d.solar); sky.dir.y = Math.max(0.16, sky.dir.y)
  sky.dir.normalize().multiplyScalar(1 - moon)
  sky.dir.x -= 0.50 * moon; sky.dir.y += 0.78 * moon; sky.dir.z += 0.37 * moon
  sky.dir.normalize()
}
