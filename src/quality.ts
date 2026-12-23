export interface Tier { name: 'low' | 'medium' | 'high'; ratio: number; pixels: number; fps: number; range: number; walls: number; balconies: number; trees: number; shadow: number; ao: boolean; smooth: boolean }
export const TIERS: Tier[] = [
  { name: 'low', ratio: 1.5, pixels: 1.3e6, fps: 30, range: 2200, walls: 1300, balconies: 260, trees: 900, shadow: 0, ao: false, smooth: false },
  { name: 'medium', ratio: 2, pixels: 2.4e6, fps: 60, range: 3500, walls: 2200, balconies: 520, trees: 1600, shadow: 1024, ao: false, smooth: true },
  { name: 'high', ratio: 2, pixels: 4.2e6, fps: 60, range: 6000, walls: 4500, balconies: 900, trees: 3000, shadow: 2048, ao: true, smooth: true },
]
export function firstTier(renderer: string): number {
  const q = new URLSearchParams(location.search).get('q'), i = TIERS.findIndex(t => t.name === q)
  if (i >= 0) return i
  if (/swiftshader|llvmpipe|software/i.test(renderer)) return 0
  const cores = navigator.hardwareConcurrency || 4
  if (matchMedia('(pointer: coarse)').matches) return cores >= 6 ? 1 : 0
  return cores >= 8 ? 2 : cores >= 4 ? 1 : 0
}
