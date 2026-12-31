import {Box3,Matrix4,Vector3} from './three/three.module.min.js'

// Replace arrays on change so history can retain an ordered selection.
export function select(current,target,toggle){
  if(!toggle) return target?[target]:[]
  if(!target) return current
  return current.includes(target)?current.filter(m=>m!==target):[...current,target]
}

// Physical metres, independent of the scale used to inspect the model.
export const boxSelection={threshold:.008}

export class SelectionBox {
  constructor(hand,selection,additive,workspace){
    this.hand=hand
    this.original=selection.slice()
    this.additive=additive
    this.origin=hand.position.clone()
    this.inverse=workspace.matrixWorld.clone().invert()
    this.first=hand.point.clone().applyMatrix4(this.inverse)
    this.tip=new Vector3()
    this.bounds=new Box3()
    this.next=[]
    this.dragging=false
  }
  // Nothing can move while the trigger owns input. Defer the scan so
  // ordinary empty clicks don't pay for a second pass over all meshes.
  cache(meshes,workspace){
    this.candidates=[]
    const matrix=new Matrix4(),keep=this.additive?new Set(this.original):null
    for(const mesh of meshes){
      if(keep?.has(mesh)) continue
      matrix.identity()
      for(let node=mesh.frame;node && node!==workspace;node=node.parent) matrix.premultiply(node.matrix)
      const box=new Box3()
      for(const part of mesh.parts) box.union(part.geometry.boundingBox)
      box.applyMatrix4(matrix)
      this.candidates.push({mesh,box,center:box.getCenter(new Vector3())})
    }
  }
  update(app,workspace){
    const {hand,first,tip,bounds,next}=this
    if(!this.dragging){
      if(hand.position.distanceToSquared(this.origin)<=boxSelection.threshold**2) return
      this.dragging=true
      this.cache(app.model.meshes,workspace)
    }
    tip.copy(hand.point).applyMatrix4(this.inverse)
    bounds.min.copy(first).min(tip)
    bounds.max.copy(first).max(tip)
    next.length=0
    if(this.additive) for(const mesh of this.original) next.push(mesh)
    let best=-1,distance=Infinity
    for(const {mesh,box,center} of this.candidates){
      if(!bounds.intersectsBox(box)) continue
      const d=center.distanceToSquared(tip)
      if(d<distance){
        distance=d
        best=next.length
      }
      next.push(mesh)
    }
    // Keep scene order for ties and for all non-active additions.
    if(best>=0 && best!==next.length-1){
      const active=next[best]
      next.copyWithin(best,best+1)
      next[next.length-1]=active
    }
    const current=app.selection
    if(current.length===next.length){
      let i=0
      while(i<next.length && current[i]===next[i]) i++
      if(i===next.length) return
    }
    app.setSelection(next.slice(),this)
  }
}
