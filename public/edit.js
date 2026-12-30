import {Vector3,Matrix4,Matrix3,Box3} from './three/three.module.min.js'

const anchor=new Vector3(), tmp=new Vector3(), inverse=new Matrix4(), delta=new Matrix4()
const bounds=new Box3()
export function query(mesh,center,radius,result,tolerance=1e-7){
  result.clear()
  // MeshData stores vertices in ascending, stable ID order.
  let first,group=false
  for(const v of mesh.vertices){
    if(v.owner || tmp.copy(v.p).applyMatrix4(mesh.frame.matrixWorld).distanceToSquared(center)>radius*radius) continue
    first??=v
    if(!group && v.p.distanceToSquared(first.p)>tolerance*tolerance) group=true
    result.add(v)
  }
  if(!group && result.size>1){
    result.clear()
    result.add(first)
  }
}

function localBounds(mesh){
  bounds.makeEmpty()
  for(const part of mesh.parts) bounds.union(part.geometry.boundingBox)
  return bounds
}

export function meshAt(meshes,point){
  let best=-1,distance=Infinity
  for(let i=0;i<meshes.length;i++){
    const {frame}=meshes[i]
    localBounds(meshes[i])
    tmp.copy(point).applyMatrix4(inverse.copy(frame.matrixWorld).invert())
    if(!bounds.containsPoint(tmp)) continue
    const d=bounds.getCenter(tmp).applyMatrix4(frame.matrixWorld).distanceToSquared(point)
    if(d<distance){
      best=i
      distance=d
    }
  }
  return best
}

export function snap(point,step){
  return point.divideScalar(step).round().multiplyScalar(step)
}

function transform(node){
  return {position:node.position.clone(),rotation:node.quaternion.clone(),scale:node.scale.clone()}
}

function restore(node,state){
  node.position.copy(state.position)
  node.quaternion.copy(state.rotation)
  node.scale.copy(state.scale)
  node.updateWorldMatrix(true,true)
}

// One history entry spans any number of one- and two-hand phases.
class ObjectGrip {
  constructor(mesh){
    this.mesh=mesh
    this.node=mesh.node
    this.before=transform(this.node)
    this.toModel=new Matrix4()
    this.toParent=new Matrix4()
    this.origin=new Vector3()
    this.offset=new Vector3()
  }
  phase(a,b,workspace){
    const {node,mesh}=this
    this.a=a
    this.b=b
    this.start=transform(node)
    this.toModel.copy(workspace.matrixWorld).invert()
    this.toParent.copy(node.parent.matrixWorld).invert().multiply(workspace.matrixWorld)
    this.origin.copy(a.position)
    if(!b) return
    this.distance=a.position.distanceTo(b.position)
    this.resized=false
    // Transform the cached local box into grid axes, excluding workspace zoom.
    delta.multiplyMatrices(this.toModel,mesh.frame.matrixWorld)
    localBounds(mesh).applyMatrix4(delta).getSize(tmp)
    this.dimension=Math.max(tmp.x,tmp.y,tmp.z)
    bounds.getCenter(this.offset).applyMatrix4(this.toParent).sub(node.position)
  }
  move(a,b,workspace,step){
    if(a!==this.a || b!==this.b){
      this.phase(a,b,workspace)
      return
    }
    const {node,start}=this
    if(!b){
      // Linear parts only: displacement vectors have no translation component.
      tmp.subVectors(a.position,this.origin).applyMatrix3(linear.setFromMatrix4(this.toModel))
      if(step) snap(tmp,step)
      tmp.applyMatrix3(linear.setFromMatrix4(this.toParent))
      node.position.addVectors(start.position,tmp)
    }else{
      const size=this.dimension
      if(!(size>1e-12)) return
      const distance=a.position.distanceTo(b.position)
      if(this.distance<.001){
        if(distance>=.001) this.distance=distance
        return
      }
      let factor=distance/this.distance
      if(!Number.isFinite(factor)) return
      if(!this.resized && Math.abs(factor-1)<1e-7) return
      this.resized=true
      if(step) factor=Math.max(1,Math.round(size*factor/step))*step/size
      else {
        const s=start.scale
        const smallest=Math.min(Math.abs(s.x),Math.abs(s.y),Math.abs(s.z))
        factor=Math.max(Math.min(1,1e-6/smallest),factor)
      }
      if(!(factor>0 && Number.isFinite(factor))) return
      node.scale.copy(start.scale).multiplyScalar(factor)
      node.position.copy(start.position).addScaledVector(this.offset,1-factor)
    }
    node.updateWorldMatrix(false,true)
  }
}
const linear=new Matrix3()

