import {Box3,Matrix4} from './three/three.module.min.js'

const partBox=new Box3(),matrix=new Matrix4()
export function localBounds(entity,out){
  if(entity.isGroup) return out.copy(entity.bounds)
  out.makeEmpty()
  for(const part of entity.parts) out.union(part.geometry.boundingBox)
  return out
}

// Transform each cached descendant box directly. Rotating an already
// aggregated box would include empty corners in alignment and snap sizes.
export function modelBounds(entity,frame,out){
  if(!entity.isGroup) return localBounds(entity,out).applyMatrix4(frame)
  out.makeEmpty()
  for(const leaf of entity.leaves){
    matrix.multiplyMatrices(frame,leaf.matrix)
    out.union(partBox.copy(leaf.box).applyMatrix4(matrix))
  }
  return out
}

export function relativeMatrix(node,ancestor){
  const result=new Matrix4()
  for(;node!==ancestor;node=node.parent){
    if(!node) throw Error('Detached scene entity')
    if(node.matrixAutoUpdate) node.updateMatrix()
    result.premultiply(node.matrix)
  }
  const det=result.determinant()
  if(!det || !Number.isFinite(det)) throw Error('Invalid or singular transform')
  return result
}
