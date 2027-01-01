import {localBounds,modelBounds} from './bounds.js'
import {Quaternion,Vector3,Matrix4,Matrix3,Box3} from './three/three.module.min.js'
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

export function query(mesh,center,radius,result,tolerance=1e-7,mirrored,painting=false){
  mirrored?.clear()
  result.clear()
  // MeshData stores vertices in ascending, stable ID order.
  let first,group=false,collection=false
  for(const v of mesh.vertices){
    if(tmp.copy(v.p).applyMatrix4(mesh.frame.matrixWorld).distanceToSquared(center)>radius*radius) continue
    if(!painting && mesh.selectedVertices?.has(v)) collection=true
    if(v.owner || partner(mesh,v)?.owner) continue
    first??=v
    if(!group && v.p.distanceToSquared(first.p)>tolerance*tolerance) group=true
    result.add(v)
  }
  if(collection){
    for(const v of result) if(!mesh.selectedVertices.has(v)) result.delete(v)
    for(const v of mesh.selectedVertices) if(v.owner || partner(mesh,v)?.owner){
      result.clear()
      return false
    }
  }
  if(!painting && !collection && !group && result.size>1){
    result.clear()
    result.add(first)
  }
  const targets=collection?mesh.selectedVertices:result
  if(mirrored && mesh.pairs) for(const v of targets){
    const mate=partner(mesh,v)
    if(mate && !secondary(mesh,v,mate,targets,center)) mirrored.add(mate)
  }
  return collection
}

