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
  [-12, '#dbe2f2', 1.0, '#e2e8f4', '#8f95a3', 2.25, '#6d7482'],
  [-5, '#e6dfe8', 1.1, '#e6e6f0', '#96969f', 2.25, '#858995'],
  [0, '#ffd2b0', 1.7, '#efe9ea', '#b3aaa2', 2.1, '#cfc4bd'],
  [7, '#ffdfb8', 2.5, '#eef0f3', '#bcb6ac', 1.9, '#dad5cc'],
  [22, '#fff0da', 3.05, '#f2f6f9', '#cbc7bf', 2.1, '#dcdad6'],
  [50, '#fff8ec', 3.15, '#f4f8fb', '#d0ccc4', 2.1, '#dcdcda'],
]
const a = new THREE.Color(), b = new THREE.Color()
const mix = (out: THREE.Color, x: string, y: string, t: number) => out.copy(a.set(x)).lerp(b.set(y), t)

export interface Sky { night: number; dir: THREE.Vector3; haze: THREE.Color }
export function applyLight(ms: number, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, sky: Sky) {
  const { el, az } = sunAt(ms), deg = el * 180 / Math.PI
  let i = 0
  while (i < STOPS.length - 2 && deg > STOPS[i + 1][0]) i++
  const p = STOPS[i], q = STOPS[i + 1], t = THREE.MathUtils.clamp((deg - p[0]) / (q[0] - p[0]), 0, 1)
  mix(sun.color, p[1], q[1], t); sun.intensity = THREE.MathUtils.lerp(p[2], q[2], t)
  mix(hemi.color, p[3], q[3], t); mix(hemi.groundColor, p[4], q[4], t); hemi.intensity = THREE.MathUtils.lerp(p[5], q[5], t)
  mix(sky.haze, p[6], q[6], t)
  sky.night = 1 - THREE.MathUtils.smoothstep(deg, -8, 1)
  // Below the horizon the light becomes the moon, high in the south-west, so streets keep their shape.
  const up = Math.max(deg > -2 ? el : 0.9, 0.2), dir = deg > -2 ? az : -2.2
  sky.dir.set(Math.sin(dir) * Math.cos(up), Math.sin(up), -Math.cos(dir) * Math.cos(up))
}
