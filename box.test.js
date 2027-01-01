import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {controls} from './public/input.js'
import {History} from './public/edit.js'
import {select,SelectionBox,boxSelection} from './public/selection.js'
import {guides} from './public/guides.js'
import {setSymmetry} from './public/precision.js'
import {workspace,settings,markers} from './public/view.js'
import {prepare,encode} from './public/files.js'
import {Alignment} from './public/alignment.js'
import {operate} from './public/objects.js'

const v=(...args)=>new T.Vector3(...args)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-8,a.toArray()+' vs '+b.toArray())
const order=(list,expected)=>assert.deepEqual(list.map(m=>m.node.id),expected.map(m=>m.node.id))
function fixture(t){
  const scene=new T.Group(),history=new History()
  for(const x of [-2,0,2]){
    const mesh=new T.Mesh(new T.BoxGeometry())
    mesh.position.x=x
    scene.add(mesh)
  }
  const model=prepare({scene}),[a,b,c]=model.meshes
  workspace.add(scene)
  workspace.updateMatrixWorld(true)
  t.after(()=>{
    workspace.remove(scene)
    workspace.position.setScalar(0)
    workspace.quaternion.identity()
    workspace.scale.setScalar(1)
    workspace.updateMatrixWorld(true)
  })
  const app={model,history,selection:[c,b],scene:new T.Scene(),reset(){},
    menu:{panel:{removePointer(){}},ui:{setValue(){assert.fail('resize leaked')}}},
    get mesh(){return this.selection.at(-1)},
    activate(i,toggle){this.selection=select(this.selection,model.meshes[i],toggle)},
    setSelection(list,owner){if(history.locked) assert.equal(owner,history.box);this.selection=list},
    refreshMeshes(list){this.selection=list?[list].flat():[]}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,gripSpace:new T.Matrix4(),targetRaySpace:new T.Matrix4(),
    gamepad:{axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const [l,r]=sources
  const pose=m=>m&&({transform:{matrix:m.elements}})
  const frame={session:{inputSources:sources,visibilityState:'visible'},getPose:pose,getViewerPose:()=>pose(new T.Matrix4())}
  const step=()=>tick(frame,.01)
  const button=(hand,index,pressed)=>{hand.gamepad.buttons[index].pressed=pressed;step()}
  const aim=(hand,x,y=0,z=0)=>{
    const p=v(x,y,z).applyMatrix4(workspace.matrixWorld)
    hand.targetRaySpace.setPosition(p.x,p.y,p.z+.065)
    step()
  }
  step()
  return {app,a,b,c,l,r,step,button,aim,history}
}

test('replacement grows, touches, contracts, latches and preserves redo',t=>{
  const {app,a,b,c,l,r,button,aim,history:h}=fixture(t)
  h.future.push({replay(){assert.fail('redo leaked')}})
  aim(l,-3)
  button(l,0,true)
  aim(l,-2.996)
  assert.ok(!h.box.dragging)
  order(app.selection,[c,b])
  button(r,4,true)
  aim(l,-2.5)
  order(app.selection,[a])
  aim(l,1.5)
  order(app.selection,[a,b,c])
  aim(l,.25)
  order(app.selection,[a,b])
  const current=app.selection
  aim(l,.1)
  assert.equal(app.selection,current)
  aim(l,-3)
  assert.ok(h.box.dragging)
  assert.equal(app.selection.length,0)
  aim(l,3)
  button(l,0,false)
  assert.ok(!h.locked)
  assert.equal(h.future.length,1)
  assert.equal(h.past.length,0)
  assert.equal(new Alignment(app.selection,'Y',workspace).reference.mesh,c)
  operate(app,'duplicate')
  assert.equal(app.selection.length,3)
  assert.equal(app.mesh.node.position.x,2)
  h.apply()
  order(app.selection,[a,b,c])
})

test('additive selection ranks only additions and restores original order when they leave',t=>{
  const {app,a,b,c,r,button,aim}=fixture(t)
  aim(r,3,2,2)
  button(r,4,true);button(r,0,true);button(r,4,false)
  aim(r,-3,-2,-2)
  order(app.selection,[c,b,a])
  aim(r,-1,-1,-1)
  order(app.selection,[c,b])
  button(r,0,false)
  assert.equal(app.mesh,b)
  app.selection=[a]
  aim(r,-3)
  button(r,4,true);button(r,0,true)
  aim(r,3)
  order(app.selection,[a,b,c])
  aim(r,0)
  order(app.selection,[a,b])
  button(r,0,false)
})

test('active ranking updates with unchanged membership and stable equal distances',t=>{
  const {app,a,b,c,r,button,aim}=fixture(t)
  for(const mesh of [a,b,c]) mesh.node.scale.x=6
  workspace.updateMatrixWorld(true)
  aim(r,0,2)
  button(r,0,true)
  aim(r,1,0)
  order(app.selection,[a,c,b])
  aim(r,-1,0)
  order(app.selection,[b,c,a])
  aim(r,1.01,0)
  order(app.selection,[a,b,c])
  button(r,0,false)
  assert.equal(app.mesh,c)
})

test('transformed workspace and nested boxes use model axes, physical threshold and independent bounds',t=>{
  const {app,a,b,c,r,button,aim,history:h}=fixture(t)
  a.node.add(b.node)
  a.node.rotation.z=Math.PI/2
  a.node.scale.set(-2,1,.5)
  b.node.position.x=2
  workspace.rotation.set(.4,.7,.2)
  workspace.position.set(1,2,3)
  workspace.scale.setScalar(.02)
  workspace.updateMatrixWorld(true)
  aim(r,-3,-5,-1)
  button(r,0,true)
  aim(r,-3+boxSelection.threshold/.04,-5,-1)
  assert.ok(!h.box.dragging)
  aim(r,-1,-3,1)
  near(h.box.bounds.min,v(-3,-5,-1))
  near(h.box.bounds.max,v(-1,-3,1))
  order(app.selection,[b])
  aim(r,3,2,1)
  assert.equal(app.selection.length,3)
  assert.equal(app.mesh,c)
  button(r,0,false)
})

test('ownership blocks other inputs, cancels on tracking loss and requires fresh presses',t=>{
  const {app,a,b,c,l,r,step,button,aim,history:h}=fixture(t)
  aim(r,-3)
  button(r,0,true)
  aim(r,-2)
  assert.equal(app.mesh,a)
  l.gripSpace.makeRotationZ(Math.PI/2)
  l.gamepad.axes[3]=1
  for(const i of [0,1,4,5]) button(l,i,true)
  button(r,5,true)
  assert.ok(!app.scene.children[0].visible)
  assert.ok(!h.grip && !h.active)
  assert.equal(app.mesh,a)
  r.targetRaySpace=null
  step()
  order(app.selection,[c,b])
  assert.ok(!h.locked)
  r.targetRaySpace=new T.Matrix4()
  l.gripSpace.identity()
  step()
  assert.ok(!h.locked)
  order(app.selection,[c,b])
  for(const i of [0,1,4,5]) button(l,i,false)
  button(r,5,false);button(r,0,false)
  aim(l,3)
  button(l,0,true)
  aim(l,-3)
  button(r,0,true);button(r,1,true)
  button(l,0,false)
  step()
  assert.ok(!h.locked)
  order(app.selection,[b,c,a])
})

test('live guides use pooled volume and single yellow outline, restore symmetry and stay out of GLB',async t=>{
  const {app,a}=fixture(t)
  setSymmetry(a,'X')
  const display=guides(workspace),root=workspace.children.at(-1)
  t.after(()=>display.dispose())
  const hand={point:v(-3,0,0),position:v(-3,0,0)}
  const box=app.history.box=new SelectionBox(hand,app.selection,false,workspace)
  const update=()=>display.update(app.selection,'XY',null,box)
  update()
  assert.equal(workspace.children.at(-1),root)
  hand.point.x=hand.position.x=-2
  box.update(app,workspace)
  update()
  const volume=workspace.children.at(-1),[local,move,line]=root.children
  assert.ok(volume.visible && volume.material.transparent)
  assert.equal(volume.geometry.index.count,36)
  assert.equal(volume.children[0].geometry.attributes.position.count,24)
  near(volume.scale,v(1,0,0))
  near(volume.position,v(-2.5,0,0))
  assert.equal(line.material.color.getHex(),0xffff00)
  assert.ok(!local.visible && !move.visible)
  globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  const glb=await encode(app.model.scene)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,new DataView(glb).getUint32(12,true))))
  assert.equal(json.meshes.length,3)
  assert.equal(json.nodes.length,4)
  display.update(a,'XY')
  assert.ok(!volume.visible && !line.visible && local.visible && move.visible)
})

