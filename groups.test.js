import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {History,meshAt} from './public/edit.js'
import {operate} from './public/objects.js'
import {prepare,encode} from './public/files.js'
import {setSymmetry} from './public/precision.js'
import {Alignment} from './public/alignment.js'
import {modelBounds,relativeMatrix} from './public/bounds.js'
import {guides} from './public/guides.js'
import {SelectionBox,select} from './public/selection.js'
import {available,radialItems} from './public/input.js'

const v=(...a)=>new T.Vector3(...a)
const mat=()=>new T.Matrix4()
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-8,a.toArray()+' vs '+b.toArray())
const same=(a,b)=>a.elements.forEach((x,i)=>assert.ok(Math.abs(x-b.elements[i])<1e-9))
const order=(a,b)=>assert.deepEqual(a.map(m=>m.node.uuid),b.map(m=>m.node.uuid))
function fixture(){
  const w=new T.Group(),scene=new T.Group()
  w.add(scene)
  for(const x of [-3,1,6,10]){
    const node=new T.Mesh(new T.BoxGeometry())
    node.name='Block'+x
    node.position.x=x
    scene.add(node)
  }
  w.updateMatrixWorld(true)
  const model=prepare({scene}),[a,b,c,d]=model.meshes
  return {model,w,scene,a,b,c,d,selection:[b,a],history:new History(),
    get mesh(){return this.selection.at(-1)},
    setSelection(list){this.selection=list},
    refreshMeshes(value){this.selection=value?[value].flat():[]}}
}
function group(app,list=app.selection){
  app.selection=list
  assert.ok(operate(app,'group'))
  return app.mesh
}
function bounds(m,w){return modelBounds(m,relativeMatrix(m.frame,w),new T.Box3())}
test('group preserves model placement, order, negative scales, symmetry and exact hierarchy history',()=>{
  const app=fixture(),{w,a,b,c,d,scene,history:h}=app
  w.position.set(4,3,2)
  w.rotation.y=.52
  w.scale.setScalar(.15)
  a.node.rotation.x=.33
  b.node.scale.set(2,-3,1)
  w.updateMatrixWorld(true)
  const initial=[a,b].map(m=>m.node.matrixWorld.clone())
  const pivot=bounds(a,w).union(bounds(b,w)).getCenter(v())
  setSymmetry(a,'Z')
  const pairs=a.pairs,vertex=a.vertices[0]
  const g=group(app)
  same(relativeMatrix(g.node,w),mat().makeTranslation(pivot))
  assert.equal(g.node.isGroup,true)
  order(g.children,[b,a])
  order(app.model.meshes,[g,c,d])
  assert.equal(h.past.length,1)
  for(let i=0;i<4;i++){
    same(a.node.matrixWorld,initial[0]);same(b.node.matrixWorld,initial[1])
    h.apply()
    order(app.selection,[b,a])
    order(app.model.meshes,[a,b,c,d])
    assert.deepEqual(scene.children.map(n=>n.uuid),[a,b,c,d].map(m=>m.node.uuid))
    h.apply(true)
    assert.equal(app.mesh,g)
  }
  assert.equal(a.pairs,pairs)
  assert.equal(a.vertices[0],vertex)
})

test('nested ungroup removes one level at current placement and replay preserves identity',()=>{
  const app=fixture(),{a,b,c,d,history:h,w}=app
  const inner=group(app),outer=group(app,[c,inner])
  assert.notEqual(outer.node.name,inner.node.name)
  outer.node.position.set(1,2,3)
  outer.node.rotation.set(.3,.2,.1)
  outer.node.scale.setScalar(1.4)
  w.updateMatrixWorld(true)
  const initial=[a,b,c].map(m=>m.node.matrixWorld.clone())
  assert.ok(operate(app,'ungroup'))
  order(app.selection,[c,inner])
  assert.equal(app.mesh,inner)
  assert.ok(!outer.node.parent && !outer.node.children.length)
  assert.equal(app.model.meshes.length,3)
  assert.ok(app.model.meshes.includes(d))
  h.apply()
  assert.equal(app.mesh,outer)
  h.apply(true)
  app.selection=[inner]
  operate(app,'ungroup')
  order(app.selection,[b,a])
  ;[a,b,c].forEach((m,i)=>same(m.node.matrixWorld,initial[i]))
})

