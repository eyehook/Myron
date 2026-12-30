import {Vector3,Matrix4} from './three/three.module.min.js'

const anchor=new Vector3(), tmp=new Vector3(), inverse=new Matrix4(), delta=new Matrix4()
export function query(mesh,center,radius,result){
  result.clear()
  for(const v of mesh.vertices) if(!v.owner && tmp.copy(v.p).applyMatrix4(mesh.frame.matrixWorld).distanceToSquared(center)<=radius*radius) result.add(v)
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
    if(step){
      // Quantize anchor displacement in workspace coordinates, leaving rotation intact.
      inverse.copy(workspace.matrixWorld).invert()
      tmp.setFromMatrixPosition(hand.pose).applyMatrix4(inverse)
      anchor.setFromMatrixPosition(start).applyMatrix4(inverse)
      tmp.sub(anchor).divideScalar(step).round().multiplyScalar(step).add(anchor).applyMatrix4(workspace.matrixWorld)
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
      if(tmp.distanceToSquared(row.before)<1e-24) tmp.copy(row.before)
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