function vertexFixture(t){
  const f=fixture(t)
  f.app.setSelection([f.b])
  const prior={...settings}
  Object.assign(settings,{tool:'Vertex Select',snap:false,constraint:'Free'})
  t.after(()=>Object.assign(settings,prior))
  f.selected=f.b.selectedVertices
  f.at=(hand,i)=>f.aim(hand,...f.b.vertices[i].p.toArray())
  f.click=hand=>{f.button(hand,0,true);f.button(hand,0,false)}
  return f
}

test('paint with either hand, freeze A, reserve the stroke, select over another object and clear B in stages',t=>{
  const {app,b,l,r,button,at,aim,click,history:h,selected}=vertexFixture(t)
  h.future.push({replay(){assert.fail('redo leaked')}})
  at(l,0);button(l,0,true);at(l,1)
  at(r,2);button(r,0,true);button(r,1,true)
  button(r,4,true);aim(l,2);button(l,0,false)
  assert.equal(selected.size,2)
  assert.equal(app.mesh,b)
  assert.ok(!h.locked)
  button(r,0,false);button(r,1,false);button(r,4,false)
  button(r,4,true);button(r,0,true);button(r,4,false);at(r,3);button(r,0,false)
  assert.equal(selected.size,4)
  at(l,4);click(l)
  assert.equal(selected.size,1)
  assert.ok(selected.has(b.vertices[4]))
  aim(l,2);button(r,4,true);click(l);button(r,4,false)
  assert.equal(selected.size,1)
  click(l)
  assert.equal(selected.size,0)
  assert.equal(app.mesh,b)
  at(l,2);click(l)
  button(r,5,true);button(r,5,true)
  assert.equal(selected.size,0)
  assert.equal(app.mesh,b)
  button(r,5,false);button(r,5,true);button(r,5,false)
  assert.equal(app.selection.length,0)
  aim(l,2);click(l)
  assert.equal(app.mesh,app.model.meshes[2])
  assert.equal(settings.tool,'Vertex Select')
  assert.equal(h.past.length,0)
  assert.equal(h.future.length,1)
})

