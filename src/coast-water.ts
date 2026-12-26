import * as THREE from 'three'
import { finish, OVER } from './works.ts'

// [south, east] in city metres. Western water/sand intersections in ground.bin,
// sampled every 2 m and simplified to a 65 cm tolerance. Leave the port and marina open.
const beaches = [
  [-2690,-1931.3,-2626,-1951,-2604,-1902.7,-2602,-1899.2,-2576,-1868.8,-2544,-1852.5,-2514,-1833.8,-2474,-1824.5,-2460,-1823.2,-2412,-1828.6,-2400,-1835],
  [-2260,-2028.8,-2258,-2014.6,-2256,-2001.9,-2242,-1976.3,-2218,-1951.7,-2184,-1933,-2110,-1925],
  [-1600,-2091.6,-1556,-2117.3,-1554,-2119.5,-1528,-2165.3,-1526,-2198.9,-1524,-2207.6,-1500,-2174.5,-1468,-2157.8,
    -1408,-2159.4,-1364,-2178.9,-1318,-2210.6,-1306,-2227.5,-1304,-2229.5,-1274,-2231.8,-1226,-2212,-1134,-2232.3,
    -1092,-2255.8,-1052,-2275.4,-1014,-2298.1,-932,-2303,-892,-2322.6,-890,-2324.3,-840,-2376.4,-838,-2393.9,-828,-2394.8,
    -820,-2377.2,-810,-2365.4,-798,-2356.1,-756,-2344.6,-700,-2346.8,-652,-2366.2,-590,-2409.5,-588,-2411.4,-568,-2446.6,
    -566,-2448.2,-524,-2455,-460,-2449.5,-372,-2487.8,-346,-2521.8,-312,-2503.5,-310,-2503.2,-244,-2518.5,-202,-2525.7,
    -100,-2559.3,12,-2560.4,72,-2582.1,74,-2583.5,96,-2602.4,120,-2640.2],
  [880,-2857.5,1110,-2996.7,1140,-2996.9,1168,-3007.4,1324,-3084.5,1372,-3121.8,1452,-3188.9,1500,-3246.8],
]

export function shore(z: number) {
  for (const line of beaches) {
    if (z < line[0]) continue
    for (let i = 2; i < line.length; i += 2) {
      if (z <= line[i]) return THREE.MathUtils.lerp(line[i - 1], line[i + 1], (z - line[i - 2]) / (line[i] - line[i - 2]))
    }
  }
  throw new RangeError('Outside mapped beach at z=' + z)
}

