import {BufferGeometry,Vector3} from './three/three.module.min.js'
import {commitFaces,commitSurface,copyAttributes,degenerate,effectiveSelection} from './vertices.js'
import {buildTopology} from './topology.js'

const reverse=([a,b,c])=>[a,c,b]
const edge=(a,b)=>a.id<b.id?a.id+'|'+b.id:b.id+'|'+a.id
const normal=([a,b,c])=>new Vector3().subVectors(b.p,a.p).cross(new Vector3().subVectors(c.p,a.p)).normalize()

function proposals(mesh,selected){
  if(selected.size<3 || selected.size>6 || selected.size!==mesh.selectedVertices.size) return null
  const {pairs}=mesh,axis=mesh.symmetry.toLowerCase(),source=[]
  for(const v of selected){
    if(!pairs || pairs[v.id]===v.id) source.push(v)
    else{
      const mate=mesh.vertices[pairs[v.id]]
      if(!mate || v.p[axis]*mate.p[axis]>=0) return null
      if(v.p[axis]>0) source.push(v)
    }
  }
  if(source.length!==3) return null
  source.sort((a,b)=>a.logicalId-b.logicalId)
  const faces=[source]
  if(selected.size>3) faces.push(reverse(source.map(v=>mesh.vertices[pairs[v.id]])))
  for(const [a,b,c] of faces){
    if(degenerate(a.p,b.p,c.p) || mesh.edges.get(edge(a,b))?.some(t=>t.vs.includes(c))) return null
  }
  return faces
}

function contained(t,selected){
  const [a,b,c]=t.vs
  return selected.has(a) && selected.has(b) && selected.has(c)
}

export function canEditTriangles(app,action){
  const selected=effectiveSelection(app)
  if(!selected || selected.size<3) return false
  if(!action || action==='createTriangle'){
    if(proposals(app.mesh,selected)) return true
    if(action) return false
  }
  return app.mesh.triangles.some(t=>contained(t,selected))
}

// Both candidate windings are coupled. A neighbor traversing the edge in
// the same direction votes to reverse both candidates.
function orient(mesh,faces,viewer){
  let same=false,opposite=false
  for(const vs of faces) for(let i=0;i<3;i++){
    const a=vs[i],b=vs[(i+1)%3]
    for(const t of mesh.edges.get(edge(a,b))??[]){
      if(t.vs[(t.vs.indexOf(a)+1)%3]===b) same=true
      else opposite=true
    }
  }
  if(same!==opposite) return same?faces.map(reverse):faces
  if(viewer){
    // Three reverses frontFace for negative determinants. Test in local
    // space so the chosen front agrees with the renderer under reflections.
    mesh.frame.updateWorldMatrix(true,false)
    const world=mesh.frame.matrixWorld
    if(world.determinant()){
      const eye=new Vector3().setFromMatrixPosition(viewer).applyMatrix4(world.clone().invert())
      const [a,b,c]=faces[0]
      const center=a.p.clone().add(b.p).add(c.p).divideScalar(3)
      const dot=normal(faces[0]).dot(eye.sub(center))
      if(dot < -1e-12*eye.length()) return faces.map(reverse)
    }
  }
  return faces
}

// Resolve material support and render-corner provenance in original face
// order. Across UV seams prefer an edge on the chosen material.
function inherit(mesh,vs){
  const neighbors=[],support=new Map()
  let first=0
  for(const part of mesh.parts){
    const g=part.geometry,materials=part.material
    const groups=Array.isArray(materials)?g.groups:[{start:0,count:g.index.count,materialIndex:0}]
    for(const {start,count,materialIndex} of groups){
      const material=Array.isArray(materials)?materials[materialIndex]:materials
      for(let i=start;i<start+count;i+=3){
        const tri=mesh.triangles[first+i/3].vs
        let shared=0
        for(const v of tri) if(vs.includes(v)) shared++
        if(!shared) continue
        const item={part,material,materialIndex,tri,i,shared}
        neighbors.push(item)
        if(!support.has(material)) support.set(material,{item,edges:new Set()})
        const vote=support.get(material)
        if(shared===2){
          if(!vote.edges.size) vote.item=item
          // The corner opposite the edge identifies it uniquely on this face.
          vote.edges.add(vs.find(v=>!tri.includes(v)))
        }
      }
    }
    first+=g.index.count/3
  }
  let best
  for(const vote of support.values()) if(!best || vote.edges.size>best.edges.size) best=vote
  const {part,materialIndex,material}=best?.item??{part:mesh.parts[0],materialIndex:0}
  const corners=vs.map(v=>{
    let chosen,score=-1
    for(const item of neighbors){
      const j=item.tri.indexOf(v)
      if(j<0) continue
      const rank=item.shared*4+2*Number(item.material===material)+Number(item.part===part)
      if(rank>score){
        const g=item.part.geometry
        chosen={g,i:g.index.getX(item.i+j)}
        score=rank
      }
    }
    return chosen??v.slots[0]
  })
  return {part,materialIndex,vs,corners}
}