export class History {
  past=[]
  future=[]
  active=0
  grip=null
  get locked(){return !!(this.active || this.grip)}
  discardFuture(){
    for(const op of this.future) if(op.created){
      op.created.node.geometry.dispose()
      op.created.node.material.dispose()
    }
    this.future.length=0
  }
  record(op){
    this.discardFuture()
    this.past.push(op)
  }
  beginGrip(mesh){
    if(!this.locked) this.grip=mesh?new ObjectGrip(mesh):{workspace:true}
  }
  endGrip(){
    const grip=this.grip
    this.grip=null
    if(!grip?.node) return
    const {node,before}=grip
    if(node.position.equals(before.position) && node.scale.equals(before.scale)) return
    this.record({node,before,after:transform(node)})
  }
  begin(mesh,hand){
    if(this.grip) return
    const rows=[]
    for(const v of hand.inside) if(!v.owner){
      v.owner=hand
      rows.push({id:v.id,before:v.p.clone()})
    }
    if(!rows.length) return
    this.active++
    hand.grab={mesh,rows,start:hand.pose.clone(),changed:[]}
  }
  move(hand,workspace,step){
    const {mesh,rows,start,changed}=hand.grab
    const world=mesh.frame.matrixWorld
    delta.copy(hand.pose).multiply(inverse.copy(start).invert())
    if(step && rows.length>1){
      // Quantize anchor displacement in workspace coordinates, leaving rotation intact.
      inverse.copy(workspace.matrixWorld).invert()
      tmp.setFromMatrixPosition(hand.pose).applyMatrix4(inverse)
      anchor.setFromMatrixPosition(start).applyMatrix4(inverse)
      snap(tmp.sub(anchor),step).add(anchor).applyMatrix4(workspace.matrixWorld)
      tmp.sub(anchor.setFromMatrixPosition(hand.pose))
      const e=delta.elements
      e[12]+=tmp.x
      e[13]+=tmp.y
      e[14]+=tmp.z
    }
    delta.premultiply(inverse.copy(world).invert()).multiply(world)
    changed.length=0
    for(const row of rows){
      const v=mesh.vertices[row.id]
      tmp.copy(row.before).applyMatrix4(delta)
      if(step && rows.length===1){
        tmp.applyMatrix4(world).applyMatrix4(inverse.copy(workspace.matrixWorld).invert())
        snap(tmp,step).applyMatrix4(workspace.matrixWorld).applyMatrix4(inverse.copy(world).invert())
      }else if(tmp.distanceToSquared(row.before)<1e-24) tmp.copy(row.before)
      if(!v.p.equals(tmp)){
        v.p.copy(tmp)
        changed.push(v)
      }
    }
    if(changed.length) mesh.sync(changed)
  }
  end(hand){
    if(!hand.grab) return
    const {mesh,rows}=hand.grab
    hand.grab=null
    this.active--
    const edits=rows.filter(row=>{
      const v=mesh.vertices[row.id]
      v.owner=null
      row.after=v.p.clone()
      return !row.after.equals(row.before)
    })
    if(edits.length){
      this.record({mesh,edits})
    }
  }
  apply(redo=false){
    if(this.locked) return
    const op=(redo?this.future:this.past).pop()
    if(!op) return
    if(op.created) op.setPresent(redo)
    else if(op.node) restore(op.node,redo?op.after:op.before)
    else op.mesh.sync(op.edits.map(row=>{
      const v=op.mesh.vertices[row.id]
      v.p.copy(redo?row.after:row.before)
      return v
    }))
    ;(redo?this.past:this.future).push(op)
  }
}
