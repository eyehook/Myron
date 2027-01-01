import {BufferGeometry,BufferAttribute,Vector3} from './three/three.module.min.js'
import {buildTopology,replaceTopology} from './topology.js'
import {includeVertex,setSymmetry} from './precision.js'
import {operate} from './objects.js'

// Use the same effective selection for menu filtering and execution. Insert
// partners together so exact pairs contribute to both sums in the same order.
function plan(app,action){
  const {mesh,selection,history,model}=app
  if(!mesh?.selectedVertices?.size || mesh.isGroup || selection?.length!==1 ||
     selection[0]!==mesh || !mesh.node.parent || !model.meshes.includes(mesh) ||
     app.busy || history.locked) return null
  const selected=new Set()
  for(const v of mesh.selectedVertices){
    if(mesh.vertices[v.id]!==v || v.owner) return null
    selected.add(v)
    const id=mesh.pairs?.[v.id]
    if(id>=0){
      const mate=mesh.vertices[id]
      if(!mate || mate.owner || mesh.pairs[id]!==v.id) return null
      selected.add(mate)
    }
  }
  if(action==='deleteVertices') return {selected}
  if(action!=='mergeVertices' || selected.size<2) return null
  if(!mesh.pairs) return {groups:[selected]}
  const axis=mesh.symmetry.toLowerCase()
  for(const v of selected) if(mesh.pairs[v.id]===v.id) return {groups:[selected],project:axis}
  const positive=[],negative=[]
  for(const v of selected){
    if(v.p[axis]===0) return null
    if(v.p[axis]>0) positive.push(v)
    else negative.push(v)
  }
  if(positive.length<2 && negative.length<2) return null
  return {groups:[positive,negative].filter(side=>side.length)}
}

export function canEditVertices(app,action){
  return !!plan(app,action)
}

function remap(mesh,operation){
  const changes=new Map(),results=new Set()
  let next=mesh.nextLogicalId
  if(operation.selected){
    for(const v of operation.selected) changes.set(v,null)
  }else for(const group of operation.groups){
    // Incremental mean keeps a coincident set at its exact position.
    const p=new Vector3(),delta=new Vector3()
    let count=0,one
    for(const v of group){
      one=v
      count++
      p.addScaledVector(delta.subVectors(v.p,p),1/count)
    }
    if(!Number.isFinite(p.lengthSq())) throw Error('Invalid merge position')
    if(operation.project) p[operation.project]=0
    const record=count===1?one:{logicalId:next++,p}
    results.add(record.logicalId)
    if(count>1) for(const v of group) changes.set(v,record)
  }
  return {changes,results,next}
}

const ab=new Vector3(),ac=new Vector3(),a32=new Vector3(),b32=new Vector3(),c32=new Vector3()
function flat(a,b,c){
  ab.subVectors(b,a)
  ac.subVectors(c,a)
  const tolerance=Number.EPSILON*16
  const limit=tolerance*tolerance*ab.lengthSq()*ac.lengthSq()
  return ab.cross(ac).lengthSq()<=limit
}
function rounded(out,p){
  return out.set(Math.fround(p.x),Math.fround(p.y),Math.fround(p.z))
}
function connectivity(a,b,c){
  const lo=Math.min(a,b,c),hi=Math.max(a,b,c)
  return lo+'|'+(a+b+c-lo-hi)+'|'+hi
}

function survivingFaces(mesh,changes){
  const seen=new Map(),keep=new Uint8Array(mesh.triangles.length)
  let count=0
  const redirect=v=>changes.has(v)?changes.get(v):v
  for(const [i,{vs,normal}] of mesh.triangles.entries()){
    const [x,y,z]=vs,a=redirect(x),b=redirect(y),c=redirect(z)
    if(!a || !b || !c || a===b || b===c || c===a) continue
    if(a!==x || b!==y || c!==z){
      if(flat(a.p,b.p,c.p) || flat(rounded(a32,a.p),rounded(b32,b.p),rounded(c32,c.p))) continue
      // First original connectivity wins a new collision. Keep all faces
      // already sharing that connectivity, including intentional back faces.
      const key=connectivity(a.logicalId,b.logicalId,c.logicalId)
      const original=connectivity(x.id,y.id,z.id)
      if(seen.has(key) && seen.get(key)!==original) continue
      seen.set(key,original)
    }else if(normal.lengthSq()===0) continue
    keep[i]=1
    count++
  }
  return count?keep:null
}

// Compact by original render index, never by logical ID or position. Copy
// attribute bytes directly, including normalized and interleaved data.
function compact(input,first,keep,slots,changes,records,fans){
  const g=new BufferGeometry(),indices=[],used=[],offsets=[]
  const mapping=new Map()
  for(let i=0;i<input.index.count;i+=3){
    offsets.push(indices.length)
    if(!keep[first+i/3]) continue
    for(let j=i;j<i+3;j++){
      const old=input.index.getX(j)
      if(!mapping.has(old)){
        mapping.set(old,used.length)
        used.push(old)
        const {vertex,fan}=slots[old]
        records.push(changes.get(vertex)??vertex)
        fans.push(fan)
      }
      indices.push(mapping.get(old))
    }
  }
  g.setIndex(indices)
  offsets.push(indices.length)
  for(const {start,count,materialIndex} of input.groups){
    const begin=offsets[start/3],end=offsets[(start+count)/3]
    if(end>begin) g.addGroup(begin,end-begin,materialIndex)
  }
  for(const [name,attr] of Object.entries(input.attributes)){
    const {array,itemSize,normalized}=attr
    const data=new array.constructor(used.length*itemSize)
    const stride=attr.isInterleavedBufferAttribute?attr.data.stride:itemSize
    const offset=attr.isInterleavedBufferAttribute?attr.offset:0
    for(let i=0;i<used.length;i++){
      const source=used[i]*stride+offset
      for(let j=0;j<itemSize;j++) data[i*itemSize+j]=array[source+j]
    }
    g.setAttribute(name,new BufferAttribute(data,itemSize,normalized))
  }
  for(let i=0;i<used.length;i++){
    const p=changes.get(slots[used[i]].vertex)?.p
    if(p) g.attributes.position.setXYZ(i,p.x,p.y,p.z)
  }
  return g
}

export function editVertices(app,action){
  const operation=plan(app,action)
  if(!operation) return false
  const {history,mesh}=app
  const {changes,results,next}=remap(mesh,operation)
  const keep=survivingFaces(mesh,changes)
  if(!keep) return operate(app,'delete')

  const slots=new Map(mesh.parts.map(p=>[p.geometry,[]]))
  for(const v of mesh.vertices) for(const slot of v.slots) slots.get(slot.g)[slot.i]=slot
  const records=[],fans=[]
  let first=0
  const geometries=mesh.parts.map(({geometry:g})=>{
    const result=compact(g,first,keep,slots.get(g),changes,records,fans)
    first+=g.index.count/3
    return result
  })
  const data=buildTopology(geometries,records,next,fans)
  setSymmetry(data,mesh.symmetry)
  replaceTopology(history,mesh,data)
  // Only initial execution selects the survivors. Replay clears selection.
  if(results.size) for(const v of mesh.vertices) if(results.has(v.logicalId)) includeVertex(mesh,v)
  return true
}