test('vertex box caches transformed positions, shrinks, mirrors and preserves original additive picks',t=>{
  const {app,b,l,r,button,aim,history:h,selected}=vertexFixture(t)
  workspace.rotation.y=.3
  workspace.scale.setScalar(.6)
  b.node.rotation.z=Math.PI/2
  b.node.scale.set(2,1,2)
  workspace.updateMatrixWorld(true)
  setSymmetry(b,'X')
  aim(l,-.8,-1.5,-1.2);button(l,0,true)
  assert.ok(!h.box.dragging)
  aim(l,.8,-.7,1.2)
  assert.equal(selected.size,8)
  const cached=h.box.points
  aim(l,0,-.8,0)
  assert.equal(h.box.points,cached)
  assert.equal(selected.size,2)
  button(l,0,false)
  const first=[...selected]
  aim(l,.8,-1.5,-1.2);button(r,4,true);button(l,0,true);button(r,4,false)
  aim(l,0,-.6,1.2)
  assert.equal(selected.size,6)
  aim(l,.7,-.7,0)
  assert.equal(selected.size,2)
  assert.ok(first.every(v=>selected.has(v)))
  button(l,0,false)
  assert.equal(app.mesh,b)
  assert.equal(h.past.length,0)
})

test('tracking loss keeps paint, cancels vertex box, and waits for fresh presses',t=>{
  const {b,l,button,at,aim,step,history:h,selected}=vertexFixture(t)
  const pose=l.targetRaySpace
  at(l,0);button(l,0,true);at(l,1)
  l.targetRaySpace=null;step()
  assert.equal(selected.size,2)
  assert.ok(!h.locked)
  l.targetRaySpace=pose;at(l,3)
  assert.equal(selected.size,2)
  button(l,0,false)
  aim(l,-1,-1,-1);button(l,0,true);aim(l,1,1,1)
  assert.equal(selected.size,8)
  l.targetRaySpace=null;step()
  assert.ok(!h.locked)
  assert.equal(selected.size,2)
  assert.ok(selected.has(b.vertices[0]) && selected.has(b.vertices[1]))
  l.targetRaySpace=pose;step()
  assert.ok(!h.locked)
})