export function meshAt(meshes,point){
  let best=-1,distance=Infinity
  for(let i=0;i<meshes.length;i++){
    const {frame}=meshes[i]
    localBounds(meshes[i],bounds)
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

const axes={X:new Vector3(1,0,0),Y:new Vector3(0,1,0),Z:new Vector3(0,0,1)}
const normal={XY:'Z',XZ:'Y',YZ:'X'}
const turn=new Quaternion(),axis=new Vector3(),check=new Matrix4()

// Cache XY prefixes and Z factors separately, in the original XYZ order.
const grids=new Map()
export function rotationGrid(increment){
  if(grids.has(increment)) return grids.get(increment)
  const n=Math.round(2*Math.PI/increment)
  const xy=new Float64Array(4*n*(n/2+1)),z=new Float64Array(2*n)
  const x=new Quaternion(),row=new Quaternion()
  let offset=0
  for(let i=0;i<n;i++){
    x.setFromAxisAngle(axes.X,i*increment)
    z[2*i]=x.w
    z[2*i+1]=x.x
    for(let j=-n/4;j<=n/4;j++){
      row.setFromAxisAngle(axes.Y,j*increment).premultiply(x).toArray(xy,offset)
      offset+=4
    }
  }
  const grid={xy,z}
  grids.set(increment,grid)
  return grid
}

const zTurn=new Quaternion(),contender=new Quaternion()
function gridPose(out,rows,i,angles,k){
  zTurn.set(0,0,angles[k+1],angles[k])
  return out.fromArray(rows,i).multiply(zTurn).normalize()
}
export function snapTurn(target,grid,start,startInverse){
  target.multiply(start)
  const {x,y,z,w}=target,rows=grid.xy,angles=grid.z
  let score=Math.abs(target.dot(start)),best=-1,angle=0
  for(let i=0;i<rows.length;i+=4){
    const a=rows[i],b=rows[i+1],c=rows[i+2],d=rows[i+3]
    // dot(target, XY * Z) = u cos(Z/2) + v sin(Z/2).
    // Its squared magnitude cannot exceed u² + v², even for continuous Z.
    const u=x*a+y*b+z*c+w*d
    const v=x*b-y*a+z*d-w*c
    if(u*u+v*v<=score*score) continue
    for(let k=0;k<angles.length;k+=2){
      const match=Math.abs(u*angles[k]+v*angles[k+1])
      // The factored dot can differ by a few ulps. Use the original
      // normalized quaternion and operation order for close decisions.
      if(match<score+1e-12-1e-14) continue
      let next=match
      if(match<=score+1e-12+1e-14){
        if(best>=0) score=Math.abs(target.dot(gridPose(contender,rows,best,angles,angle)))
        next=Math.abs(target.dot(gridPose(contender,rows,i,angles,k)))
      }
      if(next>score+1e-12){
        score=next
        best=i
        angle=k
      }
    }
  }
  if(best<0) return target.identity()
  return gridPose(target,rows,best,angles,angle).multiply(startInverse)
}

// Canonicalize q and -q before rounding. Projecting the vector part onto
// the allowed axis and renormalizing gives the twist without the swing.
function relativeTurn(q,allowed,increment){
  axis.set(q.x,q.y,q.z)
  if(q.w<0) axis.negate()
  if(allowed) axis.projectOnVector(allowed)
  const length=axis.length()
  if(length<1e-12) return q.identity()
  let angle=2*Math.atan2(length,Math.abs(q.w))
  if(increment) angle=Math.round(angle/increment)*increment
  return q.setFromAxisAngle(axis.divideScalar(length),angle)
}

// Conjugation works for reflected parents too. Reject a non-rigid result
// instead of decomposing shear or changing the object's signed scale.
function parentTurn(q,toParent,fromParent){
  if(q.x===0 && q.y===0 && q.z===0) return true
  delta.makeRotationFromQuaternion(q).premultiply(toParent).multiply(fromParent)
  q.setFromRotationMatrix(delta).normalize()
  check.makeRotationFromQuaternion(q)
  for(let i=0;i<12;i++) if(!(Math.abs(check.elements[i]-delta.elements[i])<1e-8)) return false
  return true
}

// One history entry spans any number of one- and two-hand phases.
class ObjectGrip {
  constructor(mesh,mode,step,degrees){
    this.mode=mode
    this.step=step
    this.increment=step?degrees*Math.PI/180:0
    this.allowed=axes[normal[mode]||mode]
    this.grid=this.increment && !this.allowed?rotationGrid(this.increment):null
    this.modelStart=new Quaternion()
    this.modelInverse=new Quaternion()
    this.meshes=[mesh].flat()
    const selected=new Set(this.meshes.map(m=>m.node))
    this.rows=[]
    for(const node of selected){
      let parent=node.parent
      while(parent && !selected.has(parent)) parent=parent.parent
      if(parent) continue // Inherits the full change from a selected ancestor.
      const det=node.parent.matrixWorld.determinant()
      if(!node.matrixAutoUpdate || !det || !Number.isFinite(det)) this.blocked=true
      this.rows.push({node,before:transform(node),toParent:new Matrix4(),fromParent:new Matrix4(),
        offset:new Vector3(),originalOffset:new Vector3(),resetPosition:node.position.clone(),
        accepted:new Quaternion(),candidate:new Quaternion()})
    }
    this.toModel=new Matrix4()
    this.box=new Box3()
    this.origin=new Vector3()
    this.displacement=new Vector3()
    this.view=new Quaternion()
    this.viewInverse=new Quaternion()
    this.initialInverse=new Quaternion()
    this.collective=new Quaternion()
    this.totalScale=1
  }
  phase(a,b,workspace){
    this.a=a
    this.b=b
    this.toModel.copy(workspace.matrixWorld).invert()
    this.box.makeEmpty()
    for(const mesh of this.meshes){
      delta.multiplyMatrices(this.toModel,mesh.frame.matrixWorld)
      this.box.union(modelBounds(mesh,delta,bounds))
    }
    this.box.getSize(tmp)
    this.dimension=Math.max(tmp.x,tmp.y,tmp.z)
    this.minimum=0
    this.phaseScale=this.totalScale
    for(const row of this.rows){
      const {node,toParent,fromParent,offset}=row
      row.start=transform(node)
      row.resetStart=row.resetPosition.clone()
      toParent.copy(node.parent.matrixWorld).invert().multiply(workspace.matrixWorld)
      this.box.getCenter(offset).applyMatrix4(toParent).sub(node.position)
      if(!this.initialized) row.originalOffset.copy(offset)
      toParent.setPosition(0,0,0)
      fromParent.copy(toParent).invert()
      row.accepted.identity()
      const s=node.scale
      this.minimum=Math.max(this.minimum,Math.min(1,1e-6/Math.min(Math.abs(s.x),Math.abs(s.y),Math.abs(s.z))))
    }
    this.initialized=true
    if(!b){
      this.modelStart.copy(this.collective)
      if(this.grid && this.meshes.length===1){
        const {node,fromParent}=this.rows[0]
        delta.makeRotationFromQuaternion(node.quaternion).premultiply(fromParent)
        if(delta.determinant()<0) delta.scale(axis.set(-1,1,1))
        this.modelStart.setFromRotationMatrix(check.extractRotation(delta)).normalize()
      }
      this.modelInverse.copy(this.modelStart).invert()
      this.origin.copy(a.position)
      this.view.setFromRotationMatrix(delta.extractRotation(workspace.matrixWorld)).normalize()
      this.viewInverse.copy(this.view).invert()
      if(a.pose) this.initialInverse.setFromRotationMatrix(a.pose).normalize().invert()
    }else{
      this.distance=a.position.distanceTo(b.position)
      this.resized=false
    }
  }
  move(a,b,workspace,modifier=false){
    if(this.blocked) return
    const {step,rows}=this
    const changed=!!modifier!==!!this.modifier
    this.modifier=!!modifier
    if(changed && modifier && this.initialized){
      // Track the same translations and scales without any wrist turns.
      // Keep the live two-hand distance and dimension when restoring it.
      this.collective.identity()
      for(const row of rows){
        const {node}=row
        node.position.copy(row.resetPosition)
        node.quaternion.copy(row.before.rotation)
        row.start.position.copy(row.resetStart)
        row.offset.copy(row.originalOffset).multiplyScalar(this.phaseScale)
        node.updateWorldMatrix(false,true)
      }
    }
    if(a!==this.a || b!==this.b || (changed && !b)){
      this.phase(a,b,workspace)
      return
    }
    if(!b){
      const d=this.displacement.subVectors(a.position,this.origin).applyMatrix3(linear.setFromMatrix4(this.toModel))
      restrict(d,this.mode)
      if(this.mode!=='Free' && d.lengthSq()<1e-24) d.setScalar(0)
      if(step) snap(d,step)
      if(!modifier && a.pose){
        turn.setFromRotationMatrix(a.pose).normalize().multiply(this.initialInverse)
        turn.premultiply(this.viewInverse).multiply(this.view)
        if(this.grid) snapTurn(turn,this.grid,this.modelStart,this.modelInverse)
        else if(this.allowed) relativeTurn(turn,this.allowed,this.increment)
        let valid=true
        for(const row of rows){
          if(!parentTurn(row.candidate.copy(turn),row.toParent,row.fromParent)){valid=false;break}
        }
        if(valid){
          for(const row of rows) row.accepted.copy(row.candidate)
          this.collective.multiplyQuaternions(turn,this.modelStart)
        }
      }
      for(const row of rows){
        const {node,start,offset,accepted}=row
        tmp.copy(d).applyMatrix3(linear.setFromMatrix4(row.toParent))
        row.resetPosition.addVectors(row.resetStart,tmp)
        node.position.addVectors(start.position,tmp)
        node.quaternion.multiplyQuaternions(accepted,start.rotation)
        node.position.add(tmp.copy(offset).sub(anchor.copy(offset).applyQuaternion(accepted)))
        node.updateWorldMatrix(false,true)
      }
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
      else factor=Math.max(this.minimum,factor)
      if(!(factor>0 && Number.isFinite(factor))) return
      this.totalScale=this.phaseScale*factor
      for(const row of rows){
        const {node,start}=row
        node.scale.copy(start.scale).multiplyScalar(factor)
        node.position.copy(start.position).addScaledVector(row.offset,1-factor)
        row.resetPosition.copy(row.resetStart).addScaledVector(row.originalOffset,this.phaseScale-this.totalScale)
        node.updateWorldMatrix(false,true)
      }
    }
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
  stroke=null
  box=null
  alignment=null
  get locked(){return !!(this.active || this.grip || this.stroke || this.box || this.alignment)}
  discardFuture(){
    if(!this.future.length) return
    const resources=new Set()
    for(const entry of this.future) for(const op of entry.ops??[entry]){
      for(const g of op.afterGeometry??[]) resources.add(g)
      if(!op.created) continue
      for(const part of op.created.parts) collectResources(part,resources,false)
    }
    this.future.length=0
    for(const resource of resources) resource.dispose()
  }
  dispose(scene){
    const resources=new Set()
    scene.traverse(part=>collectResources(part,resources,true))
    for(const stack of [this.past,this.future]) for(const entry of stack) for(const op of entry.ops??[entry]){
      for(const g of op.beforeGeometry??[]) resources.add(g)
      for(const g of op.afterGeometry??[]) resources.add(g)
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
  beginGrip(mesh,mode='Free',step=0,degrees=0){
    if(!this.locked) this.grip=mesh?new ObjectGrip(mesh,mode,step,degrees):{workspace:true}
  }
  endGrip(){
    const grip=this.grip
    this.grip=null
    if(grip?.rows) this.recordTransforms(grip.rows)
  }
  recordTransforms(rows){
    const changes=[]
    for(const {node,before} of rows){
      if(node.position.equals(before.position) && node.scale.equals(before.scale) && node.quaternion.equals(before.rotation)) continue
      turn.copy(before.rotation).invert().multiply(node.quaternion)
      if(node.position.distanceToSquared(before.position)<1e-24 && node.scale.distanceToSquared(before.scale)<1e-24 &&
         Math.hypot(turn.x,turn.y,turn.z)<1e-12) restore(node,before)
      else changes.push({node,before,after:transform(node)})
    }
    if(changes.length) this.record({replay(redo){
      for(const change of changes) restore(change.node,redo?change.after:change.before)
    }})
  }
  begin(mesh,hand,mode='Free',targets=hand.inside){
    if(mesh.isGroup || this.grip || this.stroke || this.box || this.alignment) return
    const rows=[],primaries=[]
    const center=new Vector3().setFromMatrixPosition(hand.pose)
    function capture(v,mirrored){
      v.owner=hand
      v.mirrored=mirrored
      const row={id:v.id,before:v.p.clone()}
      rows.push(row)
      return row
    }
    let direct=0,first,distinct=false
    if(targets===mesh.selectedVertices){
      for(const v of targets) if(v.owner || partner(mesh,v)?.owner) return
    }
    for(const v of targets){
      first??=v
      if(!distinct && v.p.distanceToSquared(first.p)>1e-14) distinct=true
      const mate=partner(mesh,v)
      if(v.owner || mate?.owner || secondary(mesh,v,mate,targets,center)) continue
      const row=capture(v,false)
      direct++
      if(mate){
        if(targets.has(mate)) direct++
        row.mirror=capture(mate,true)
      }
      row.center=mesh.pairs?.[v.id]===v.id
      primaries.push(row)
    }
    if(!rows.length) return
    this.active++
    const axis=mesh.pairs?mesh.symmetry.toLowerCase():null
    hand.grab={mesh,rows,primaries,axis,mode,group:targets===mesh.selectedVertices?distinct:direct>1,start:hand.pose.clone(),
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
