import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {prepare,encode} from './public/files.js'
import {History,meshAt} from './public/edit.js'
import {select} from './public/selection.js'
import {operate} from './public/objects.js'
import {setSymmetry} from './public/precision.js'
import {guides} from './public/guides.js'
import {controls} from './public/input.js'
import {workspace} from './public/view.js'
import {addPrimitive} from './public/primitives.js'

const v=(...a)=>new T.Vector3(...a)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-8,a.toArray()+' vs '+b.toArray())
function fixture(nested=false){
  const w=new T.Group(),scene=new T.Group()
  w.add(scene)
  const [a,b,c]=[-1,1,4].map(x=>{
    const node=new T.Mesh(new T.BoxGeometry())
    node.position.x=x
    scene.add(node)
    return node
  })
  if(nested){a.add(b);b.add(c)}
  w.updateMatrixWorld(true)
  const model=prepare({scene}),[first,second]=model.meshes
  return {w,a,b,c,model,selection:[first,second],history:new History(),
    get mesh(){return this.selection.at(-1)},
    refreshMeshes(value){this.selection=value?[value].flat():[]},
    activate(i,toggle){this.selection=select(this.selection,model.meshes[i],toggle)}}
}
const hand=()=>({position:v(),pose:new T.Matrix4()})

test('either trigger toggles on fresh presses, ignores misses and bypasses vertex hits',t=>{
  const app=fixture(),[a,b]=app.selection
  app.selection=[]
  workspace.add(app.model.scene)
  workspace.updateMatrixWorld(true)
  t.after(()=>workspace.remove(app.model.scene))
  const tick=controls(Object.assign(app,{scene:new T.Scene(),menu:{panel:{},ui:{}}}),{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,targetRaySpace:new T.Matrix4(),
    gamepad:{axes:[],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const frame={session:{inputSources:sources,visibilityState:'visible'},getViewerPose:()=>true,
    getPose:m=>({transform:{matrix:m.elements}})}
  const step=()=>tick(frame,.01)
  const A=sources[1].gamepad.buttons[4]
  function press(i,x,y=0,z=0){
    const source=sources[i],trigger=source.gamepad.buttons[0]
    source.targetRaySpace.makeTranslation(x,y,z+.065)
    trigger.pressed=true
    step();step()
    trigger.pressed=false
    step()
  }
  step()
  A.pressed=true
  press(0,-1)
  press(1,1)
  press(0,8)
  assert.deepEqual(app.selection,[a,b])
  press(0,1)
  assert.equal(app.mesh,a)
  press(1,-.501,.499,.499)
  assert.equal(app.mesh,undefined)
  press(1,1);press(0,-1)
  A.pressed=false
  press(0,1)
  assert.deepEqual(app.selection,[b])
  press(1,9)
  assert.equal(app.selection.length,0)
  assert.equal(app.history.past.length,0)
  app.b.position.copy(app.a.position)
  workspace.updateMatrixWorld(true)
  assert.equal(meshAt(app.model.meshes,v(-1,0,0)),0)
})

test('one snapped displacement and turn across all constraints in a rotated workspace',()=>{
  for(const mode of ['Free','X','Y','Z','XY','XZ','YZ']){
    const {w,a,b,selection,history:h}=fixture()
    w.rotation.y=.7
    w.scale.setScalar(.3)
    a.position.x+=.037
    b.position.x+=.037
    a.scale.x=-1
    w.updateMatrixWorld(true)
    const l=hand(),axis={XY:'Z',XZ:'Y',YZ:'X',Free:'Z'}[mode]??mode
    const unit=v(...[...'XYZ'].map(k=>+(k===axis)))
    h.beginGrip(selection,mode,.1,15)
    h.grip.move(l,null,w)
    l.position.setScalar(.19).applyQuaternion(w.quaternion).multiplyScalar(.3)
    l.pose.makeRotationAxis(unit.clone().applyQuaternion(w.quaternion),1.53)
    h.grip.move(l,null,w)
    const center=v(.037,0,0).add(v(...[...'XYZ'].map(k=>mode==='Free'||mode.includes(k)?.2:0)))
    near(a.position,center.clone().add(v(-1,0,0).applyAxisAngle(unit,Math.PI/2)))
    near(b.position,center.clone().multiplyScalar(2).sub(a.position))
    h.endGrip()
    assert.equal(h.past.length,1)
    h.apply()
    near(a.position,v(-.963,0,0))
    h.apply(true)
    near(b.position,center.clone().multiplyScalar(2).sub(a.position))
  }
})

test('A restores angular arrangement through scaling and repeated hand changes',()=>{
  const {w,a,b,selection,history:h}=fixture(),l=hand(),r=hand()
  const move=(other=null,A=false)=>h.grip.move(l,other,w,A)
  h.beginGrip(selection)
  move()
  l.position.x=1
  l.pose.makeRotationZ(Math.PI/2)
  move()
  near(a.position,v(1,-1,0))
  r.position.x=2
  move(r)
  r.position.x=3
  move(r)
  near(b.position,v(1,2,0))
  move(r,true)
  near(a.position,v(-1,0,0))
  near(b.position,v(3,0,0))
  move(r,false)
  move()
  l.pose.identity()
  move()
  near(b.position,v(1,-2,0))
  move(null,true)
  near(b.position,v(3,0,0))
  h.endGrip()
  h.apply()
  near(a.position,v(-1,0,0))
  near(b.scale,v(1,1,1))
})

test('selected descendants inherit once, snapped scale uses combined extent',()=>{
  const {w,a,b,selection,history:h}=fixture(true),l=hand(),r=hand()
  r.position.x=1
  h.beginGrip(selection,'X',.5)
  h.grip.move(l,r,w)
  r.position.x=1.31
  h.grip.move(l,r,w)
  near(a.scale,v(1.25,1.25,1.25))
  near(b.scale,v(1,1,1))
  near(b.getWorldPosition(v()),v(.125,0,0))
  h.endGrip()
  h.apply()
  near(b.getWorldPosition(v()),v())
})

test('unsafe parent turn holds every orientation while allowing displacement',()=>{
  const {w,a,b,selection,history:h}=fixture(),l=hand(),parent=new T.Group()
  w.add(parent)
  parent.add(b)
  parent.scale.x=2
  w.updateMatrixWorld(true)
  h.beginGrip(selection)
  h.grip.move(l,null,w)
  l.position.x=1
  l.pose.makeRotationZ(.7)
  h.grip.move(l,null,w)
  near(a.position,v())
  near(b.getWorldPosition(v()),v(3,0,0))
  assert.equal(a.quaternion.w,1)
})

test('nested commands preserve order, identities, descendants and independent geometry',()=>{
  for(const action of ['apply','clear','duplicate','delete']){
    const app=fixture(true),{a,b,c,history:h}=app
    const original=app.selection.reverse()
    setSymmetry(app.mesh,'X')
    const world=c.getWorldPosition(v())
    assert.ok(operate(app,action))
    assert.equal(h.past.length,1)
    const result=app.selection
    if(action==='duplicate'){
      assert.equal(result.length,2)
      assert.equal(result[0].node.parent,a)
      assert.notEqual(result[1].node.geometry,a.geometry)
      assert.notEqual(result[1].pairs,original[1].pairs)
      assert.equal(result[1].symmetry,'X')
    }else if(action==='delete'){
      assert.equal(app.model.meshes.length,1)
      assert.equal(result.length,0)
    }else{
      near(a.position,v());near(b.position,v())
      assert.equal(app.mesh.symmetry,action==='apply'?'Off':'X')
      if(action==='apply') near(b.localToWorld(b.geometry.boundingBox.getCenter(v())),v())
    }
    if(action!=='clear') near(c.getWorldPosition(v()),world)
    app.selection=[]
    h.apply()
    assert.deepEqual(app.selection,original)
    assert.equal(b.parent,a)
    near(c.getWorldPosition(v()),world)
    h.apply(true)
    assert.deepEqual(app.selection,result)
    addPrimitive(app,'Cube',app.w,v(),0)
    assert.equal(app.selection.length,1)
    h.apply()
    assert.deepEqual(app.selection,result)
  }
})

test('pooled oriented edges, combined guide, restored symmetry and full GLB isolation',async()=>{
  const {w,model,a,selection,history}=fixture()
  a.rotation.z=.4
  w.updateMatrixWorld(true)
  setSymmetry(selection[0],'X')
  const controller=hand()
  history.beginGrip(selection)
  history.grip.move(controller,null,w)
  controller.position.y=2
  history.grip.move(controller,null,w)
  history.endGrip()
  const display=guides(w),root=w.children.at(-1)
  display.update(selection,'XY')
  const [local,move,white,yellow]=root.children
  assert.ok(!local.visible && move.visible)
  assert.equal(white.geometry.attributes.position.count,24)
  assert.equal(white.material.color.getHex(),0xffffff)
  assert.equal(yellow.material.color.getHex(),0xffff00)
  near(v(.5,.5,.5).applyMatrix4(white.matrix),a.localToWorld(v(.5,.5,.5)))
  near(move.position,v((.5-.5*(Math.sin(.4)+Math.cos(.4)))/2,2,0))
  globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  const glb=await encode(model.scene)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,new DataView(glb).getUint32(12,true))))
  assert.equal(json.meshes.length,3)
  assert.equal(json.nodes.length,4)
  assert.deepEqual(json.nodes.filter(n=>n.mesh!==undefined).map(n=>n.matrix[13]),[2,2,0])
  display.update(selection[0],'Free')
  assert.ok(local.visible && !move.visible && !white.visible && !yellow.visible)
  display.dispose()
})

