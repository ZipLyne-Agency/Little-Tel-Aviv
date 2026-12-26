import type { Group } from 'three'

/** Map coordinates and roof heights match the baked models. The era is an
 * illustrative reveal cue for this particular model, not a construction record. */
function site(id: string, he: string, en: string, x: number, z: number, height: number, radius: number, era: number) {
  const name: [string, string] = [he, en]
  return { id, name, x, z, height, radius, era }
}

export const places = [
  site('azrieli-round', 'מגדל עזריאלי העגול', 'Azrieli Round Tower', 150.7, -497, 191.2, 23, 1999),
  site('jaffa-clock-tower', 'מגדל השעון ביפו', 'Jaffa Clock Tower', -3181.5, 1659.5, 26.1, 5, 1909),
  site('bloomfield', 'אצטדיון בלומפילד', 'Bloomfield Stadium', -2681.5, 2021.7, 39, 102, 2019),
  site('shalom-meir', 'מגדל שלום מאיר', 'Shalom Meir Tower', -1914, 641.5, 140, 64, 1965),
  site('habima', 'תיאטרון הבימה', 'Habima Theatre', -1034, -310, 27.4, 44, 2012),
  site('tel-aviv-museum', 'מוזיאון תל אביב לאמנות', 'Tel Aviv Museum of Art', -362, -830, 20, 96, 2011),
  site('azrieli-sarona', 'מגדל עזריאלי שרונה', 'Azrieli Sarona Tower', -106, -224, 239.4, 69, 2017),
  site('azrieli-spiral', 'מגדל הספירלה', 'Azrieli Spiral concept', 234, -645.5, 351.6, 70, 2027),
  site('great-synagogue', 'בית הכנסת הגדול', 'Great Synagogue', -1677.6, 622.3, 29.7, 35, 1926),
  site('hassan-bek', 'מסגד חסן בק', 'Hassan Bek Mosque', -2508, 402, 37.6, 24, 1916),
  site('marganit', 'מגדל מרגנית', 'Marganit Tower', -214, -548, 166, 27, 1987),
  site('moshe-aviv', 'מגדל משה אביב', 'Moshe Aviv Tower', 1296.3, -1490, 235, 61, 2001),
  site('dizengoff-center', 'דיזנגוף סנטר', 'Dizengoff Center', -1420, -585, 122.2, 128, 1986),
  site('reading', 'תחנת הכוח רדינג', 'Reading Power Station', -1080, -3850, 153.5, 150, 1970),
  site('central-bus-station', 'התחנה המרכזית החדשה', 'Central Bus Station', -985, 1600, 31.6, 190, 1993),
  site('azrieli-triangle', 'מגדל עזריאלי המשולש', 'Azrieli Triangular Tower', 165, -425, 181, 32, 1999),
  site('azrieli-square', 'מגדל עזריאלי המרובע', 'Azrieli Square Tower', 222.2, -503.4, 166, 28, 2007),
  site('azrieli-mall', 'קניון עזריאלי', 'Azrieli Mall', 184, -520, 39.8, 135, 1998),
  site('diamond-tower', 'מגדל היהלום', 'Diamond Tower', 1145, -1541, 128, 32, 1992),
  site('exchange-offices', 'מגדל המשרדים אקסצ׳יינג׳', 'Exchange Offices', 1403, -1412, 200.5, 40, 2025),
  site('exchange-homes', 'מגדל המגורים אקסצ׳יינג׳', 'Exchange Residences', 1390, -1378, 207.2, 45, 2025),
]

export type Place = typeof places[number]
export interface ExhibitionData { buffer: ArrayBuffer; tiles: number[][]; modelled: [number, number][]; ground?: Group }

/** Walk only nearby tiles. Rings are returned in local metres. Never transfer
 * or mutate the buffers, which the live city continues to use. */
export function footprints(data: ExhibitionData, cx: number, cz: number, half: number,
  visit: (ring: number[], height: number, x: number, z: number, seed: number) => void) {
  for (const [tile, [tx, tz, count, points, offset]] of data.tiles.entries()) {
    if (Math.max(Math.abs(tx - cx), Math.abs(tz - cz)) > half + 500) continue
    const sizes = new Uint16Array(data.buffer, offset, count)
    const heights = new Uint16Array(data.buffer, offset + count * 2, count)
    const xy = new Int16Array(data.buffer, offset + count * 4, points * 2)
    const skip = new Set(data.modelled.filter(([i]) => i === tile).map(([, i]) => i))
    let end = 0
    for (let i = 0; i < count; i++) {
      const start = end
      end += sizes[i] * 2
      if (skip.has(i) || sizes[i] < 3) continue
      const ring: number[] = []
      let x = 0, z = 0
      for (let j = start; j < end; j += 2) {
        const u = tx - cx + xy[j] / 10, v = tz - cz + xy[j + 1] / 10
        if (Math.max(Math.abs(u), Math.abs(v)) > half) break
        ring.push(u, v)
        x += u
        z += v
      }
      if (ring.length === end - start) visit(ring, heights[i] & 255, x / sizes[i], z / sizes[i], (Math.imul(i + 37, 2654435761) ^ tile) >>> 0)
    }
  }
}
