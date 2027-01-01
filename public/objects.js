import {authored} from './materials.js'
import {extendSelection} from './precision.js'
import {groupData,regroup} from './groups.js'
import * as T from './three/three.module.min.js'
import {MeshData} from './mesh.js'
import {transform,restore} from './edit.js'

const identity=new T.Matrix4()
const reset=transform(new T.Object3D())
const symmetry=mesh=>({symmetry:mesh.symmetry,pairs:mesh.pairs?.slice()??null})

function insert(parent,node,index){
  parent.add(node)
  const children=parent.children
  children.splice(index,0,children.pop())
}

function duplicate(app,mesh,names){
  const {node,parts}=mesh,{scene,meshes}=app.model
  const parent=node.parent,materials=new Map(),nodes=new Map(),states=[]
  function cloneMaterial(m){
    if(!materials.has(m)) materials.set(m,authored(m).clone())
    return materials.get(m)
  }
  function cloneNode(source,recursive){
    const next=source.clone(false)
    nodes.set(source,next)
    if(source.isMesh){
      next.geometry=source.geometry.clone()
      next.material=Array.isArray(source.material)?source.material.map(cloneMaterial):cloneMaterial(source.material)
    }
    if(recursive) for(const child of source.children) next.add(cloneNode(child,true))
    return next
  }
  const copy=cloneNode(node,mesh.isGroup)
  if(!mesh.isGroup) for(const part of parts) if(part!==node) copy.add(cloneNode(part,false))
  function entity(source){
    const target=nodes.get(source.node)
    const base=(source.node.name||source.frame.name||'Mesh').replace(/\.\d{3,}$/,'')
    let i=1
    do target.name=base+'.'+String(i++).padStart(3,'0')
    while(scene.getObjectByName(target.name)||names.has(target.name))
    names.add(target.name)
    if(source.isGroup){
      const members=source.members.map(entity)
      const lookup=new Map(source.members.map((m,i)=>[m,members[i]]))
      return groupData(target,source.children.map(m=>lookup.get(m)),members)
    }
    const result=new MeshData(source.parts.map(part=>nodes.get(part)),target,null,source)
    states.push([result,symmetry(source)])
    return result
  }
  const created=entity(mesh)
  return {created,replay(forward){
    if(forward){
      for(const [m,state] of states) Object.assign(m,state)
      parent.add(copy)
      meshes.push(created)
      copy.updateWorldMatrix(true,true)
    }else{
      parent.remove(copy)
      meshes.splice(meshes.indexOf(created),1)
    }
  }}
}

// GLTFLoader groups material primitives in a single frame. Only those
// render parts belong to this operation, never other child objects.
function descendants(mesh){
  if(mesh.isGroup) return []
  const children=mesh.node.children.filter(child=>!mesh.parts.includes(child))
  for(const part of mesh.parts) if(part!==mesh.node){
    if(part.parent!==mesh.node || !localMatrix(part).equals(identity)) throw Error('Unsupported primitive frame')
    children.push(...part.children)
  }
  return children
}

function deletion(app,mesh){
  const {node}=mesh,parent=node.parent,meshes=app.model.meshes
  const index=meshes.indexOf(mesh),order=parent.children.indexOf(node)
  const children=descendants(mesh).map(child=>({child,parent:child.parent,index:child.parent.children.indexOf(child)}))
  const carrier=new T.Group()
  carrier.name='ParentTransform'
  restore(carrier,transform(node))
  const state=mesh.isGroup?null:symmetry(mesh)
  return {deleted:mesh,replay(forward){
    if(forward){
      mesh.selectedVertices?.clear()
      parent.remove(node)
      if(children.length){
        insert(parent,carrier,order)
        for(const {child} of children) carrier.add(child)
        carrier.updateWorldMatrix(true,true)
      }
      meshes.splice(index,1)
    }else{
      parent.remove(carrier)
      insert(parent,node,order)
      for(const entry of children) insert(entry.parent,entry.child,entry.index)
      node.updateWorldMatrix(true,true)
      meshes.splice(index,0,mesh)
      if(state) Object.assign(mesh,state)
    }
  }}
}