test('failed batch retains redo and discarding duplicate redo releases both copies',()=>{
  const app=fixture(),{a,b,history:h}=app
  operate(app,'duplicate')
  let disposed=0
  for(const m of app.selection) m.node.geometry.addEventListener('dispose',()=>disposed++)
  h.apply()
  b.position.y=1e40
  const data=a.geometry.attributes.position.array.slice()
  assert.throws(()=>operate(app,'apply'),/Invalid baked geometry/)
  assert.deepEqual(a.geometry.attributes.position.array,data)
  near(a.position,v(-1,0,0))
  assert.equal(h.future.length,1)
  b.position.y=0
  operate(app,'clear')
  assert.equal(disposed,2)
})

test('rotation reset alone leaves no entry and a locked manual root blocks the whole grip',()=>{
  const {w,a,b,selection,history:h}=fixture(),l=hand()
  h.beginGrip(selection)
  h.grip.move(l,null,w)
  l.pose.makeRotationY(.81)
  h.grip.move(l,null,w)
  h.grip.move(l,null,w,true)
  h.endGrip()
  assert.equal(h.past.length,0)
  b.matrixAutoUpdate=false
  h.beginGrip(selection)
  h.grip.move(l,null,w)
  l.position.y=3
  h.grip.move(l,null,w)
  h.endGrip()
  near(a.position,v(-1,0,0))
  assert.equal(h.past.length,0)
})
