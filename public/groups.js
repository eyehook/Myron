import {Box3,Group,Matrix4,Vector3} from './three/three.module.min.js'
import {localBounds,modelBounds,relativeMatrix} from './bounds.js'
import {transform,restore} from './edit.js'

// Members are the selectable entities hidden by this group. Imported
// mesh descendants stay under their existing parents, so only a subset
// of members may be direct children.
export function groupData(node,children,members,frameOf=m=>relativeMatrix(m.frame,node)){
  const leaves=[],bounds=new Box3(),parts=[]
  for(const m of members){
    parts.push(...m.parts)
    const frame=frameOf(m)
    if(m.isGroup){
      for(const leaf of m.leaves) leaves.push({box:leaf.box,matrix:frame.clone().multiply(leaf.matrix)})
    }else leaves.push({box:localBounds(m,new Box3()),matrix:frame})
  }
  for(const leaf of leaves) bounds.union(leaf.box.clone().applyMatrix4(leaf.matrix))
  return {isGroup:true,node,frame:node,children,members,parts,leaves,bounds,revision:0}
}

function exact(node,matrix){
  if(!node.matrixAutoUpdate) throw Error('Unsupported manual transform')
  const state=transform(node)
  matrix.decompose(state.position,state.rotation,state.scale)
  const check=new Matrix4().compose(state.position,state.rotation,state.scale)
  const det=matrix.determinant()
  if(!det || !Number.isFinite(det) || !matrix.elements.every((n,i)=>
    Number.isFinite(n) && Math.abs(n-check.elements[i])<=1e-10*Math.max(1,Math.abs(n)))){
    throw Error('Cannot reparent without shear or distortion')
  }
  return state
}

function insert(parent,node,index){
  parent.add(node)
  parent.children.splice(index,0,parent.children.pop())
}

function under(node,roots){
  for(let p=node;p;p=p.parent) if(roots.has(p)) return true
  return false
}

export function regroup(app,selection,grouping){
  const {scene,meshes}=app.model
  if(grouping?selection.length<2:selection.length!==1 || !selection[0].isGroup) return false
  const live=new Set(meshes)
  if(selection.some(m=>!live.has(m))) return false
  const roots=new Set(selection.map(m=>m.node))
  const children=grouping?selection.filter(m=>!under(m.node.parent,roots)):selection[0].children
  let group=grouping?null:selection[0]
  const node=group?.node??new Group()
  let parent=grouping?children[0].node.parent:node.parent
  const members=grouping?meshes.filter(m=>under(m.node,roots)):group.members
  const base=scene.parent
  if(grouping){
    if(!children.every(m=>m.node.parent===parent)) parent=scene
    const bounds=new Box3()
    for(const m of selection) bounds.union(modelBounds(m,relativeMatrix(m.frame,base),new Box3()))
    const target=new Matrix4().makeTranslation(bounds.getCenter(new Vector3()))
    // A rotated nonuniform parent may require a sheared inverse. Prefer
    // the shared parent, falling back to the model root only for exact TRS.
    function placement(p){
      return exact(node,relativeMatrix(p,base).invert().multiply(target))
    }
    let state
    try{state=placement(parent)}
    catch(error){
      if(parent===scene) throw error
      parent=scene
      state=placement(parent)
    }
    restore(node,state)
    node.name='Group'
    for(let i=1;scene.getObjectByName(node.name);i++) node.name='Group.'+String(i).padStart(3,'0')
  }
  const index=grouping?parent.children.length-children.filter(m=>m.node.parent===parent).length:parent.children.indexOf(node)
  const slot=grouping?meshes.indexOf(members[0]):meshes.indexOf(group)
  const slots=members.map((m,i)=>grouping?meshes.indexOf(m):slot+i)
  const destination=relativeMatrix(parent,base)
  if(grouping) destination.multiply(node.matrix)
  destination.invert()
  // Preflight every conversion before moving any child. Replay uses only
  // recorded TRS values, including compensation for imported parents.
  const rows=children.map(({node:child},i)=>{
    const next=exact(child,relativeMatrix(child,base).premultiply(destination))
    const before=transform(child)
    return {child,parent:grouping?child.parent:parent,
      index:grouping?child.parent.children.indexOf(child):index+i,
      loose:grouping?before:next,grouped:grouping?next:before}
  })
  if(grouping){
    group=groupData(node,children,members,m=>relativeMatrix(m.frame,base).premultiply(destination))
  }
  const ordered=rows.slice().sort((a,b)=>a.index-b.index)
  const op={replay(forward){
    const together=forward===grouping
    if(together){
      for(const row of rows){
        node.add(row.child)
        restore(row.child,row.grouped)
      }
      insert(parent,node,index)
      node.updateWorldMatrix(true,true)
      for(let i=slots.length-1;i>=0;i--) meshes.splice(slots[i],1)
      meshes.splice(slot,0,group)
    }else{
      parent.remove(node)
      for(const row of ordered){
        insert(row.parent,row.child,row.index)
        restore(row.child,row.loose)
      }
      meshes.splice(slot,1)
      members.forEach((m,i)=>meshes.splice(slots[i],0,m))
    }
    const result=forward?(grouping?[group]:children):selection
    app.refreshMeshes(result.length===1?result[0]:result)
  }}
  op.replay(true)
  app.history.record(op)
  return true
}
