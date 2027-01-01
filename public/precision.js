import {Vector3,Matrix3,Matrix4} from './three/three.module.min.js'

export const pairTolerance=1e-6
export const symmetryModes=['Off','X','Y','Z']
export const constraints=['Free','X','Y','Z','XY','XZ','YZ']
// Hash collisions only add candidates. Always verify Euclidean distance.
const cell=(x,y,z)=>Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791)

// A self reference marks a centerline vertex. -1 means unpaired.
export function includeVertex(mesh,v){
  mesh.selectedVertices.add(v)
  const id=mesh.pairs?.[v.id]
  if(id>=0) mesh.selectedVertices.add(mesh.vertices[id])
}

export function extendSelection(mesh){
  if(mesh.pairs && mesh.selectedVertices)
    for(const v of mesh.selectedVertices) includeVertex(mesh,v)
}

export function setSymmetry(mesh,mode,tolerance=pairTolerance){
  if(mesh.symmetry===mode) return
  mesh.symmetry=mode
  mesh.pairs=null
  if(mode==='Off') return
  const axis=mode.toLowerCase(),buckets=new Map(),matches=[]
  const pairs=mesh.pairs=new Int32Array(mesh.vertices.length).fill(-1)
  const target=new Vector3()
  for(const {id,p} of mesh.vertices){
    if(Math.abs(p[axis])<=tolerance) pairs[id]=id
    else if(p[axis]<0){
      target.copy(p).divideScalar(tolerance).floor()
      const key=cell(target.x,target.y,target.z)
      if(!buckets.has(key)) buckets.set(key,[])
      buckets.get(key).push(id)
    }
  }
  const index=new Vector3()
  for(const {id,p} of mesh.vertices){
    if(p[axis]<=tolerance) continue
    target.copy(p)
    target[axis]*=-1
    index.copy(target).divideScalar(tolerance).floor()
    for(let x=-1;x<=1;x++) for(let y=-1;y<=1;y++) for(let z=-1;z<=1;z++){
      const candidates=buckets.get(cell(index.x+x,index.y+y,index.z+z))
      if(!candidates) continue
      for(const other of candidates){
        const d=target.distanceToSquared(mesh.vertices[other].p)
        if(d<=tolerance*tolerance) matches.push({id,other,d})
      }
    }
  }
  matches.sort((a,b)=>a.d-b.d||a.id-b.id||a.other-b.other)
  for(const {id,other} of matches){
    if(pairs[id]!==-1 || pairs[other]!==-1) continue
    pairs[id]=other
    pairs[other]=id
  }
  extendSelection(mesh)
}

export function restrict(v,mode){
  if(mode!=='Free'){
    if(!mode.includes('X')) v.x=0
    if(!mode.includes('Y')) v.y=0
    if(!mode.includes('Z')) v.z=0
  }
  return v
}

// A is the full local-to-model linear map. Reflected model displacement
// is d - 2 (A e) ((A^-T e) dot d), with e the local symmetry axis.
// If A e has any forbidden component, d must be tangent to the plane.
const epsilon=1e-10
export function projection(grab,workspace){
  const {mesh,axis,mode,primaries}=grab
  const toModel=new Matrix4().copy(workspace.matrixWorld).invert()
  const localToModel=new Matrix4().multiplyMatrices(toModel,mesh.frame.matrixWorld)
  const toLocal=new Matrix3().setFromMatrix4(localToModel).invert()
  const space={toModel,localToModel,toLocal,normal:null,correction:null}
  if(!axis) return space
  const e=new Vector3()
  e[axis]=1
  const reflectedAxis=e.clone().transformDirection(localToModel)
  const blocked=restrict(reflectedAxis.clone(),mode).distanceTo(reflectedAxis)>epsilon
  const center=primaries.some(row=>row.center)
  if(!center && !(blocked && primaries.some(row=>row.mirror))) return space
  const normal=e.applyMatrix3(toLocal.clone().transpose())
  const length=normal.length()
  restrict(normal,mode)
  if(normal.length()<=epsilon*length) return space
  // A single allowed axis with a nonzero normal component leaves no
  // common direction. Freeze only the rows that require this intersection.
  if(mode.length===1){
    for(const row of primaries) row.fixed=row.center || (blocked && !!row.mirror)
    return space
  }
  // This vector corrects one unit of local centerline error using only
  // allowed axes. Project translations orthogonally in the model metric.
  space.correction=normal.clone().divideScalar(normal.lengthSq()).applyMatrix3(toLocal)
  space.normal=normal.normalize()
  return space
}

export function project(v,mode,normal){
  restrict(v,mode)
  if(normal) v.addScaledVector(normal,-v.dot(normal))
  return v
}