test('structural parents, implicit descendants and selected descendants move exactly once',()=>{
  const app=fixture(),{w,a,b,c,d,scene,history:h}=app
  const p=new T.Group(),q=new T.Group()
  scene.add(p,q)
  p.rotation.z=.43;p.scale.setScalar(2)
  p.add(a.node)
  a.node.add(b.node)
  q.add(c.node)
  q.position.y=-2
  w.updateMatrixWorld(true)
  const initial=[a,b,c].map(m=>m.node.matrixWorld.clone())
  const g=group(app,[b,c,a])
  order(g.children,[c,a])
  order(app.model.meshes,[g,d])
  assert.equal(b.node.parent,a.node)
  assert.equal(g.node.parent,scene)
  ;[a,b,c].forEach((m,i)=>same(m.node.matrixWorld,initial[i]))
  h.apply()
  assert.equal(a.node.parent,p)
  assert.equal(c.node.parent,q)
  order(app.selection,[b,c,a])
  const next=group(app,[a,c])
  assert.equal(next.parts.length,3)
  operate(app,'ungroup')
  assert.ok(app.model.meshes.includes(b))
  order(app.selection,[a,c])
})

test('shared parent preferred and unrepresentable shear rejects atomically',()=>{
  const app=fixture(),{a,b,scene,history:h}=app
  const parent=new T.Group()
  scene.add(parent);parent.add(a.node,b.node)
  parent.rotation.y=.4
  parent.scale.setScalar(2)
  const g=group(app)
  assert.equal(g.node.parent,parent)
  h.apply()
  parent.scale.set(2,1,3)
  a.node.rotation.z=.5
  const list=app.selection
  assert.throws(()=>operate(app,'group'),/shear/)
  assert.equal(app.selection,list)
  assert.equal(a.node.parent,parent)
  assert.equal(b.node.parent,parent)
  assert.equal(h.future.length,1)
  parent.scale.setScalar(2)
  a.node.rotation.z=0
  h.apply(true)
  g.node.scale.set(2,1,3)
  b.node.rotation.y=.4
  assert.throws(()=>operate(app,'ungroup'),/shear/)
  assert.equal(b.node.parent,g.node)
  assert.equal(a.node.parent,g.node)
})

test('recursive mixed duplication creates independent topology, names and retained resources',()=>{
  const app=fixture(),{a,c,d,history:h}=app
  setSymmetry(a,'Y')
  const inner=group(app),outer=group(app,[inner,c])
  app.selection=[d,outer]
  operate(app,'duplicate')
  const copy=app.mesh,child=copy.children[0],leaf=child.children[1]
  assert.equal(app.selection.length,2)
  assert.ok(copy.isGroup && child.isGroup)
  assert.notEqual(child.node.name,inner.node.name)
  assert.notEqual(leaf.node.uuid,a.node.uuid)
  assert.notEqual(leaf.node.geometry,a.node.geometry)
  assert.notEqual(leaf.node.material,a.node.material)
  assert.notEqual(leaf.vertices[0],a.vertices[0])
  assert.deepEqual(leaf.pairs,a.pairs)
  assert.notEqual(leaf.pairs,a.pairs)
  let disposed=0
  for(const part of copy.parts) part.geometry.addEventListener('dispose',()=>disposed++)
  operate(app,'delete')
  assert.equal(copy.node.parent,null)
  assert.equal(child.node.parent,copy.node)
  assert.equal(leaf.node.parent,child.node)
  assert.equal(app.selection.length,0)
  h.apply()
  assert.equal(app.mesh,copy)
  h.apply()
  assert.equal(disposed,0)
  operate(app,'clear')
  assert.equal(disposed,3)
  assert.equal(outer.node.position.length(),0)
  assert.equal(a.pairs.length,a.vertices.length)
})

test('aggregate gap targeting, additive and replacement boxes, single outline and menu eligibility',()=>{
  const app=fixture(),{w,c}=app
  const g=group(app)
  assert.equal(meshAt(app.model.meshes,v(-1,0,0)),0)
  const display=guides(w),root=w.children.at(-1)
  display.update([g],'XY')
  assert.equal(root.children.filter(o=>o.isLineSegments && o.visible).length,1)
  assert.equal(root.children[2].material.color.getHex(),0xffff00)
  assert.ok(root.children[1].visible && !root.children[0].visible)
  display.dispose()
  const options=()=>radialItems.find(i=>i.label==='Object').children.filter(i=>available(app,i)).map(i=>i.label)
  assert.deepEqual(options(),['Duplicate','Delete','Clear Transforms','Ungroup'])
  assert.ok(!available(app,radialItems.find(i=>i.label==='Symmetry')))
  app.selection=select(app.selection,c,true)
  assert.deepEqual(options(),['Duplicate','Delete','Clear Transforms','Group','Align'])
  assert.equal(operate(app,'apply'),false)
  for(const additive of [true,false]){
    app.selection=[c]
    const hand={point:v(-6),position:v(-6)}
    const drag=new SelectionBox(hand,app.selection,additive,w)
    hand.point.x=hand.position.x=-2
    drag.update(app,w)
    order(app.selection,additive?[c,g]:[g])
  }
})

