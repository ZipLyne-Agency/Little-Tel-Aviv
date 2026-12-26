import * as THREE from 'three'
import { Miniatures, base } from './heritage-model.ts'
import { footprints, type ExhibitionData } from './heritage-sites.ts'
import { shown } from './height.ts'

export const atlas = { x: -1600, z: 250, half: 2100 }
const { half } = atlas
// Local coastline silhouette, with the headland and old port at the southern end.
function shore(z: number) {
  return -1020 - .34 * z - 230 * Math.exp(-(((z - 1590) / 225) ** 2)) + 26 * Math.sin(z / 142)
}

/** A folded paper relief. The sculpted dunes ease down as the city fills in.
 * A separate strip keeps the breakers on the waterline as the relief changes. */
function landscape(group: THREE.Group) {
  const positions: number[] = [], colors: number[] = [], flat: number[] = [], indices: number[] = []
  const n = 84, row = n + 5
  const c = new THREE.Color()
  for (let j = 0; j <= n; j++) {
    const z = half * (2 * j / n - 1), edge = shore(z)
    for (let i = 0; i < row; i++) {
      const x = i < 4 ? [-half, edge - 100, edge - 18, edge][i] : edge + 35 + (half - edge - 35) * (i - 4) / n
      const wave = .5 + .25 * Math.sin(.013 * x + .009 * z + Math.sin(z * .012)) + .25 * Math.cos(.032 * x + .019 * z)
      const hill = i < 5 ? 0 : 60 * wave ** 2 * THREE.MathUtils.smoothstep(Math.hypot(x + 310, z - 480), 350, 780)
        * (1 - THREE.MathUtils.smoothstep(z, 1050, 1800))
      const y = i < 3 ? 3 : 5
      flat.push(x, y, z)
      positions.push(x, y + hill, z)
      c.setHex(i < 4 ? [0x3786a1, 0x5ab7bc, 0xc7efde, 0xfff6df][i] : 0xf1d79e)
      if (i >= 4) c.multiplyScalar(.92 + .12 * wave)
      colors.push(c.r, c.g, c.b)
      if (i && j) {
        const k = j * row + i
        indices.push(k - row - 1, k - 1, k, k - row - 1, k, k - row)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const flatGeometry = new THREE.BufferGeometry()
  flatGeometry.setAttribute('position', new THREE.Float32BufferAttribute(flat, 3))
  flatGeometry.setIndex(indices)
  flatGeometry.computeVertexNormals()
  g.morphAttributes.position = [flatGeometry.attributes.position]
  g.morphAttributes.normal = [flatGeometry.attributes.normal]
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
  const mesh = new THREE.Mesh(g, mat)
  mesh.receiveShadow = true
  group.add(mesh)
  return (year: number) => { mesh.morphTargetInfluences![0] = THREE.MathUtils.smoothstep(year, 1909, 1940) }
}

function founders(group: THREE.Group) {
  const lots = new Miniatures()
  // Six rows of eleven survey plots, prior to the first houses.
  for (let row = 0; row < 6; row++) for (let col = 0; col < 11; col++) {
    const x = -560 + col * 48, z = 315 + row * 52 + (row >= 3 ? 32 : 0)
    lots.put('box', 0xd3a566, x, 6, z, 42, 2, 46)
    lots.put('box', 0xffebbe, x, 7, z, 37, 2, 41)
    lots.put('box', 0x864728, x - 16, 15, z - 17, 2.4, 14, 2.4)
    lots.put('box', 0xc75e30, x - 12, 21, z - 17, 9, 5, 1.8)
    const arrival = 1910 + (row * 11 + col) % 9
    lots.put('box', 0xfff1ce, x, 16, z, 25, 16, 28, 0, arrival)
    lots.put('roof', 0xc26d45, x, 29, z, 29, 10, 31, 0, arrival)
  }
  const reveal = lots.build(group)
  return (year: number) => { group.visible = year < 1924; reveal(year) }
}

// A diagram above the model. These curves and the stop dots are illustrative,
// not surveyed alignments, service guarantees or opening dates.
function transit(group: THREE.Group, color: number, path: number[][], start: number, metro=false) {
  const points = path.map(([x, z]) => new THREE.Vector3(x, 94, z))
  const curve = new THREE.CatmullRomCurve3(points)
  const ink = new THREE.MeshBasicMaterial({ color })
  const route = new THREE.Group()
  route.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 72, 9, 6), ink))
  const beads = new Miniatures()
  for (const p of points) {
    beads.put('disc', color, p.x, 94, p.z, 58, 19, 58)
    beads.put('disc', 0xfff9e9, p.x, 106, p.z, 36, 8, 36)
    beads.put('box', color, p.x, 49, p.z, 5, 88, 5)
  }
  beads.build(route)
  const train = new THREE.Group(), body=new THREE.MeshBasicMaterial({color:0xfff7db})
  if(metro){
    train.name='Metro concept'
    const carriage=new THREE.BoxGeometry(31,43,30)
    for(const i of [-1,0,1]){
      const car=new THREE.Mesh(carriage,body)
      car.position.y=i*49
      train.add(car)
    }
  }else train.add(new THREE.Mesh(new THREE.CapsuleGeometry(14,55,4,8),body))
  const up = new THREE.Vector3(0, 1, 0), tangent = new THREE.Vector3()
  route.add(train)
  group.add(route)
  return (year: number, time: number) => {
    route.visible = year >= start
    if (!route.visible) return
    const u = .5 - .5 * Math.cos(time * .29 + start)
    curve.getPointAt(u, train.position)
    train.position.y += 15
    train.quaternion.setFromUnitVectors(up, curve.getTangentAt(u, tangent))
  }
}

