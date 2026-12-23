import * as THREE from 'three'

const NONE = new Uint8Array(0)
/** Lets go of the arrays behind a shape once the graphics chip has its own copy. For shapes that never change. */
export function release<T extends THREE.BufferGeometry>(g: T, ...more: THREE.BufferAttribute[]): T {
  const drop = (a: { array: unknown; onUpload(f: () => void): unknown }) => { a.onUpload(() => { a.array = NONE }) }
  for (const a of [...Object.values(g.attributes), ...more]) drop(a instanceof THREE.InterleavedBufferAttribute ? a.data : a as THREE.BufferAttribute)
  if (g.index) drop(g.index)
  return g
}
