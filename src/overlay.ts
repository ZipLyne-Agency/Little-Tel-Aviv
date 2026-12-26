import * as THREE from 'three'
import { distance, lang, t } from './i18n.ts'
import type { Vehicle } from './live.ts'
import type { Streets } from './streets.ts'
import { BUS, MARK, RED, RAIL } from './vehicles.ts'

export interface Station { heavy?:boolean; he: string; en: string; x: number; z: number; stops: number[] }
export type Street = [he: string, en: string, x: number, z: number, angle: number, rank: number, length: number]
/** Neighborhood or town: rank 0 is a town. */
export type Area = [he: string, en: string, x: number, z: number, rank: number]
export interface StopDot { i: number; x: number; z: number; /** Height of the floor it stands on. */ y: number; he: string; en: string; /** A shelter is drawn there, so close up the dot would only cover it. */ shelter: boolean }
export interface View { mpp: number; dist: number; night: number; buses: boolean; selected?: string; stop?: { x: number; z: number; y: number; name: string }; me?: { x: number; z: number }; hidden: (x: number, z: number) => boolean; focus?: (v: Vehicle) => boolean; routeStops?: { x: number; z: number; y: number }[] }
/** `path` is a line on screen as [x, y, ...]; `box` a label that can be tapped too. */
interface Hit { path: number[]; r: number; box?: number[]; kind: 'vehicle' | 'station' | 'stop'; id: string | number }

const FONT = '"IBM Plex Sans Hebrew", system-ui, sans-serif'

/** Names, line numbers and stop markers, drawn flat over the 3D view so they stay sharp and readable. */
export class Overlay {
  readonly hits: Hit[] = []
  private readonly g: CanvasRenderingContext2D
  private readonly fade = new Map<string, number>()
  private readonly boxes: number[][] = []
  private readonly v = new THREE.Vector3()
  private readonly canvas: HTMLCanvasElement
  private readonly widths = new Map<string, number>()
  /** Screen areas the interface covers; no label is placed under them. */
  keepOut: DOMRect[] = []
  private w = 0; private h = 0; private ratio = 1
  constructor(canvas: HTMLCanvasElement) { this.canvas = canvas; this.g = canvas.getContext('2d')! }
  resize(w: number, h: number) { this.w = w; this.h = h; this.ratio = Math.min(2, devicePixelRatio); this.canvas.width = w * this.ratio; this.canvas.height = h * this.ratio }
  forget() { this.widths.clear() }