function localMatrix(node){
  if(node.matrixAutoUpdate) node.updateMatrix()
  return node.matrix
}

function compensation(mesh,matrix,selected){
  return descendants(mesh).map(child=>{
    const combined=new T.Matrix4().multiplyMatrices(matrix,localMatrix(child))
    if(!combined.elements.every(Number.isFinite)) throw Error('Invalid child transform')
    const before=transform(child),after=transform(child)
    combined.decompose(after.position,after.rotation,after.scale)
    const check=new T.Matrix4().compose(after.position,after.rotation,after.scale)
    // Keep an extra TRS level when combining these rotations and scales
    // would otherwise require decomposing shear.
    const exact=combined.elements.every((v,i)=>Math.abs(check.elements[i]-v)<=1e-12*Math.max(1,Math.abs(v)))
    if(exact && child.matrixAutoUpdate && !selected.has(child)) return forward=>restore(child,forward?after:before)
    const carrier=new T.Group(),parent=child.parent,index=parent.children.indexOf(child)
    carrier.name='ChildTransform'
    restore(carrier,transform(mesh.node))
    return forward=>{
      if(forward){
        carrier.add(child)
        insert(parent,carrier,index)
      }else{
        parent.remove(carrier)
        insert(parent,child,index)
      }
    }
  })
}

function captureGeometry(mesh,flip){
  const points=new Float64Array(mesh.vertices.length*3)
  let count=0
  for(const v of mesh.vertices){
    v.p.toArray(points,v.id*3)
    count+=v.fans.length
  }
  const fans=new Float64Array(count*6)
  let offset=0
  for(const v of mesh.vertices) for(const fan of v.fans){
    fan.n.toArray(fans,offset)
    fan.base.toArray(fans,offset+3)
    offset+=6
  }
  const buffers=mesh.parts.map(({geometry:g})=>{
    const {position,normal,tangent}=g.attributes
    return {position:position.array.slice(),normal:normal.array.slice(),
      tangent:tangent?.array.slice(),index:flip?g.index.array.slice():null}
  })
  return {points,fans,buffers}
}

function bake(mesh,matrix,flip){
  const normalMatrix=new T.Matrix3().getNormalMatrix(matrix)
  const tmp=new T.Vector3()
  const points=new Float64Array(mesh.vertices.length*3)
  for(const v of mesh.vertices) tmp.copy(v.p).applyMatrix4(matrix).toArray(points,v.id*3)
  const positions=new Map()
  const buffers=mesh.parts.map(({geometry:g})=>{
    const {position,normal,tangent}=g.attributes
    if(tangent && (tangent.isInterleavedBufferAttribute || tangent.itemSize!==4 ||
       tangent.count!==position.count || !(tangent.array instanceof Float32Array))){
      throw Error('Unsupported tangent layout')
    }
    const p=new Float32Array(position.count*3),n=new Float32Array(normal.count*3)
    const t=tangent?new Float32Array(tangent.count*4):null
    positions.set(g,p)
    for(let i=0;i<position.count;i++){
      tmp.fromBufferAttribute(position,i).applyMatrix4(matrix).toArray(p,i*3)
      tmp.fromBufferAttribute(normal,i).applyNormalMatrix(normalMatrix)
      if(!tmp.lengthSq()) throw Error('Invalid surface normal')
      tmp.toArray(n,i*3)
      if(t){
        tmp.fromBufferAttribute(tangent,i).transformDirection(matrix).toArray(t,i*4)
        t[i*4+3]=tangent.getW(i)*(flip?-1:1)
      }
    }
    const index=flip?g.index.array.slice():null
    if(index) for(let i=0;i<index.length;i+=3){
      const j=index[i+1]
      index[i+1]=index[i+2]
      index[i+2]=j
    }
    return {position:p,normal:n,tangent:t,index}
  })
  for(const v of mesh.vertices){
    tmp.fromArray(points,v.id*3)
    for(const {g,i} of v.slots) tmp.toArray(positions.get(g),i*3)
  }
  for(const b of buffers) for(const a of [b.position,b.normal,b.tangent]){
    if(a && !a.every(Number.isFinite)) throw Error('Invalid baked geometry')
  }
  return {points,buffers}
}

