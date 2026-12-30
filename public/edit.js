import {Vector3,Matrix4,Box3} from './three/three.module.min.js'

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

export function meshAt(meshes,point){
  let best=-1,distance=Infinity
  for(let i=0;i<meshes.length;i++){
    const {frame,parts}=meshes[i]
    bounds.makeEmpty()
    for(const part of parts) bounds.union(part.geometry.boundingBox)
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

function snap(point,step){
  return point.divideScalar(step).round().multiplyScalar(step)
}

export class History {
  past=[]
  future=[]
  active=0
  begin(mesh,hand){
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
      this.past.push({mesh,edits})
      this.future.length=0
    }
  }
  apply(redo=false){
    if(this.active) return
    const op=(redo?this.future:this.past).pop()
    if(!op) return
    op.mesh.sync(op.edits.map(row=>{
      const v=op.mesh.vertices[row.id]
      v.p.copy(redo?row.after:row.before)
      return v
    }))
    ;(redo?this.past:this.future).push(op)
  }
}
