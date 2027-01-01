import {Vector3,Quaternion,Float32BufferAttribute,BufferAttribute} from './three/three.module.min.js'

const vec=()=>new Vector3()
const key=p=>[p.x,p.y,p.z].map(x=>Math.round(x*1e7)).join(',')
const edge=(a,b)=>a<b?a+'|'+b:b+'|'+a

// An editable part can span multiple glTF primitives in one local frame.
export class MeshData {
  constructor(parts,node=parts[0],logicalIds=null,source=null,rebuild=null){
    const {sourceFans,preserveShading}=rebuild??{}
    this.node=node
    this.symmetry='Off'
    this.pairs=null
    this.revision=0
    this.parts=parts
    this.frame=parts[0]
    this.nextLogicalId=source?.nextLogicalId??0
    this.selectedVertices=new Set()
    this.vertices=[]
    this.triangles=[]
    this.edges=new Map()
    if(source){
      this.copyTopology(source)
      return
    }
    const slots=[], faces=[], directed=new Map(), seams=new Map()
    for(const mesh of parts){
      if(!logicalIds) mesh.geometry=mesh.geometry.clone()
      const g=mesh.geometry
      const pos=g.attributes.position
      if(!rebuild){
        const positions=[]
        for(let i=0;i<pos.count;i++) positions.push(...vec().fromBufferAttribute(pos,i).toArray())
        g.setAttribute('position',new Float32BufferAttribute(positions,3))
      }
      if(!g.index) g.setIndex(Array.from({length:pos.count},(_,i)=>i))
      if(!g.attributes.normal) g.computeVertexNormals()
      const normals=[], base=slots.length
      for(let i=0;i<pos.count;i++){
        const n=vec().fromBufferAttribute(g.attributes.normal,i)
        if(!rebuild) normals.push(...n.toArray())
        const p=vec().fromBufferAttribute(pos,i)
        slots.push({g,i,p,n,key:logicalIds?null:key(p),parent:base+i})
      }
      if(!rebuild) g.setAttribute('normal',new Float32BufferAttribute(normals,3))
      if(!rebuild && g.attributes.tangent && g.attributes.uv) g.setAttribute('tangent',new BufferAttribute(new Float32Array(pos.count*4),4))
      for(let i=0;i<g.index.count;i+=3){
        const f=[0,1,2].map(j=>base+g.index.getX(i+j))
        faces.push(f)
        for(let j=0;j<3;j++){
          const a=f[j], b=f[(j+1)%3]
          slots[a].used=true
          if(logicalIds) continue
          const k=edge(a,b)
          if(directed.has(k)) directed.set(k,null)
          else directed.set(k,[a,b])
        }
      }
    }
    function root(i){
      while(slots[i].parent!==i) i=slots[i].parent=slots[slots[i].parent].parent
      return i
    }
    for(const pair of directed.values()) if(pair){
      const [a,b]=pair,k=edge(slots[a].key,slots[b].key)
      if(!seams.has(k)) seams.set(k,[])
      seams.get(k).push(pair)
    }
    for(const pairs of seams.values()) if(pairs.length===2){
      const [[a,b],[c,d]]=pairs
      if(slots[a].key!==slots[b].key && slots[a].key===slots[d].key && slots[b].key===slots[c].key){
        slots[root(a)].parent=root(d)
        slots[root(b)].parent=root(c)
      }
    }
    const groups=new Map(),copiedFans=new Map()
    for(const [i,s] of slots.entries()){
      if(!s.used) continue
      const id=logicalIds?logicalIds[i]:root(i)
      if(!groups.has(id)){
        // id indexes dense buffers for this topology. logicalId survives replacements.
        const logicalId=rebuild?id.logicalId:this.nextLogicalId++
        const v={id:this.vertices.length,logicalId,p:rebuild?id.p.clone():s.p.clone(),slots:[],fans:[],faces:new Set(),neighbors:new Set()}
        groups.set(id,v)
        this.vertices.push(v)
      }
      const v=s.vertex=groups.get(id)
      v.slots.push(s)
      // Keep independent shading fans across a weld, even for equal normals.
      const original=sourceFans?.[i]
      let fan=original?copiedFans.get(original):v.fans.find(f=>f.n.distanceToSquared(s.n)<1e-10)
      if(!fan){
        v.fans.push(fan={n:s.n,slots:[],faces:new Set(),base:vec()})
        if(original) copiedFans.set(original,fan)
      }
      fan.slots.push(s)
      s.fan=fan
    }
    for(const face of faces){
      const vs=face.map(i=>slots[i].vertex)
      const t={vs,normal:vec()}
      this.triangles.push(t)
      face.forEach((i,j)=>{
        slots[i].fan.faces.add(t)
        const a=vs[j],b=vs[(j+1)%3]
        a.faces.add(t)
        if(a===b) return
        a.neighbors.add(b)
        b.neighbors.add(a)
        const k=edge(a.id,b.id)
        if(!this.edges.has(k)) this.edges.set(k,[])
        this.edges.get(k).push(t)
      })
    }
    this.sync(this.vertices,true,!rebuild)
    if(sourceFans && !preserveShading){
      // Carry the current authored normal through the change of geometric
      // normal, then start ordinary edits from the new shading reference.
      const previous=vec(),rotation=new Quaternion()
      for(const [source,fan] of copiedFans){
        previous.setScalar(0)
        for(const face of source.faces) previous.add(face.normal)
        previous.normalize()
        if(!previous.lengthSq() || !fan.base.lengthSq() || previous.equals(fan.base)) continue
        fan.n.applyQuaternion(rotation.setFromUnitVectors(previous,fan.base))
        for(const {g,i} of fan.slots) g.attributes.normal.setXYZ(i,fan.n.x,fan.n.y,fan.n.z)
      }
      for(const {geometry:g} of parts)
        if(g.index.count && g.attributes.tangent && g.attributes.uv) g.computeTangents()
    }
  }
  // IDs are local array indices. Copy the graph by correspondence, including
  // coincident but separate vertices and smoothing fans with equal normals.
  copyTopology(source){
    const buffers=new Map(source.parts.map((p,i)=>[p.geometry,this.parts[i].geometry]))
    this.vertices=source.vertices.map(v=>({
      id:v.id,logicalId:v.logicalId,p:v.p.clone(),neighbors:new Set(),faces:new Set(),slots:[],fans:[]
    }))
    const vertex=v=>this.vertices[v.id]
    const faces=new Map()
    for(const t of source.triangles){
      const copy={normal:t.normal.clone(),vs:t.vs.map(vertex)}
      faces.set(t,copy)
      this.triangles.push(copy)
    }
    const face=t=>faces.get(t)
    for(const [key,adjacent] of source.edges) this.edges.set(key,adjacent.map(face))
    for(const v of source.vertices){
      const copy=vertex(v)
      for(const n of v.neighbors) copy.neighbors.add(vertex(n))
      for(const t of v.faces) copy.faces.add(face(t))
      const fans=new Map()
      for(const f of v.fans){
        const fan={n:f.n.clone(),base:f.base.clone(),faces:new Set(Array.from(f.faces,face)),slots:[]}
        copy.fans.push(fan)
        fans.set(f,fan)
      }
      for(const s of v.slots){
        const fan=fans.get(s.fan)
        const slot={g:buffers.get(s.g),i:s.i,vertex:copy,fan}
        copy.slots.push(slot)
        fan.slots.push(slot)
      }
    }
  }
  updateFaces(changed){
    const {faces,tmp}=this.work
    faces.clear()
    for(const v of changed) for(const t of v.faces) faces.add(t)
    for(const t of faces){
      const [a,b,c]=t.vs
      t.normal.subVectors(b.p,a.p).cross(tmp.subVectors(c.p,a.p))
    }
    return faces
  }
  work={faces:new Set(),affected:new Set(),dirty:new Set(),tmp:vec(),sum:vec(),q:new Quaternion()}
  sync(changed,initial=false,updateTangents=true){
    this.revision++
    const {affected,dirty,tmp,sum,q}=this.work
    affected.clear()
    dirty.clear()
    for(const v of changed){
      for(const s of v.slots){
        if(!initial) s.g.attributes.position.setXYZ(s.i,v.p.x,v.p.y,v.p.z)
        dirty.add(s.g)
      }
    }
    for(const t of this.updateFaces(changed)){
      for(const v of t.vs) affected.add(v)
    }
    for(const v of affected) for(const fan of v.fans){
      sum.set(0,0,0)
      for(const t of fan.faces) sum.add(t.normal)
      sum.normalize()
      if(initial) fan.base.copy(sum)
      else {
        tmp.copy(fan.n)
        if(sum.lengthSq() && fan.base.lengthSq()) tmp.applyQuaternion(q.setFromUnitVectors(fan.base,sum))
        for(const {g,i} of fan.slots){
          g.attributes.normal.setXYZ(i,tmp.x,tmp.y,tmp.z)
          dirty.add(g)
        }
      }
    }
    affected.clear()
    this.work.faces.clear()
    for(const g of dirty){
      if(!initial) g.attributes.position.needsUpdate=g.attributes.normal.needsUpdate=true
      g.computeBoundingBox()
      g.computeBoundingSphere()
      if(updateTangents && g.attributes.tangent && g.attributes.uv){
        g.computeTangents()
        g.attributes.tangent.needsUpdate=true
      }
    }
    dirty.clear()
  }
}
