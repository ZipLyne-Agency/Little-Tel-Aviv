/** How buildings are dressed. The worker lays out bays, floors and balconies by these rules; the shader paints them and the balconies are built to match. */
export const Kind = { White: 0, Housing: 1, House: 2, Office: 3, Tower: 4, Works: 5, Public: 6 }
/** Usual width of a bay and height of a floor, in metres. */
const BAY = [3.4, 3.3, 3.1, 3.2, 3.7, 5.2, 3.5], FLOOR = [3.2, 3.1, 3.3, 3.7, 3.3, 4.8, 3.8]
export const floorsOf = (kind: number, h: number) => Math.min(120, Math.max(1, Math.round(h / FLOOR[kind])))
export const baysOf = (kind: number, wall: number) => wall < 1.7 ? 0 : Math.min(63, Math.max(1, Math.round(wall / BAY[kind])))
/** Which bays of a wall have balconies: from the first to before the second, all of them or two in every three. */
export function balconies(kind: number, bays: number, facing: number, r: number): [from: number, to: number, gaps: number] {
  if (bays < 1 || kind === Kind.House && (r > 0.3 || !facing) || kind === Kind.Office || kind === Kind.Works || kind === Kind.Public) return [0, 0, 0]
  if (kind === Kind.White) { if (!facing && r > 0.45) return [0, 0, 0]; const w = Math.max(1, Math.round(bays * 0.45)); return r < 0.4 ? [0, w, 0] : r < 0.7 ? [bays - w, bays, 0] : [Math.floor((bays - w) / 2), Math.floor((bays - w) / 2) + w, 0] }
  if (kind === Kind.Tower) return r < 0.6 ? [0, bays, 1] : [Math.floor(bays / 4), bays - Math.floor(bays / 4), 0]
  if (!facing && r > 0.6) return [0, 0, 0]
  return bays < 4 ? [0, Math.min(bays, 1 + Math.floor(r * 2)), 0] : r < 0.6 ? [0, bays, 1] : [1, bays - 1, 0]
}

/** Paint of a building, relative to a white wall. */
export const COAT = `float h11(float p){ p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
vec3 coat(float kind, float seed) {
  float r = h11(seed + 3.0), v = mix(0.94, 1.05, h11(seed + 11.0));
  if (kind < 0.5) return v * (r < 0.55 ? vec3(1.10, 1.08, 1.03) : r < 0.8 ? vec3(1.04, 0.98, 0.86) : vec3(0.96, 0.89, 0.76));
  if (kind < 1.5) return v * (r < 0.28 ? vec3(1.04, 0.98, 0.86) : r < 0.5 ? vec3(0.92, 0.81, 0.66) : r < 0.64 ? vec3(0.78, 0.79, 0.80) : r < 0.86 ? vec3(1.06, 1.05, 1.01) : vec3(0.98, 0.82, 0.70));
  if (kind < 2.5) return v * (r < 0.22 ? vec3(1.02, 0.82, 0.52) : r < 0.38 ? vec3(1.0, 0.72, 0.60) : r < 0.48 ? vec3(0.74, 0.88, 0.70) : r < 0.58 ? vec3(0.66, 0.82, 0.93) : r < 0.82 ? vec3(1.05, 0.97, 0.82) : vec3(1.08, 1.06, 1.02));
  if (kind < 3.5) return v * (r < 0.5 ? vec3(0.62, 0.68, 0.74) : vec3(0.95, 0.96, 0.97));
  if (kind < 4.5) return v * (r < 0.65 ? vec3(1.08, 1.07, 1.05) : r < 0.85 ? vec3(0.95, 0.88, 0.77) : vec3(0.72, 0.74, 0.77));
  if (kind < 5.5) return v * (r < 0.6 ? vec3(0.82, 0.84, 0.86) : vec3(0.90, 0.83, 0.72));
  return v * (r < 0.7 ? vec3(1.03, 0.90, 0.68) : vec3(1.02, 0.99, 0.93));
}`
/** Awnings and shop signs. */
export const AWNING = `vec3 cloth(float r) { return r < 0.2 ? vec3(0.72, 0.16, 0.13) : r < 0.38 ? vec3(0.10, 0.34, 0.26) : r < 0.55 ? vec3(0.10, 0.24, 0.42) : r < 0.72 ? vec3(0.86, 0.80, 0.68) : r < 0.86 ? vec3(0.88, 0.52, 0.12) : vec3(0.16, 0.17, 0.19); }`
