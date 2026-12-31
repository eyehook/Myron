import {Box3,Matrix3,Matrix4,Vector3} from './three/three.module.min.js'
import {transform} from './edit.js'

function modelMatrix(node,workspace){
  const matrix=new Matrix4()
  for(;node!==workspace;node=node.parent){
    if(!node) throw Error('Detached alignment object')
    if(node.matrixAutoUpdate) node.updateMatrix()
    matrix.premultiply(node.matrix)
  }
  const det=matrix.determinant()
  if(!det || !Number.isFinite(det)) throw Error('Invalid alignment transform')
  return matrix
}

function capture(mesh,key,workspace){
  const {node}=mesh
  if(!node.matrixAutoUpdate) throw Error('Unsupported manual transform')
  const box=new Box3()
  for(const part of mesh.parts) box.union(part.geometry.boundingBox)
  box.applyMatrix4(modelMatrix(mesh.frame,workspace))
  const min=box.min[key],max=box.max[key]
  const inverse=modelMatrix(node.parent,workspace).invert()
  const direction=new Vector3()
  direction[key]=1
  direction.applyMatrix3(new Matrix3().setFromMatrix4(inverse))
  return {mesh,node,box,coordinates:[min,(min+max)/2,max],direction,
    before:transform(node),offset:0,children:[],position:new Vector3()}
}

// Each offset is absolute in model space. The nearest selected ancestor
// already supplies part (or all) of that displacement through inheritance.
function position(row){
  const distance=row.offset-(row.parent?.offset??0)
  const next=row.position.copy(row.before.position).addScaledVector(row.direction,distance)
  if(!row.node.position.equals(next)){
    row.node.position.copy(next)
    row.node.updateMatrix()
  }
}

export class Alignment {
  constructor(selection,axis,workspace){
    if(selection.length<2 || !['X','Y','Z'].includes(axis)) throw Error('Invalid alignment selection or axis')
    this.workspace=workspace
    this.axis=axis
    this.key=axis.toLowerCase()
    this.selection=selection.slice()
    this.rows=this.selection.map(m=>capture(m,this.key,workspace))
    this.reference=this.rows.at(-1)
    this.coordinates=this.reference.coordinates
    this.bounds=new Box3()
    this.byNode=new Map(this.rows.map(r=>[r.node,r]))
    this.delta=new Vector3()
    this.toModel=new Matrix3().setFromMatrix4(workspace.matrixWorld).invert()
    if(!this.toModel.determinant()) throw Error('Invalid workspace transform')
    for(const row of this.rows){
      this.bounds.union(row.box)
      row.options=this.coordinates.map((c,i)=>c-row.coordinates[i])
      for(let p=row.node.parent;p;p=p.parent){
        const parent=this.byNode.get(p)
        if(!parent) continue
        row.parent=parent
        parent.children.push(row)
        break
      }
    }
    // Preflight even mixed choices before the first write.
    for(const row of this.rows) for(const d of row.options) for(const inherited of row.parent?.options??[0]){
      this.delta.copy(row.before.position).addScaledVector(row.direction,d-inherited)
      if(!Number.isFinite(this.delta.lengthSq())) throw Error('Invalid alignment position')
    }
    this.all(1)
  }
  all(index){
    let changed=false
    for(const row of this.rows){
      if(row.offset!==row.options[index]) changed=true
      row.offset=row.options[index]
    }
    if(!changed) return
    for(const row of this.rows) position(row)
    for(const row of this.rows) if(!row.parent) row.node.updateWorldMatrix(true,true)
  }
  begin(hand,mesh){
    const row=this.byNode.get(mesh?.node)
    if(this.grab || !row || row===this.reference) return
    this.toModel.setFromMatrix4(this.workspace.matrixWorld).invert()
    this.grab={hand,row,start:row.offset,origin:hand.position.clone()}
  }
  move(hand){
    const {row,start,origin}=this.grab
    const desired=start+this.delta.subVectors(hand.position,origin).applyMatrix3(this.toModel)[this.key]
    let best=row.offset
    for(const d of row.options) if(Math.abs(d-desired)<Math.abs(best-desired)) best=d
    if(best===row.offset) return
    row.offset=best
    position(row)
    for(const child of row.children) position(child)
    row.node.updateWorldMatrix(true,true)
  }
  finish(history){
    this.grab=null
    history.recordTransforms(this.rows)
  }
}