// One repeating noise field with hardware filtering and mipmaps. World metres
// drive the small ripples, distance to the curving waterline drives the surf.
function grain() {
  const bytes = new Uint8Array(128 * 128)
  let seed = 189
  for (let i = 0; i < bytes.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    bytes[i] = seed >>> 24
  }
  const texture = new THREE.DataTexture(bytes, 128, 128, THREE.RedFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.generateMipmaps = true
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

function ribbon(detailed:boolean) {
  const xyz: number[] = [], uv: number[] = [], indices: number[] = []
  const widths = detailed ? [-5,0,2,4,6,8,10,12,14,16,18,20,22,24,26,28,30,32,35,40,50,80,580] : [-5,580]
  for (const line of beaches) {
    const start = line[0], end = line[line.length - 2]
    const row = (z:number, x:number) => {
      for (let i=0;i<widths.length;i++) {
        const d = widths[i], j = xyz.length/3, k = j-widths.length
        xyz.push(x - d, 0, z)
        uv.push(d, z - start, end - z)
        if (z>start && i>0) indices.push(k-1,k,j-1,j-1,k,j)
      }
    }
    row(start,line[1])
    for (let i=2;i<line.length;i+=2) {
      const count = detailed ? Math.ceil((line[i]-line[i-2])/4) : 1
      for (let j=1;j<=count;j++) {
        row(THREE.MathUtils.lerp(line[i-2],line[i],j/count), THREE.MathUtils.lerp(line[i-1],line[i+1],j/count))
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3))
  g.setAttribute('beach', new THREE.Float32BufferAttribute(uv, 3))
  g.setIndex(indices)
  return g
}

export function surf() {
  const flat = ribbon(false), waves = ribbon(true)
  const uniforms = { grain: { value: grain() }, clock: { value: 0 }, night: { value: 0 }, weather: { value: 0 }, breeze: { value: 0 } }
  const mat = new THREE.ShaderMaterial({
    ...OVER, uniforms, depthWrite: false, depthTest: false,
    vertexShader: `
      attribute vec3 beach;
      uniform float clock, breeze;
      varying vec3 coast;
      varying vec2 world;
      void main(){
        coast = beach;
        world = position.xz;
        float d = beach.x;
        float phase = .56*d + clock*1.54 + sin(world.y*.048 + clock*.25) + .84*sin(.141*world.y + .73*clock);
        float wave = (.5 + .5*sin(phase)) * smoothstep(0., 6., d) * (1.-smoothstep(17., 45., d));
        vec3 p = position;
        p.y += (.16 + .22*breeze)*wave*wave;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: finish(`
      varying vec3 coast;
      varying vec2 world;
      uniform sampler2D grain;
      uniform float clock, night, weather, breeze;
      float field(vec2 p) { return texture2D(grain, p * (1. / 128.)).r; }
      void main(){
        float d = coast.x, t = clock;
        float range = distance(cameraPosition, vec3(world.x, 0., world.y));
        float edge = smoothstep(0., 60., min(coast.y, coast.z)) * (1. - smoothstep(185., 575., d));
        float closeUp = 1. - smoothstep(190., 860., range);
        float bank = field(world * .046 + vec2(-.08*t, .04*t));
        float chop = field(world * vec2(.48,.21) - vec2(.67*t, .21*t));
        float ripple = field(world * vec2(2.55, .92) - vec2(1.58*t, .46*t));
        float crossSea = field(world * vec2(3.34, 1.68) + vec2(.84*t, -.48*t));
        float spray = ripple * crossSea;
        float shoal = smoothstep(-1., 27., d + 5. * bank);
        vec3 blue = mix(vec3(.32,.80,.70), vec3(.027,.54,.55), shoal);
        blue = mix(blue, vec3(.018,.265,.45), smoothstep(26., 160., d + 19.*bank));
        blue *= .90 + .19*bank + .105*chop + closeUp*.12*(ripple-.5);
        float roll = .84*sin(.141*world.y + .73*t) + (chop-.5)*.66 + (bank-.5)*2.4;
        float wash = d + 1.35 + .93*sin(t*1.43 + world.y*.077) + .62*roll;
        float swash = 1. - smoothstep(.04, .56, abs(wash));
        float phase = .56*d + t*1.54 + roll + sin(world.y*.048 + .25*t);
        float crest = smoothstep(.865, .997, sin(phase));
        float lace = smoothstep(.35, .72, .55*chop + .45*ripple);
        float foam = swash + (1.-smoothstep(.2, 3., wash)) * (.22 + .55*lace);
        foam += crest * (.18 + .74*lace) * (1.-smoothstep(6., 39. + breeze*17., d));
        blue = mix(blue, vec3(.92, 1., .98), clamp(foam,0.,1.));
        float flash = smoothstep(.54, .76, spray + .07*chop) * closeUp;
        blue += vec3(1.7,1.56,1.2) * flash * (1.-weather) * smoothstep(0., 6., d);
        blue = mix(blue, vec3(.15,.29,.34), .56*weather);
        blue *= mix(vec3(1.), vec3(.105,.17,.27), night);
        float tide = smoothstep(-.17, .12, wash);
        vec3 wet = mix(vec3(.48,.39,.255), vec3(.085,.10,.14), night);
        float opacity = mix(.58*smoothstep(-5.,-2.,d), .965, tide);
        gl_FragColor = vec4(mix(wet, blue, tide), opacity*edge*(1.-smoothstep(1800.,5600.,range)));
      }`),
  })
  const mesh = new THREE.Mesh(flat, mat)
  mesh.renderOrder = 2.75
  return { mesh, uniforms, flat, waves }
}
