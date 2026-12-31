import {Vector3,Matrix4,Matrix3,Box3} from './three/three.module.min.js'
import {restrict,projection,project} from './precision.js'

const anchor=new Vector3(), tmp=new Vector3(), inverse=new Matrix4(), delta=new Matrix4()
const bounds=new Box3()
function partner(mesh,v){
  const id=mesh.pairs?.[v.id]
  return id>=0 && id!==v.id?mesh.vertices[id]:null
}

function secondary(mesh,v,mate,inside,center){
  if(!mate || !inside.has(mate)) return false
  const world=mesh.frame.matrixWorld
  const d=tmp.copy(v.p).applyMatrix4(world).distanceToSquared(center)
  const other=tmp.copy(mate.p).applyMatrix4(world).distanceToSquared(center)
  return d===other?v.id>mate.id:d>other
}

export function query(mesh,center,radius,result,tolerance=1e-7,mirrored){
  mirrored?.clear()
  result.clear()
  // MeshData stores vertices in ascending, stable ID order.
  let first,group=false
  for(const v of mesh.vertices){
    if(v.owner || tmp.copy(v.p).applyMatrix4(mesh.frame.matrixWorld).distanceToSquared(center)>radius*radius) continue
    if(mesh.pairs && partner(mesh,v)?.owner) continue
    first??=v
    if(!group && v.p.distanceToSquared(first.p)>tolerance*tolerance) group=true
    result.add(v)
  }
  if(!group && result.size>1){
    result.clear()
    result.add(first)
  }
  if(mirrored && mesh.pairs) for(const v of result){
    const mate=partner(mesh,v)
    if(mate && !secondary(mesh,v,mate,result,center)) mirrored.add(mate)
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

export function transform(node){
  return {position:node.position.clone(),rotation:node.quaternion.clone(),scale:node.scale.clone()}
}

export function restore(node,state){
  node.position.copy(state.position)
  node.quaternion.copy(state.rotation)
  node.scale.copy(state.scale)
  node.updateWorldMatrix(true,true)
}

// One history entry spans any number of one- and two-hand phases.
class ObjectGrip {
  constructor(mesh,mode){
    this.mode=mode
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
      restrict(tmp,this.mode)
      if(this.mode!=='Free' && tmp.lengthSq()<1e-24) tmp.setScalar(0)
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

function writePosition(mesh,row,p,changed){
  const v=mesh.vertices[row.id]
  if(!v.p.equals(p)){
    v.p.copy(p)
    changed.push(v)
  }
}

// A detached creation owns its buffers and cloned materials. Only a complete
// scene teardown releases texture references shared with other objects.
function collectResources(part,resources,textures){
  if(part.geometry) resources.add(part.geometry)
  for(const material of [part.material].flat()) if(material){
    resources.add(material)
    if(textures) for(const value of Object.values(material)) if(value?.isTexture) resources.add(value)
  }
}

export class History {
  past=[]
  future=[]
  active=0
  grip=null
  get locked(){return !!(this.active || this.grip)}
  discardFuture(){
    if(!this.future.length) return
    const resources=new Set()
    for(const op of this.future) if(op.created){
      for(const part of op.created.parts) collectResources(part,resources,false)
    }
    this.future.length=0
    for(const resource of resources) resource.dispose()
  }
  dispose(scene){
    const resources=new Set()
    scene.traverse(part=>collectResources(part,resources,true))
    for(const stack of [this.past,this.future]) for(const op of stack){
      const mesh=op.created||op.deleted
      if(mesh) for(const part of mesh.parts) collectResources(part,resources,true)
    }
    this.past.length=this.future.length=0
    for(const resource of resources) resource.dispose()
  }
  record(op){
    this.discardFuture()
    this.past.push(op)
  }
  beginGrip(mesh,mode='Free'){
    if(!this.locked) this.grip=mesh?new ObjectGrip(mesh,mode):{workspace:true}
  }
  endGrip(){
    const grip=this.grip
    this.grip=null
    if(!grip?.node) return
    const {node,before}=grip
    if(node.position.equals(before.position) && node.scale.equals(before.scale)) return
    this.record({node,before,after:transform(node)})
  }
  begin(mesh,hand,mode='Free'){
    if(this.grip) return
    const rows=[],primaries=[]
    const center=new Vector3().setFromMatrixPosition(hand.pose)
    function capture(v,mirrored){
      v.owner=hand
      v.mirrored=mirrored
      const row={id:v.id,before:v.p.clone()}
      rows.push(row)
      return row
    }
    let direct=0
    for(const v of hand.inside){
      const mate=partner(mesh,v)
      if(v.owner || mate?.owner || secondary(mesh,v,mate,hand.inside,center)) continue
      const row=capture(v,false)
      direct++
      if(mate){
        if(hand.inside.has(mate)) direct++
        row.mirror=capture(mate,true)
      }
      row.center=mesh.pairs?.[v.id]===v.id
      primaries.push(row)
    }
    if(!rows.length) return
    this.active++
    const axis=mesh.pairs?mesh.symmetry.toLowerCase():null
    hand.grab={mesh,rows,primaries,axis,mode,group:direct>1,start:hand.pose.clone(),
      origin:hand.position?.clone()??center,changed:[]}
  }
  move(hand,workspace,step){
    const grab=hand.grab
    const {mesh,primaries,start,changed,group,mode,axis}=grab
    const world=mesh.frame.matrixWorld
    const space=grab.space??=projection(grab,workspace)
    const {toModel,localToModel,toLocal,normal,correction}=space
    const free=mode==='Free'
    if(free){
      delta.copy(hand.pose).multiply(inverse.copy(start).invert())
      if(step && group){
        tmp.setFromMatrixPosition(hand.pose).applyMatrix4(toModel)
        anchor.setFromMatrixPosition(start).applyMatrix4(toModel)
        snap(tmp.sub(anchor),step).add(anchor).applyMatrix4(workspace.matrixWorld)
        tmp.sub(anchor.setFromMatrixPosition(hand.pose))
        const e=delta.elements
        e[12]+=tmp.x
        e[13]+=tmp.y
        e[14]+=tmp.z
      }
      delta.premultiply(inverse.copy(world).invert()).multiply(world)
    }else{
      // Use the tracked origin, excluding the rotating selection-tip offset.
      if(hand.position) tmp.copy(hand.position)
      else tmp.setFromMatrixPosition(hand.pose)
      tmp.sub(grab.origin).applyMatrix3(linear.setFromMatrix4(toModel))
      project(tmp,mode,normal)
      if(step){
        if(group) snap(tmp,step)
        else{
          anchor.copy(primaries[0].before).applyMatrix4(localToModel)
          snap(tmp.add(anchor),step).sub(anchor)
        }
        project(tmp,mode,normal)
      }
      anchor.copy(tmp).applyMatrix3(toLocal)
    }
    changed.length=0
    for(const row of primaries){
      if(row.fixed) continue
      if(free){
        tmp.copy(row.before).applyMatrix4(delta)
        if(step && !group){
          tmp.applyMatrix4(localToModel)
          snap(tmp,step).applyMatrix4(workspace.matrixWorld).applyMatrix4(inverse.copy(world).invert())
        }
      }else tmp.addVectors(row.before,anchor)
      if(tmp.distanceToSquared(row.before)<1e-24) tmp.copy(row.before)
      else if(row.center){
        if(free) tmp[axis]=0
        else if(correction) tmp.addScaledVector(correction,-tmp[axis])
      }
      writePosition(mesh,row,tmp,changed)
      if(row.mirror){
        tmp.sub(row.before)
        tmp[axis]*=-1
        tmp.add(row.mirror.before)
        writePosition(mesh,row.mirror,tmp,changed)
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
      v.mirrored=false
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
    if(op.replay) op.replay(redo)
    else if(op.node) restore(op.node,redo?op.after:op.before)
    else op.mesh.sync(op.edits.map(row=>{
      const v=op.mesh.vertices[row.id]
      v.p.copy(redo?row.after:row.before)
      return v
    }))
    ;(redo?this.past:this.future).push(op)
  }
}