export function historyModel(group: THREE.Group, data?: ExhibitionData) {
  const batch = new Miniatures()
  base(batch, half)
  const relief = landscape(group)
  const parcels = new THREE.Group()
  group.add(parcels)
  const lots = founders(parcels)
  // Short whitecaps, fishing boats and a grove on the landward side of Jaffa.
  for (let i = 0; i < 105; i++) {
    const z = (i * 739 % 3900) - 1950, x = -1970 + (shore(z) + 1900) * ((i * 61 % 101) / 101)
    batch.put('box', 0xb1e6e1, x, 5, z, 10, 2, 35 + (i % 5) * 10, .32)
    if (i % 12 === 0) {
      batch.put('leaf', 0x90452b, x, 12, z, 38, 25, 95, .32)
      batch.put('box', 0x805437, x, 55, z, 4, 94, 4)
      batch.put('roof', 0xfff2d6, x, 60, z, 6, 80, 66, .32)
    }
  }
  for (let i = 0; i < 150; i++) {
    const x = -1300 + (i % 15) * 29, z = 1390 + Math.floor(i / 15) * 32
    batch.put('leaf', i % 2 ? 0x819551 : 0x697f50, x, 18, z, 34, 41, 34)
  }
  // Map footprints supply the position, orientation and scale. Construction
  // dates are absent. Model growth outward from Jaffa and Ahuzat Bayit.
  if (data) footprints(data, atlas.x, atlas.z, half - 32, (ring, height, x, z, seed) => {
    if (x < shore(z) + 35) return
    const oldPort = Math.hypot(x + 1640, z - 1500)
    const distance = Math.min(Math.hypot(x + 310, z - 480), oldPort * 1.5)
    let year = oldPort < 335 ? 1909 : 1911 + Math.floor(distance / 34 + seed % 21)
    if (height > 28) year = Math.max(year, 1958 + seed % 53)
    if (height > 65) year = Math.max(year, 1980 + seed % 47)
    if (x > -610 && x < -30 && z > 265 && z < 675) year = Math.max(year, 1924)
    let longest = 0, a = 0, area = 0
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length, dx = ring[j] - ring[i], dz = ring[j + 1] - ring[i + 1]
      area += ring[i] * ring[j + 1] - ring[j] * ring[i + 1]
      const len = Math.hypot(dx, dz)
      if (len > longest) { a = Math.atan2(-dz, dx); longest = len }
    }
    if (!longest || !area) return
    const w = longest * .92, d = Math.min(90, Math.abs(area) * .45 / longest)
    const h = shown(height) * 1.65
    const paint = height > 45 ? 0x84a6af : [0xf2e6d0, 0xe9dac0, 0xfff8e6, 0xd9cfba][seed % 4]
    batch.put('box', paint, x, h / 2 + 5, z, w, h, d, a, Math.min(2026, year))
    if (year < 1930) batch.put('roof', 0xb66b47, x, h + 9, z, w + 1, 9, d + 1, a, year)
  })
  // A succession of speculative stepped towers along the eastern corridor.
  for (let i = 0; i < 24; i++) {
    const x = 1170 + i * 117 % 780, z = -1750 + i * 149
    const height = 160 + i * 73 % 295, year = 2027 + i % 14
    for (let j = 0; j < 4; j++) {
      const w = 65 - j * 8
      batch.put('box', 0x4ba69c, x, 5 + (j + .5) * height / 4, z, w, height / 4, w, .28, year)
      batch.put('box', 0xcdf1ba, x, 5 + (j + 1) * height / 4, z, w + 6, 6, w + 6, .28, year)
    }
  }
  const red = transit(group, 0xd83f38, [[-1550, 2010], [-1380, 1400], [-960, 800], [-130, 550], [970, 90], [1530, -430], [1830, -1320], [2030, -1750]], 2023)
  const green = transit(group, 0x109763, [[-460, 2020], [-390, 1100], [-190, 520], [80, -400], [120, -980], [310, -2000]], 2027)
  const purple = transit(group, 0x9547c6, [[2020, -1510], [1420, -1130], [420, -860], [-120, -650], [-430, -125], [-125, 580], [1130, 1090], [2020, 1250]], 2027)
  const metro = transit(group, 0x1665af, [[-1270,1780],[-725,1030],[140,625],[1020,0],[1520,-1120],[1550,-2030]], 2035,true)
  const reveal = batch.build(group)
  return (year: number, time: number) => {
    relief(year); lots(year); reveal(year)
    red(year, time); green(year, time); purple(year, time); metro(year, time)
  }
}