test('grip, reset, scaling and alignment use group roots and leave member TRS untouched',()=>{
  const app=fixture(),{w,a,b,c,d,history:h}=app
  const g=group(app),other=group(app,[d,c])
  const before=a.node.matrix.clone()
  const l={position:v(),pose:mat()},r={position:v(1,0,0)}
  h.beginGrip(g,'Z',.25,15)
  h.grip.move(l,null,w)
  l.pose.makeRotationZ(1.56)
  h.grip.move(l,null,w)
  near(a.node.getWorldPosition(v()),v(-1,-2,0))
  h.grip.move(l,r,w)
  r.position.x=2
  h.grip.move(l,r,w,true)
  near(a.node.getWorldPosition(v()),v(-5,0,0))
  same(a.node.matrix,before)
  h.endGrip()
  h.apply()
  near(g.node.scale,v(1,1,1))
  h.apply(true)
  const session=new Alignment([g,other],'X',w)
  for(const i of [0,1,2]){
    session.all(i)
    const x=box=>[box.min.x,box.getCenter(v()).x,box.max.x][i]
    assert.ok(Math.abs(x(bounds(g,w))-x(bounds(other,w)))<1e-9)
  }
  session.finish(h)
  same(a.node.matrix,before)
  h.apply()
  near(g.node.position,v(-1,0,0))
  app.selection=[other]
  operate(app,'ungroup')
  const mixed=new Alignment([c,g],'X',w)
  near(c.node.getWorldPosition(v()),g.node.getWorldPosition(v()))
  mixed.finish(h)
  h.apply()
  const reverse=new Alignment([g,c],'X',w)
  reverse.begin(l,g)
  l.position.x=20
  reverse.move(l)
  assert.ok(Math.abs(bounds(g,w).min.x-bounds(c,w).min.x)<1e-8)
  reverse.finish(h)
  same(a.node.matrix,before)
})

test('GLB exports ordered nested groups as transform nodes with all original geometry',async()=>{
  const app=fixture()
  const inner=group(app),outer=group(app,[app.c,inner])
  outer.node.rotation.z=.4
  outer.node.scale.setScalar(1.2)
  app.w.updateMatrixWorld(true)
  globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  const glb=await encode(app.scene)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,new DataView(glb).getUint32(12,true))))
  const node=g=>json.nodes.find(n=>n.name===g.node.name)
  assert.equal(json.meshes.length,4)
  assert.equal(node(outer).mesh,undefined)
  assert.deepEqual(node(outer).children.map(i=>json.nodes[i].name),[app.c.node.name,inner.node.name])
  assert.equal(node(inner).children.length,2)
  assert.equal(json.nodes.length,7)
  if(process.env.MYRON_GROUP_SAMPLE){
    const {writeFile}=await import('node:fs/promises')
    await writeFile(process.env.MYRON_GROUP_SAMPLE,new Uint8Array(glb))
  }
})

test('pre-group vertex history, group plus mesh grip and clear replay leave member data intact',()=>{
  const app=fixture(),{a,c,w,history:h}=app
  const vertex=a.vertices[0],p=vertex.p.clone()
  const hand={pose:mat(),inside:new Set([vertex]),position:v()}
  h.begin(a,hand)
  hand.pose.makeTranslation(.2,.15,.1)
  h.move(hand,w,0)
  h.end(hand)
  const edited=vertex.p.clone()
  assert.ok(edited.distanceTo(p)>.1)
  const g=group(app)
  const local=a.node.matrix.clone()
  const start=g.node.position.clone()
  app.selection=[g,c]
  h.beginGrip(app.selection,'X',.25,15)
  h.grip.move(hand,null,w)
  hand.position.set(.31,4,-2)
  h.grip.move(hand,null,w)
  h.endGrip()
  near(g.node.position,start.clone().add(v(.25,0,0)))
  near(c.node.position,v(6.25,0,0))
  operate(app,'clear')
  same(g.node.matrix,mat())
  same(c.node.matrix,mat())
  same(a.node.matrix,local)
  h.apply()
  near(c.node.position,v(6.25,0,0))
  h.apply()
  h.apply()
  h.apply()
  near(vertex.p,p)
  for(let i=0;i<4;i++) h.apply(true)
  near(vertex.p,edited)
  same(g.node.matrix,mat())
})

test('rotated group model bounds enclose individual boxes without padded corners',()=>{
  const app=fixture(),{a,b,w}=app
  a.node.position.y=-3
  b.node.position.y=1
  const g=group(app)
  g.node.rotation.z=Math.PI/4
  w.updateMatrixWorld(true)
  const combined=bounds(a,w).union(bounds(b,w))
  const actual=bounds(g,w)
  near(combined.min,actual.min)
  near(combined.max,actual.max)
  assert.ok(g.bounds.clone().applyMatrix4(g.node.matrix).max.x>actual.max.x+1)
  const display=guides(w),root=w.children.at(-1)
  display.update([app.c,g],'YZ',null,null,'X')
  const plane=root.children.find(n=>n.isMesh && n.visible)
  assert.ok(Math.abs(plane.position.x-actual.getCenter(v()).x)<1e-9)
  display.dispose()
})
