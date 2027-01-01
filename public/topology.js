import {MeshData} from './mesh.js'

// Each render slot supplies a logical record shared by identity across parts.
// Construct adjacency, shading fans and bounds entirely off the live scene.
export function buildTopology(geometries,records,nextLogicalId,sourceFans=null){
  for(const g of geometries){
    const count=g.attributes.position.count
    if(!g.index || g.index.count%3 || !g.index.array.every(i=>i>=0 && i<count))
      throw Error('Invalid replacement indices')
    if(!g.index.count){
      g.computeBoundingBox()
      g.computeBoundingSphere()
    }
    for(const a of Object.values(g.attributes)){
      if(a.count!==g.attributes.position.count || !a.array.every(Number.isFinite))
        throw Error('Invalid replacement attribute')
    }
  }
  const parts=geometries.map(geometry=>({geometry}))
  const data=new MeshData(parts,null,records,null,true,sourceFans)
  if(sourceFans) for(const {attributes} of geometries){
    if(!attributes.normal.array.every(Number.isFinite) || (attributes.tangent && !attributes.tangent.array.every(Number.isFinite)))
      throw Error('Invalid surface directions')
  }
  if(!data.triangles.length) throw Error('No usable surface on this side')
  const ids=new Set()
  for(const v of data.vertices){
    if(ids.has(v.logicalId) || !Number.isSafeInteger(v.logicalId) || v.logicalId>=nextLogicalId)
      throw Error('Invalid logical vertex identity')
    ids.add(v.logicalId)
  }
  for(const {normal} of data.triangles){
    if(!normal.lengthSq() || !Number.isFinite(normal.lengthSq())) throw Error('Degenerate triangle in replacement')
  }
  data.nextLogicalId=nextLogicalId
  return data
}

// Inactive graphs belong to history. Neither replay nor a branch reassigns
// logical identities. Keep the high-water mark even when dropping redo.
function capture({vertices,triangles,edges,symmetry,pairs,parts}){
  const geometry=parts.map(p=>p.geometry)
  // A vertex edit can resynchronize nearly coincident slots and regenerate
  // normals and tangents. Keep their exact bytes at each history boundary.
  const buffers=[]
  for(const g of geometry) for(const name of ['position','normal','tangent']){
    const attribute=g.attributes[name]
    if(attribute) buffers.push([attribute,attribute.array.slice()])
  }
  return {graph:{vertices,triangles,edges,symmetry,pairs},geometry,buffers}
}

export function replaceTopology(history,mesh,data){
  if(history.locked || data.parts.length!==mesh.parts.length) throw Error('Cannot replace mesh topology')
  const before=capture(mesh),after=capture(data)
  function install({graph,geometry,buffers},restore){
    mesh.selectedVertices.clear()
    Object.assign(mesh,graph)
    if(restore) for(const [attribute,values] of buffers){
      attribute.array.set(values)
      attribute.needsUpdate=true
    }
    mesh.parts.forEach((part,i)=>{
      part.geometry=geometry[i]
      if(!restore) return
      part.geometry.computeBoundingBox()
      part.geometry.computeBoundingSphere()
    })
    mesh.revision++
  }
  mesh.nextLogicalId=data.nextLogicalId
  install(after,false)
  history.record({
    beforeGeometry:before.geometry,afterGeometry:after.geometry,
    replay(forward){install(forward?after:before,true)}
  })
}
