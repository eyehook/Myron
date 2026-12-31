import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {controls} from './public/input.js'
import {History} from './public/edit.js'
import {select,SelectionBox,boxSelection} from './public/selection.js'
import {guides} from './public/guides.js'
import {setSymmetry} from './public/precision.js'
import {workspace} from './public/view.js'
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