function writeGeometry(mesh,state,flip){
  for(const v of mesh.vertices) v.p.fromArray(state.points,v.id*3)
  if(flip) for(const {vs} of mesh.triangles){
    const b=vs[1]
    vs[1]=vs[2]
    vs[2]=b
  }
  mesh.parts.forEach(({geometry:g},i)=>{
    const data=state.buffers[i]
    for(const key of ['position','normal','tangent','index']){
      if(!data[key]) continue
      const attr=key==='index'?g.index:g.attributes[key]
      attr.array.set(data[key])
      attr.needsUpdate=true
    }
  })
  // Recompute face normals and geometric smoothing references only.
  mesh.sync(mesh.vertices,true,false)
  let offset=0
  for(const v of mesh.vertices) for(const fan of v.fans){
    if(state.fans){
      fan.n.fromArray(state.fans,offset)
      fan.base.fromArray(state.fans,offset+3)
      offset+=6
    }else{
      const {g,i}=fan.slots[0]
      fan.n.fromBufferAttribute(g.attributes.normal,i)
    }
  }
}

function resetOperation(mesh,apply,selected){
  const {node}=mesh,matrix=localMatrix(node),unchanged=matrix.equals(identity)
  if(unchanged && (!apply || mesh.symmetry==='Off')) return
  const before=transform(node),state=apply?symmetry(mesh):null
  let original,baked,children,flip
  if(apply && !unchanged){
    const det=matrix.determinant()
    if(!det || !Number.isFinite(det) || !matrix.elements.every(Number.isFinite)) throw Error('Invalid or singular transform')
    flip=det<0
    children=compensation(mesh,matrix,selected)
    baked=bake(mesh,matrix,flip)
    original=captureGeometry(mesh,flip)
  }
  return {replay(forward){
    if(baked){
      writeGeometry(mesh,forward?baked:original,flip)
      for(const change of children) change(forward)
    }
    if(apply){
      Object.assign(mesh,forward?{symmetry:'Off',pairs:null}:state)
      extendSelection(mesh)
    }
    restore(node,forward?reset:before)
  }}
}

function depth(mesh){
  let n=0
  for(let p=mesh.node.parent;p;p=p.parent) n++
  return n
}

export function operate(app,action){
  const {mesh,history}=app
  if(!mesh || app.busy || history.locked) return false
  const selection=app.selection??[mesh]
  if(action==='apply' && selection.some(m=>m.isGroup)) return false
  if(action==='group'||action==='ungroup') return regroup(app,selection,action==='group')
  const selected=new Set(selection.map(m=>m.node))
  for(const node of selected) if(!node.matrixAutoUpdate) throw Error('Unsupported manual transform')
  const ops=[],names=new Set()
  let after=selection
  if(action==='duplicate'){
    for(const m of selection) ops.push(duplicate(app,m,names))
    after=ops.map(op=>op.created)
  }else if(action==='delete'){
    // Validate all frames first. Capture sibling indices and surviving
    // children as each deeper removal takes effect.
    for(const m of selection) descendants(m)
    for(const m of [...selection].sort((a,b)=>depth(b)-depth(a))){
      const op=deletion(app,m)
      op.replay(true)
      ops.push(op)
    }
    after=[]
  }else if(action==='apply'||action==='clear'){
    for(const m of selection){
      const op=resetOperation(m,action==='apply',selected)
      if(op) ops.push(op)
    }
  }else throw Error('Unknown object operation')
  if(!ops.length) return false
  function refresh(list){
    app.refreshMeshes(list.length>1?list:list[0])
  }
  const batch={ops,replay(forward){
    if(forward) for(const op of ops) op.replay(true)
    else for(let i=ops.length-1;i>=0;i--) ops[i].replay(false)
    refresh(forward?after:selection)
  }}
  if(action==='delete') refresh(after)
  else batch.replay(true)
  history.record(batch)
  return true
}