  private at(cam: THREE.Camera, x: number, z: number, y = 0): [number, number] | undefined {
    const v = this.v.set(x, y, z).project(cam)
    if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return
    return [(v.x + 1) / 2 * this.w, (1 - v.y) / 2 * this.h]
  }
  private width(font: string, s: string) {
    const k = font + s; let w = this.widths.get(k)
    if (w === undefined) { this.g.font = font; w = this.g.measureText(s).width; this.widths.set(k, w) }
    return w
  }
  private room(x0: number, y0: number, x1: number, y1: number) {
    if (x0 < 4 || y0 < 4 || x1 > this.w - 4 || y1 > this.h - 4) return false
    for (const b of this.boxes) if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return false
    this.boxes.push([x0, y0, x1, y1]); return true
  }
  /** Fades a label in and out so nothing pops as the view moves. */
  private alpha(k: string, on: boolean, dt: number) {
    const a = Math.min(1, Math.max(0, (this.fade.get(k) ?? 0) + (on ? dt : -dt) * 5))
    if (a) this.fade.set(k, a); else this.fade.delete(k)
    return a
  }
  /** Whether a tower stands in front of a name, a stop or a bus. Rechecked a few times a second. */
  private covered(k: string, view: View, x: number, z: number) {
    const now = performance.now(); let c = this.cover.get(k)
    if (!c || now > c[0]) this.cover.set(k, c = [now + 250 + Math.random() * 150, view.hidden(x, z)])
    return c[1]
  }
  private readonly cover = new Map<string, [until: number, hidden: boolean]>()
  private text(s: string, x: number, y: number, font: string, fill: string, halo: string, a: number) {
    const g = this.g
    g.globalAlpha = a; g.font = font; g.lineWidth = 3.5; g.strokeStyle = halo; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y); g.globalAlpha = 1
  }

  draw(cam: THREE.PerspectiveCamera, d: { layers?:Streets;target:THREE.Vector3;stations: Station[]; streets: Street[]; stops: StopDot[]; areas: Area[]; vehicles: Iterable<Vehicle>; name: (stop: number) => string }, view: View, dt: number) {
    const g = this.g, { mpp, night } = view, en = lang === 'en', dark = night > 0.5, ink = dark ? '#ffffff' : '#1b1c1f', halo = dark ? 'rgba(36,40,50,.9)' : 'rgba(255,255,255,.92)', quiet = dark ? '#e8ecf6' : '#6b6963', soft = dark ? 'rgba(25,32,52,.97)' : 'rgba(255,255,255,.85)'
    g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0); g.clearRect(0, 0, this.w, this.h)
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round'
    this.hits.length = 0; this.boxes.length = 0
    for (const r of this.keepOut) this.boxes.push([r.left - 4, r.top - 4, r.right + 4, r.bottom + 4])
    const ring = (x: number, y: number, r: number, color: string, w: number, fill = '#fff') => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = w; g.strokeStyle = color; g.stroke() }

    if (view.me) { const p = this.at(cam, view.me.x, view.me.z); if (p) { g.beginPath(); g.arc(p[0], p[1], 15, 0, 7); g.fillStyle = 'rgba(12,140,160,.22)'; g.fill(); ring(p[0], p[1], 7, '#fff', 2.5); g.beginPath(); g.arc(p[0], p[1], 5.5, 0, 7); g.fillStyle = '#0c8ca0'; g.fill() } }
    if (view.stop) {
      const p = this.at(cam, view.stop.x, view.stop.z, view.stop.y)
      if (p) {
        const f = `600 14px ${FONT}`, w = this.width(f, view.stop.name) / 2 + 11
        this.boxes.push([p[0] - w, p[1] - 42, p[0] + w, p[1] + 9]); ring(p[0], p[1], 7, dark ? '#14161b' : '#1b1c1f', 3.5)
        g.beginPath(); g.roundRect(p[0] - w, p[1] - 41, w * 2, 27, 9); g.fillStyle = dark ? '#ffffff' : '#1b1c1f'; g.fill(); g.font = f; g.fillStyle = dark ? '#14161b' : '#fff'; g.fillText(view.stop.name, p[0], p[1] - 27)
      }
    }
    if (view.routeStops && mpp < 9) for (const s of view.routeStops) { const p = this.at(cam, s.x, s.z, s.y); if (p) ring(p[0], p[1], mpp < 2.5 ? 4.5 : 2.8, view.focus ? '#1b1c1f' : BUS, 2) }

    if (mpp < 0.56) for (const s of d.stops) {
      const p = this.at(cam, s.x, s.z, s.y)
      if (p && !this.covered('p' + s.i, view, s.x, s.z)) { if (!s.shelter || mpp > 0.16) ring(p[0], p[1], mpp < 0.5 ? 4 : 3, dark ? '#2b303b' : '#4a4a4c', 1.6, '#fff'); this.hits.push({ path: p, r: 15, kind: 'stop', id: s.i }) }
    }
    // Red Line stations, always.
    const big = mpp < 7
    if (mpp > 0.9) for (const s of d.stations) { const p = this.at(cam, s.x, s.z); if (p) ring(p[0], p[1], big ? 6 : 3.6, s.heavy?RAIL:RED, big ? 3 : 2.2) }
    const names = () => { for (const s of d.stations) {
      const p = this.at(cam, s.x, s.z), k = 's' + s.he
      if (!p) { this.alpha(k, false, 1); continue }
      const r = big ? 6 : 3.6
      this.hits.push({ path: p, r: 20, kind: 'station', id: s.he })
      const name = (en && s.en) || s.he, f = `600 ${big ? 14.5 : 12.5}px ${FONT}`, w = this.width(f, name) / 2 + 5, y = p[1] - r - 12
      const a = this.alpha(k, mpp < 26 && this.room(p[0] - w, y - 10, p[0] + w, y + 9), dt)
      if (a) this.text(name, p[0], y, f, ink, halo, a)
    } }
    // Vehicles: line numbers when close enough to tell them apart.
    const near = mpp < 1.75
    const show = (v: Vehicle) => {
      if (v.alpha < 0.3 || (!view.buses && !v.route.rail && !view.focus?.(v))) return
      const p = this.at(cam, v.x, v.z, (v.body[1] ?? 0) + 3)
      if (!p) return
      if(!v.route.rail && mpp>=.35 && mpp<5 && !this.covered('v'+v.id,view,v.x,v.z)){
        ring(p[0],p[1],mpp<2?4:3,'#f7fbff',1.4,'#2473ee')
      }
      const sel = v.id === view.selected, on = !view.focus || view.focus(v)
      let hit: Hit | undefined
      if (on || mpp < 3) {
        const path: number[] = []
        for (let i = 0; i < v.body.length; i += 3) { const q = this.at(cam, v.body[i], v.body[i + 2], v.body[i + 1] + 1.5); if (q) path.push(q[0], q[1]) }
        this.hits.push(hit = { path: path.length ? path : p, r: 13, kind: 'vehicle', id: v.id })
      }
      if (v.route.rail && mpp > MARK) {
        // From far away a train is a white-edged marker that points where it is going.
        const q = this.at(cam, v.x + Math.cos(v.a) * mpp * 10, v.z + Math.sin(v.a) * mpp * 10), a = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0
        g.save(); g.translate(p[0], p[1]); g.rotate(a); g.globalAlpha = v.alpha * (on ? 1 : 0.45)
        g.beginPath(); g.moveTo(15, 0); g.lineTo(6, -8); g.arc(0, 0, 10, -0.93, 0.93, true); g.closePath()
        g.fillStyle = v.route.agency===2?RAIL:RED; g.strokeStyle = '#fff'; g.lineWidth = sel ? 5 : 2.6; g.stroke(); g.fill(); g.restore()
        g.font = `600 11px ${FONT}`; g.globalAlpha = v.alpha; g.fillStyle = '#fff'; g.fillText(v.route.short, p[0], p[1] + 0.5,19); g.globalAlpha = 1
        return
      }
      if (v.route.rail && v.body.length > 2) { this.nose(cam, v, d.name, sel, on, dark, mpp, dt, hit); return }
      if (!sel && !(on && (near || (view.focus && mpp < 9)))) { this.fade.delete('v' + v.id); return }
      const f = `600 12px ${FONT}`, w = Math.max(11, this.width(f, v.route.short) / 2 + 6), y = p[1] - 17 - Math.min(26, 4 / mpp)
      if (sel) this.boxes.push([p[0] - w, y - 9, p[0] + w, y + 9])
      const a = this.alpha('v' + v.id, sel || (!this.covered('v' + v.id, view, v.x, v.z) && this.room(p[0] - w, y - 10, p[0] + w, y + 10)), dt)
      if (!a) return
      if (hit) hit.box = [p[0] - w, y - 11, p[0] + w, y + 11]
      g.globalAlpha = a * v.alpha
      g.beginPath(); g.roundRect(p[0] - w, y - 9.5, w * 2, 19, 9.5); g.fillStyle = v.route.agency===2?RAIL:v.route.rail ? RED : BUS; g.fill(); g.lineWidth = sel ? 3 : 1.5; g.strokeStyle = '#fff'; g.stroke()
      g.font = f; g.fillStyle = '#fff'; g.fillText(v.route.short, p[0], y + 0.5); g.globalAlpha = 1
    }
    // Trains first, then station names in the room they leave, then buses.
    const all = [...d.vehicles]; for (const v of all) if (v.route.rail) show(v)
    const selected = view.selected && all.find(v=>v.id===view.selected)
    if (selected) {
      const last = selected.fixes.at(-1)!
      const fix = selected.route.line.sample(last,{x:0,y:0,z:0,a:0})
      const p = this.at(cam,fix.x,fix.z,fix.y+2)
      const q = this.at(cam,selected.x,selected.z,selected.y+2)
      if (p && (!q || Math.hypot(q[0]-p[0],q[1]-p[1])>24)) {
        const label = en ? 'Last report' : 'דיווח אחרון'
        const font = '600 13px '+FONT, w=this.width(font,label)/2+3
        ring(p[0],p[1],5,ink,2,halo)
        if (this.room(p[0]-w,p[1]-28,p[0]+w,p[1]-7)) this.text(label,p[0],p[1]-17,font,ink,halo,1)
      }
    }
    names(); for (const v of all) if (!v.route.rail) show(v)
    d.layers?.draw(g,cam,mpp,d.target,(a,b,c,e)=>this.room(a,b,c,e))
    const said = new Map<string, number[][]>()
    if (mpp <= 0.55) for (const s of d.stops) {
      const p = this.at(cam, s.x, s.z, s.y)
      if (!p) continue
      const name = (en && s.en) || s.he, twins = said.get(name)
      // Two stops facing each other share one name.
      if (twins?.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 170)) { this.fade.delete('p' + s.i); continue }
      const f = `500 12px ${FONT}`, w = this.width(f, name) / 2 + 4
      const a = this.alpha('p' + s.i, !this.covered('p' + s.i, view, s.x, s.z) && this.room(p[0] - w, p[1] + 7, p[0] + w, p[1] + 23), dt)
      if (a) { if (twins) twins.push(p); else said.set(name, [p]) }
      if (a) this.text(name, p[0], p[1] + 15, f, dark ? '#e8ebf2' : '#3a3a3d', halo, a)
    }
    // Neighborhoods and towns, spaced out and quiet, under everything else.
    if (mpp > 0.45) for (const [he, en_, x, z, rank] of d.areas) {
      const name = en ? en_.toUpperCase() : he, k = `a${x},${z}`
      if (!name) continue
      const p = this.at(cam, x, z)
      if (!p) { this.fade.delete(k); continue }
      const f = `600 ${rank ? 12 : 14.5}px ${FONT}`; g.letterSpacing = en ? '1.6px' : '0.6px'
      const w = this.width(f + g.letterSpacing, name) / 2 + 14, on = rank ? mpp < 5.5 : mpp > 3.5
      const o = this.alpha(k, on && this.room(p[0] - w, p[1] - 14, p[0] + w, p[1] + 14), dt)
      if (o) { g.globalAlpha = o * 0.85; g.font = f; g.fillStyle = dark ? '#d3d9e6' : '#6f6d68'; g.fillText(name, p[0], p[1]); g.globalAlpha = 1 }
      g.letterSpacing = '0px'
    }
    // Street names follow their street.
    const rank = mpp > 16 ? -1 : mpp > 7 ? 1 : mpp > 3.4 ? 3 : mpp > 1.5 ? 4 : 8
    if (rank >= 0) for (const s of d.streets) {
      if (s[5] > rank) break
      const name = en ? s[1] : s[0]
      if (!name) continue // A few streets have no English name in the sources.
      const p = this.at(cam, s[2], s[3])
      if (!p) continue
      const q = this.at(cam, s[2] + Math.cos(s[4]) * 20 * mpp, s[3] + Math.sin(s[4]) * 20 * mpp)
      if (!q) continue
      const f = `500 ${s[5] < 4 ? 13 : 12}px ${FONT}`, w = this.width(f, name)
      let a = Math.atan2(q[1] - p[1], q[0] - p[0]); const room = s[6] * Math.hypot(q[0] - p[0], q[1] - p[1]) / (20 * mpp)
      if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI
      const bw = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * 14) / 2 + 6, bh = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * 14) / 2 + 4, k = `r${s[2]},${s[3]}`
      const o = this.alpha(k, w < room * 1.05 && !this.covered(k, view, s[2], s[3]) && this.room(p[0] - bw, p[1] - bh, p[0] + bw, p[1] + bh), dt)
      if (!o) continue
      g.save(); g.translate(p[0], p[1]); g.rotate(a); this.text(name, 0, 0, f, quiet, soft, o); g.restore()
    }
  }

  /** A train's nose: its line in a round mark that points the way, and a tag with the next station and how far it is. */
  private nose(cam: THREE.PerspectiveCamera, v: Vehicle, stop: (i: number) => string, sel: boolean, on: boolean, dark: boolean, mpp: number, dt: number, hit?: Hit) {
    const g = this.g, p = this.at(cam, v.body[0], v.body[2], v.body[1] + 3.8), q = this.at(cam, v.body[0] + Math.cos(v.a) * mpp * 10, v.body[2] + Math.sin(v.a) * mpp * 10, v.body[1] + 3.8)
    if (!p) return
    const a = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0, R = sel ? 12 : 10.5, moving = v.speed > 1.2
    const reported = v.path ? v.fixes.at(-1)! : v.s
    const here = v.route.stops.find(c => Math.abs(c.s - v.s) < 45 && Math.abs(c.s-reported)<45), next = v.route.stops.find(c => c.s > v.s + 5)
    const label = !moving && here ? t('at') + stop(here.stop) : next ? stop(next.stop) : '', far = label && !sel && (moving || !here) && next ? ` · ${distance(next.s - v.s)}` : ''
    const f = `600 13px ${FONT}`, w1 = this.width(f, label), w = (w1 + this.width(f, far)) / 2 + 11, y = p[1] - R - 24
    this.boxes.push([p[0] - R - 2, p[1] - R - 2, p[0] + R + 2, p[1] + R + 2])
    const o = this.alpha('n' + v.id, !!label && on && (sel || mpp < 3.4) && (this.room(p[0] - w, y - 14, p[0] + w, y + 13) || sel), dt)
    if (o) {
      g.globalAlpha = o * v.alpha
      g.strokeStyle = dark ? '#fff' : '#1b1c1f'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(p[0], y + 12); g.lineTo(p[0], p[1] - R); g.stroke()
      g.beginPath(); g.roundRect(p[0] - w, y - 13.5, w * 2, 27, 13.5); g.fillStyle = dark ? '#14161b' : '#ffffff'; g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 8; g.shadowOffsetY = 2; g.fill(); g.shadowColor = 'transparent'; g.shadowBlur = g.shadowOffsetY = 0
      if (sel) { g.lineWidth = 2; g.strokeStyle = v.route.agency===2?RAIL:RED; g.stroke() }
      // Name and distance are placed by hand, so the order is right in both languages.
      const rtl = lang === 'he', x0 = p[0] + (rtl ? w - 11 : 11 - w); g.font = f; g.textAlign = rtl ? 'right' : 'left'; g.direction = rtl ? 'rtl' : 'ltr'
      g.fillStyle = dark ? '#fff' : '#1b1c1f'; g.fillText(label, x0, y + 0.5); g.fillStyle = dark ? '#a7adba' : '#6b6a66'; g.fillText(far, x0 + (rtl ? -w1 : w1), y + 0.5)
      g.textAlign = 'center'; g.direction = 'inherit'
      if (hit) hit.box = [p[0] - w, y - 14, p[0] + w, p[1] + R]
    }
    g.save(); g.translate(p[0], p[1]); g.globalAlpha = v.alpha * (on ? 1 : 0.45); g.beginPath()
    if (moving) { g.rotate(a); g.moveTo(R + 5.5, 0); g.lineTo(R * 0.62, -R * 0.78); g.arc(0, 0, R, -0.9, 0.9, true); g.closePath() } else g.arc(0, 0, R, 0, 7)
    g.fillStyle = v.route.agency===2?RAIL:RED; g.strokeStyle = '#fff'; g.lineWidth = sel ? 4.5 : 3; g.stroke(); g.fill(); g.restore()
    g.font = `600 12px ${FONT}`; g.globalAlpha = v.alpha; g.fillStyle = '#fff'; g.fillText(v.route.short, p[0], p[1] + 0.5,19); g.globalAlpha = 1
  }

  pick(x: number, y: number, touch: boolean): Hit | undefined {
    let best: Hit | undefined, bd = Infinity
    for (const h of this.hits) {
      const p = h.path, r = h.r + (touch ? 8 : 0)
      let d = Math.hypot(p[0] - x, p[1] - y)
      for (let i = 2; i < p.length; i += 2) {
        const dx = p[i] - p[i - 2], dy = p[i + 1] - p[i - 1], u = Math.min(1, Math.max(0, ((x - p[i - 2]) * dx + (y - p[i - 1]) * dy) / (dx * dx + dy * dy || 1)))
        d = Math.min(d, Math.hypot(p[i - 2] + dx * u - x, p[i - 1] + dy * u - y))
      }
      if (h.box && x > h.box[0] && x < h.box[2] && y > h.box[1] && y < h.box[3]) d = 0
      // A vehicle beats a stop under the same finger.
      const score = d - (h.kind === 'vehicle' ? 5 : 0)
      if (d < r && score < bd) { best = h; bd = score }
    }
    return best
  }
}