function writeFace(g,start,{vs,corners}){
  const n=normal(vs)
  for(let j=0;j<3;j++){
    const p=vs[j].p,{g:source,i}=corners[j]
    for(const [name,out] of Object.entries(g.attributes)){
      if(name==='position') out.setXYZ(start+j,p.x,p.y,p.z)
      else if(name==='normal') out.setXYZ(start+j,n.x,n.y,n.z)
      else if(name!=='tangent'){
        const attr=source.attributes[name]
        for(let k=0;k<out.itemSize;k++)
          out.setComponent(start+j,k,attr && k<attr.itemSize?attr.getComponent(i,k):name==='color'?1:0)
      }
    }
  }
  const {uv,tangent}=g.attributes
  if(!tangent) return
  const ab=vs[1].p.clone().sub(vs[0].p),ac=vs[2].p.clone().sub(vs[0].p)
  let t=ab.clone(),w=1
  if(uv){
    const u1=uv.getX(start+1)-uv.getX(start),v1=uv.getY(start+1)-uv.getY(start)
    const u2=uv.getX(start+2)-uv.getX(start),v2=uv.getY(start+2)-uv.getY(start)
    const det=u1*v2-u2*v1
    if(det){
      w=Math.sign(det)
      t.multiplyScalar(v2*w).addScaledVector(ac,-v1*w)
    }
  }
  t.normalize()
  for(let j=0;j<3;j++) tangent.setXYZW(start+j,t.x,t.y,t.z,w)
}

// Keep all original slots in order. Only split a slot when its faces
// disagree about flipping. New faces get their own flat shading fans.
function surface(part,first,slots,flip,add,records,fans,reversed){
  const input=part.geometry,g=new BufferGeometry(),indices=Array.from(input.index.array)
  const count=input.attributes.position.count,used=Array.from({length:count},(_,i)=>i)
  const sides=new Uint8Array(count),split=new Map()
  if(flip){
    for(let i=0;i<indices.length;i++) sides[indices[i]]|=flip[first+Math.floor(i/3)]?2:1
    for(let i=0;i<count;i++) if(sides[i]===3){
      split.set(i,used.length)
      used.push(i)
    }
    for(let i=0;i<indices.length;i+=3) if(flip[first+i/3]){
      for(let j=i;j<i+3;j++) indices[j]=split.get(indices[j])??indices[j]
      const b=indices[i+1]
      indices[i+1]=indices[i+2]
      indices[i+2]=b
    }
  }
  copyAttributes(input,g,used,3*add.length)
  const {normal:n,tangent:t}=g.attributes
  for(let i=0;i<used.length;i++){
    const slot=slots[used[i]]
    records.push(slot?.vertex)
    if(i>=count || sides[i]===2){
      n.setXYZ(i,-n.getX(i),-n.getY(i),-n.getZ(i))
      if(t) t.setW(i,-t.getW(i))
      if(!reversed.has(slot.fan)) reversed.set(slot.fan,{})
      fans.push(reversed.get(slot.fan))
    }else fans.push(slot?.fan)
  }
  for(const group of input.groups) g.addGroup(group.start,group.count,group.materialIndex)
  let start=used.length
  for(const face of add){
    writeFace(g,start,face)
    records.push(...face.vs)
    fans.push({},{},{})
    if(input.groups.length || Array.isArray(part.material)) g.addGroup(indices.length,3,face.materialIndex)
    indices.push(start,start+1,start+2)
    start+=3
  }
  g.setIndex(indices)
  return g
}

export function editTriangles(app,action){
  const selected=effectiveSelection(app)
  if(!selected || selected.size<3) return false
  const {mesh}=app
  const results=new Set(Array.from(selected,v=>v.logicalId))
  let flip=null,add=[]
  if(action==='createTriangle'){
    const faces=proposals(mesh,selected)
    if(!faces) return false
    add=orient(mesh,faces,app.viewer).map(vs=>inherit(mesh,vs))
  }else{
    const mask=Uint8Array.from(mesh.triangles,t=>Number(contained(t,selected)))
    if(!mask.includes(1)) return false
    if(action==='deleteTriangles'){
      const keep=mask.includes(0)?mask.map(value=>1-value):null
      return commitFaces(app,keep,new Map(),results,mesh.nextLogicalId)
    }
    if(action!=='flipNormals') return false
    flip=mask
  }
  const slots=new Map(mesh.parts.map(p=>[p.geometry,[]]))
  for(const v of mesh.vertices) for(const slot of v.slots) slots.get(slot.g)[slot.i]=slot
  const records=[],fans=[],reversed=new Map()
  let first=0
  const geometries=mesh.parts.map(part=>{
    const g=surface(part,first,slots.get(part.geometry),flip,add.filter(f=>f.part===part),records,fans,reversed)
    first+=part.geometry.index.count/3
    return g
  })
  const data=buildTopology(geometries,records,mesh.nextLogicalId,{
    sourceFans:fans,preserveShading:true,existingFaces:mesh.triangles
  })
  if(data.vertices.length!==mesh.vertices.length || data.triangles.length!==mesh.triangles.length+add.length)
    throw Error('Unexpected triangle edit topology')
  return commitSurface(app,data,results)
}
