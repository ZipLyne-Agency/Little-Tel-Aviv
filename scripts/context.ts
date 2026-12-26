/** Public infrastructure and aggregate ticket validations. Run manually when refreshing the network. */
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as sleep} from 'node:timers/promises'
import {toX,toZ} from '../src/shared/geo.ts'
const base='https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/'
async function json(url:string){
  const r=await fetch(url,{signal:AbortSignal.timeout(25000),redirect:'error'})
  if(!r.ok)throw Error('HTTP '+r.status+' '+url.slice(0,78))
  return r.json()
}
const out:Record<string,unknown[]>={}
for(const layer of [577,860,602,992,993,995,870,691]){
  const rows:unknown[]=[]
  const {features}=await json(base+layer+'/query?where=1%3D1&outFields=*&outSR=4326&f=geojson')
  if(!features?.length||features.length>=2000)throw Error('Missing or incomplete layer '+layer)
  for(const {geometry:g,properties:p} of features){
    if(!g)continue
    const name=p.Line??p.line??p.address0??p.address??p.restriction??p.shem_mikta??p.Name??p.name??''
    const lines=g.type==='Point'?[[g.coordinates]]:g.type==='LineString'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates.flat():g.coordinates
    for(const coords of lines){
      const xy=coords.flatMap(([lon,lat]:number[])=>[Math.round(toX(lon)),Math.round(toZ(lat))])
      if(!xy.every(Number.isFinite))throw Error('Bad geometry')
      rows.push([String(name),...xy])
    }
  }
  console.log(layer,features.length,rows.length,Object.keys(features[0].properties).join(','))
  out[layer]=rows
  await sleep(500)
}
writeFileSync('public/data/infrastructure.json',JSON.stringify(out))
const resource='3ad014c3-e0a6-4ba0-9b2b-12a29d273512'
const stops:number[]=[...new Set<number>(JSON.parse(readFileSync('public/data/stops.json','utf8')).map(([id]:string[])=>Number(id)).filter(Number.isSafeInteger))]
const counts:Record<number,number[]>={}
for(let i=0;i<stops.length;i+=160){
  const filters={month_key:11,StationId:stops.slice(i,i+160)}
  const {result}=await json('https://data.gov.il/api/3/action/datastore_search?'+new URLSearchParams({resource_id:resource,filters:JSON.stringify(filters),limit:'2000'}))
  if(!result||result.records.length!==result.total)throw Error('Incomplete validations at '+i)
  for(const row of result.records){
    const period=[4,6,9,12,15,19,24].indexOf(parseInt(row.LowOrPeakDescFull))
    if(period<0||row.month_key!==11||row.year_key!==2026||!filters.StationId.includes(row.StationId))throw Error('Invalid validation')
    const values=counts[row.StationId]??=Array(7).fill(0)
    for(let j=1;j<=30;j++)values[period]+=row['day_'+j]??0
  }
  console.log('November',i,result.total)
  await sleep(850)
}
writeFileSync('public/data/ridership.json',JSON.stringify(counts))