test('collection grab owns all selected vertices, permits independent grabs and replays after clearing',t=>{
  const {b,l,r,button,at,aim,step,history:h,selected}=vertexFixture(t)
  at(l,0);button(l,0,true);at(l,1);button(l,0,false)
  settings.tool='Vertex Transform'
  const before=b.vertices.map(v=>v.p.clone())
  at(l,0)
  assert.ok(step()[0].collection)
  button(l,0,true)
  at(r,1);button(r,0,true)
  assert.equal(h.active,1)
  button(r,0,false);at(r,2);button(r,0,true)
  assert.equal(h.active,2)
  button(r,0,false)
  aim(l,...before[0].clone().add(v(.1,0,0)).toArray())
  button(l,0,false)
  assert.equal(h.past.length,1)
  assert.equal(selected.size,2)
  for(const [i,vertex] of b.vertices.entries()) near(vertex.p,before[i].clone().add(v(i<2?.1:0,0,0)))
  h.apply()
  assert.equal(selected.size,2)
  near(b.vertices[1].p,before[1])
  button(r,5,true);button(r,5,false)
  assert.equal(selected.size,0)
  h.apply(true)
  near(b.vertices[1].p,before[1].clone().add(v(.1,0,0)))
})

test('selected pair moves once with snapping and constraints, axis changes only extend membership',t=>{
  const {b,l,at,click,button,aim,selected,step,history}=vertexFixture(t)
  at(l,0);click(l)
  setSymmetry(b,'X')
  assert.equal(selected.size,2)
  settings.tool='Vertex Transform'
  settings.snap=true
  settings.step=.1
  settings.constraint='X'
  const a=b.vertices[0],mate=b.vertices[b.pairs[a.id]]
  const start=a.p.clone()
  button(l,0,true)
  const grab=step()[0].grab
  assert.equal(grab.primaries.length,1)
  assert.equal(grab.primaries[0].id,a.id)
  assert.ok(grab.group)
  aim(l,start.x+.18,start.y+.3,start.z)
  button(l,0,false)
  near(a.p,v(start.x+.2,start.y,start.z))
  near(mate.p,v(-a.p.x,start.y,start.z))
  history.apply()
  setSymmetry(b,'Y')
  assert.equal(selected.size,4)
  setSymmetry(b,'Off')
  assert.equal(selected.size,4)
  assert.ok(selected.has(a) && selected.has(mate))
})

test('mixed sphere captures only the selection and direct edits elsewhere leave it intact',t=>{
  const {b,l,at,step,button,selected}=vertexFixture(t)
  const [a,other,third]=b.vertices
  other.p.copy(a.p).add(v(.01,0,0))
  b.sync([other])
  selected.add(a)
  selected.add(third)
  settings.tool='Vertex Transform'
  at(l,0);button(l,0,true)
  assert.deepEqual(step()[0].grab.rows.map(row=>row.id),[0,2])
  assert.ok(!other.owner)
  button(l,0,false)
  at(l,4);button(l,0,true)
  assert.deepEqual(step()[0].grab.rows.map(row=>row.id),[4])
  button(l,0,false)
  assert.equal(selected.size,2)
})

test('instanced handles restore selection after hover and avoid unchanged color uploads',t=>{
  const {app,b,l,at,step,aim,selected}=vertexFixture(t)
  const dots=markers(app.scene,b),instances=app.scene.children.at(-1)
  t.after(()=>dots.dispose())
  selected.add(b.vertices[0]);selected.add(b.vertices[1])
  aim(l,0)
  dots.draw(step())
  const color=i=>{const c=new T.Color();instances.getColorAt(i,c);return c.getHex()}
  const idle=color(0)
  assert.notEqual(idle,color(2))
  at(l,0)
  dots.draw(step())
  assert.notEqual(color(0),idle)
  assert.equal(color(1),idle)
  settings.tool='Vertex Transform'
  dots.draw(step())
  assert.notEqual(color(1),idle)
  aim(l,0)
  dots.draw(step())
  assert.equal(color(0),idle)
  assert.equal(color(1),idle)
  const version=instances.instanceColor.version
  dots.draw(step())
  assert.equal(instances.instanceColor.version,version)
  settings.markers=false
  dots.draw(step())
  assert.equal(instances.visible,false)
})
