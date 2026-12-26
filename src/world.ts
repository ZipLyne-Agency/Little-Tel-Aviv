import type * as THREE from 'three'
import type { Vehicle } from './live.ts'

/** Seconds on the same stoppable clock for every animated layer. Distances in metres. */
export interface WorldFrame {
  time:number
  dt:number
  hour:number
  night:number
  rain:number
  wind:number
  cloud:number
  storm:boolean
  haze?:number
  target:THREE.Vector3
  camera:THREE.PerspectiveCamera
  dist:number
  low:boolean
  vehicles:Map<string,Vehicle>
}
