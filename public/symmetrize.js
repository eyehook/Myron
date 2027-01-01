import {BufferAttribute,BufferGeometry,Vector3} from './three/three.module.min.js'
import {buildTopology,replaceTopology} from './topology.js'

export const planeTolerance=1e-7
const edge=(a,b)=>a<b?a+'|'+b:b+'|'+a
const side=x=>Math.abs(x)<=planeTolerance?0:Math.sign(x)
const u=new Vector3(),v=new Vector3()
const area=(a,b,c)=>u.subVectors(b,a).cross(v.subVectors(c,a)).lengthSq()

// Visit polygon corners in original winding. Plane endpoints already belong
// to the polygon, so only strictly opposite signs introduce a new corner.
function clip(vs,key,sign,original,intersection){
  const polygon=[]
  for(let i=0;i<3;i++){
    const j=(i+1)%3,a=vs[i],b=vs[j]
    const sa=side(a.p[key])*sign,sb=side(b.p[key])*sign
    if(sa>=0) polygon.push(original(i,sa))
    if(sa*sb<0) polygon.push(intersection(i,j,a.p[key]/(a.p[key]-b.p[key])))
  }
  return polygon
}

export function hasSurface(mesh,axis,sign){
  const key=axis.toLowerCase()
  for(const {vs} of mesh.triangles){
    if(vs.every(v=>side(v.p[key])*sign<0)) continue
    const project=p=>{p[key]=0;return p}
    const polygon=clip(vs,key,sign,(i,s)=>s?vs[i].p:project(vs[i].p.clone()),
      (i,j,t)=>project(vs[i].p.clone().lerp(vs[j].p,t)))
    for(let i=2;i<polygon.length;i++) if(area(polygon[0],polygon[i-1],polygon[i])) return true
  }
  return false
}

function appendAttribute(out,name,attribute,a,b,t,mirror,axis){
  const n=attribute.itemSize,start=out.length
  for(let k=0;k<n;k++){
    const x=attribute.getComponent(a,k)
    out.push(a===b?x:x+(attribute.getComponent(b,k)-x)*t)
  }
  if(name!=='normal' && name!=='tangent') return
  if(a!==b){
    const length=Math.hypot(out[start],out[start+1],out[start+2])
    if(!length) throw Error('Undefined direction on clipped edge')
    for(let k=0;k<3;k++) out[start+k]/=length
    if(name==='tangent') out[start+3]=attribute.getW(t<=.5?a:b)
  }
  if(mirror){
    out[start+axis]*=-1
    if(name==='tangent') out[start+3]*=-1
  }
}

export function symmetrize(history,mesh,axis,sign){
  const component=['X','Y','Z'].indexOf(axis)
  if(component<0 || (sign!==1 && sign!==-1) || !mesh || mesh.isGroup || history.locked)
    throw Error('Invalid Symmetrize action')
  const key=axis.toLowerCase()
  let next=mesh.nextLogicalId
  const originals=new Map(),cuts=new Map(),records=[],geometries=[]
  function point(p,logicalId=next++){
    const source={p,logicalId}
    source.mate=source
    if(p[key]!==0){
      const reflected=p.clone()
      reflected[key]*=-1
      source.mate={p:reflected,logicalId:next++,mate:source}
    }
    return source
  }

  let face=0
  for(const {geometry:input} of mesh.parts){
    const g=new BufferGeometry(),indices=[],slots=new Map()
    geometries.push(g)
    const attributes=Object.entries(input.attributes).filter(([name])=>name!=='position')
      .map(([name,attribute])=>({name,attribute,values:[]}))
    const positions=[]
    function render({source,a,b,t},mirror){
      // Render edges are local to a material primitive. Even the same
      // logical cut can have distinct UVs, normals and tangent frames.
      const id=(mirror?'-':'+')+edge(a,b)
      if(slots.has(id)) return slots.get(id)
      const index=slots.size
      slots.set(id,index)
      const record=mirror?source.mate:source
      records.push(record)
      positions.push(record.p.x,record.p.y,record.p.z)
      for(const {name,attribute,values} of attributes)
        appendAttribute(values,name,attribute,a,b,t,mirror,component)
      return index
    }
    const offsets=[]
    for(let offset=0;offset<input.index.count;offset+=3){
      offsets.push(indices.length)
      const {vs}=mesh.triangles[face++]
      const slot=i=>input.index.getX(offset+i)
      const polygon=clip(vs,key,sign,(i,s)=>{
        const vertex=vs[i]
        if(!originals.has(vertex)){
          const p=vertex.p.clone()
          if(!s) p[key]=0
          originals.set(vertex,point(p,vertex.logicalId))
        }
        return {source:originals.get(vertex),a:slot(i),b:slot(i),t:0}
      },(i,j,t)=>{
        const id=edge(vs[i].id,vs[j].id)
        if(!cuts.has(id)){
          const p=vs[i].p.clone().lerp(vs[j].p,t)
          p[key]=0
          cuts.set(id,point(p))
        }
        return {source:cuts.get(id),a:slot(i),b:slot(j),t}
      })
      for(let i=2;i<polygon.length;i++){
        const a=polygon[0],b=polygon[i-1],c=polygon[i]
        if(!area(a.source.p,b.source.p,c.source.p)) continue
        indices.push(render(a,false),render(b,false),render(c,false))
        if(a.source.p[key] || b.source.p[key] || c.source.p[key])
          indices.push(render(a,true),render(c,true),render(b,true))
      }
    }
    offsets.push(indices.length)
    for(const {start,count,materialIndex} of input.groups){
      const first=offsets[start/3],end=offsets[(start+count)/3]
      if(end>first) g.addGroup(first,end-first,materialIndex)
    }
    g.setIndex(indices)
    g.setAttribute('position',new BufferAttribute(new Float32Array(positions),3))
    for(const {name,attribute,values} of attributes){
      const {itemSize,normalized}=attribute
      const out=new BufferAttribute(new attribute.array.constructor(values.length),itemSize,normalized)
      for(let i=0;i<values.length;i++) out.setComponent(Math.floor(i/itemSize),i%itemSize,values[i])
      g.setAttribute(name,out)
    }
    // Reject triangles lost to Float32 rounding before installing any buffers.
    const a=new Vector3(),b=new Vector3(),c=new Vector3(),pos=g.attributes.position
    for(let i=0;i<indices.length;i+=3){
      if(!area(a.fromBufferAttribute(pos,indices[i]),b.fromBufferAttribute(pos,indices[i+1]),
        c.fromBufferAttribute(pos,indices[i+2]))) throw Error('Clipped triangle exceeds mesh precision')
    }
  }
  const data=buildTopology(geometries,records,next)
  const dense=new Map(data.vertices.map(v=>[v.logicalId,v.id]))
  data.symmetry=axis
  data.pairs=new Int32Array(data.vertices.length).fill(-1)
  for(const record of records){
    const mate=dense.get(record.mate.logicalId)
    if(mate===undefined) throw Error('Missing reflected partner')
    data.pairs[dense.get(record.logicalId)]=mate
  }
  replaceTopology(history,mesh,data)
}
