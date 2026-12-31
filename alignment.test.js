import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {Alignment} from './public/alignment.js'
import {prepare,encode} from './public/files.js'
import {controls} from './public/input.js'
import {History} from './public/edit.js'
import {guides,guideStyle} from './public/guides.js'
import {workspace,settings} from './public/view.js'
import {setSymmetry} from './public/precision.js'

const v=(...args)=>new T.Vector3(...args)
const mat=()=>new T.Matrix4()
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-8,a.toArray()+' vs '+b.toArray())
const box=(node,w)=>node.geometry.boundingBox.clone().applyMatrix4(w.matrixWorld.clone().invert().multiply(node.matrixWorld))
const coords=(bounds,k)=>[bounds.min[k],bounds.getCenter(v())[k],bounds.max[k]]
function fixture(w=new T.Group()){
  const scene=new T.Group()
  w.add(scene)
  const [a,b,c]=[1,3,1].map((s,i)=>{
    const node=new T.Mesh(new T.BoxGeometry(s,s,s))
    node.position.set(i*4,i*5,i*6)
    scene.add(node)
    return node
  })
  w.updateMatrixWorld(true)
  const model=prepare({scene})
  return {w,a,b,c,model,list:model.meshes.slice(0,2)}
}

for(const axis of 'XYZ') test('model-space alignment and guides on '+axis,()=>{
  const {w,a,b,list}=fixture(),k=axis.toLowerCase()
  w.rotation.set(.2,.7,-.8)
  w.scale.setScalar(.31)
  const parent=new T.Group()
  a.parent.add(parent)
  parent.add(a)
  parent.rotation.set(.4,.2,.6)
  parent.scale.set(-1,.6,1.3)
  a.rotation.z=.45
  a.position.set(.3,-1,.4)
  b.rotation.y=.35
  w.updateMatrixWorld(true)
  const before=box(a,w).getCenter(v()),reference=coords(box(b,w),k)
  const fixed=b.matrixWorld.clone(),rotation=a.quaternion.clone()
  setSymmetry(list[0],'Z')
  const pairs=list[0].pairs
  const session=new Alignment(list,axis,w)
  const display=guides(w),root=w.children.at(-1)
  display.update(list,'XZ',session)
  const [,movement,...rest]=root.children
  assert.ok(!movement.visible)
  const sheets=rest.filter(o=>o.isMesh)
  assert.equal(sheets.length,3)
  const unit=v()
  unit[k]=1
  for(const [i,sheet] of sheets.entries()){
    assert.ok(Math.abs(sheet.position[k]-reference[i])<1e-9)
    near(v(0,0,1).applyQuaternion(sheet.quaternion),unit)
    assert.equal(sheet.material.color.getHex(),guideStyle.colors[axis])
    sheet.updateMatrix()
    const inverse=sheet.matrix.clone().invert()
    for(const corner of [session.bounds.min,session.bounds.max]){
      const p=corner.clone().applyMatrix4(inverse)
      assert.ok(Math.abs(p.x)<.5 && Math.abs(p.y)<.5)
    }
  }
  for(const index of [1,0,2]){
    if(index!==1) session.all(index)
    const result=box(a,w)
    assert.ok(Math.abs(coords(result,k)[index]-reference[index])<1e-9)
    const center=result.getCenter(v())
    center[k]=before[k]
    near(center,before)
    assert.ok(b.matrixWorld.equals(fixed))
    assert.ok(a.quaternion.equals(rotation))
    assert.equal(list[0].pairs,pairs)
  }
  session.all(1)
  const hand={position:v()}
  session.begin(hand,list[0])
  session.move(hand)
  const start=a.position.clone()
  hand.position.set(1,1,1)
  hand.position[k]=0
  hand.position.applyMatrix4(w.matrixWorld)
  session.move(hand)
  near(a.position,start)
  hand.position.copy(unit).multiplyScalar(5).applyMatrix4(w.matrixWorld)
  session.move(hand)
  assert.ok(Math.abs(box(a,w).max[k]-reference[2])<1e-9)
  display.update(list,'XZ')
  assert.ok(movement.visible && sheets.every(o=>!o.visible))
  display.dispose()
})

test('nested individual compensation, fixed descendant reference and single replay',()=>{
  const {w,a,b,c,model}=fixture(),h=new History()
  const spacer=new T.Group()
  a.add(spacer)
  spacer.add(c)
  c.add(b)
  a.rotation.z=.4
  a.scale.set(-2,1,1)
  spacer.rotation.y=.35
  w.updateMatrixWorld(true)
  const original=[a,b,c].map(n=>n.position.clone())
  const fixed=b.getWorldPosition(v())
  const session=new Alignment([model.meshes[2],model.meshes[0],model.meshes[1]],'X',w)
  const stationary=c.getWorldPosition(v()),hand={position:v()}
  session.begin(hand,model.meshes[0])
  hand.position.x=50
  session.move(hand)
  near(c.getWorldPosition(v()),stationary)
  near(b.getWorldPosition(v()),fixed)
  session.all(0)
  near(b.getWorldPosition(v()),fixed)
  for(const node of [a,c]) assert.ok(Math.abs(box(node,w).min.x-box(b,w).min.x)<1e-9)
  const final=[a,b,c].map(n=>n.position.clone())
  session.finish(h)
  assert.equal(h.past.length,1)
  h.apply()
  ;[a,b,c].forEach((n,i)=>near(n.position,original[i]))
  h.apply(true)
  ;[a,b,c].forEach((n,i)=>near(n.position,final[i]))
  assert.equal(c.parent,spacer)
  assert.equal(b.parent,c)
})

test('singular hierarchy fails before writes, coincident options and no-op history',()=>{
  const {w,a,b,c,model}=fixture(),h=new History()
  b.scale.x=0
  assert.throws(()=>new Alignment(model.meshes,'X',w),/Invalid/)
  near(a.position,v())
  c.position.x=0
  w.updateMatrixWorld(true)
  const session=new Alignment([model.meshes[0],model.meshes[2]],'X',w)
  session.all(2)
  session.finish(h)
  assert.equal(h.past.length,0)
})

globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}
globalThis.document={createElement:()=>({getContext:()=>({strokeText(){},fillText(){},beginPath(){},roundRect(){},arc(){},fill(){},stroke(){}})})}
function xr(t,axis){
  const {a,b,c,model,list}=fixture(workspace),history=new History()
  const prior={snap:settings.snap,constraint:settings.constraint}
  settings.snap=true
  settings.constraint='YZ'
  t.after(()=>{workspace.remove(model.scene);Object.assign(settings,prior)})
  const app={history,model,selection:list,scene:new T.Scene(),get mesh(){return this.selection.at(-1)},
    reset(){},activate(i){assert.equal(i,-1);this.selection=[]},menu:{panel:{removePointer(){}},ui:{}}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,gripSpace:mat(),targetRaySpace:mat(),
    gamepad:{axes:[],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const [l,r]=sources
  const pose=m=>m&&({transform:{matrix:m.elements}})
  const frame={session:{inputSources:sources,visibilityState:'visible'},getPose:pose,
    getViewerPose:()=>pose(mat().setPosition(0,.238,.6))}
  function step(){
    workspace.updateMatrixWorld(true)
    tick(frame,.01)
    workspace.updateMatrixWorld(true)
  }
  const button=(source,index,value)=>{source.gamepad.buttons[index].pressed=value;step()}
  const up=()=>{l.gripSpace.makeRotationZ(Math.PI/2);step()}
  const down=()=>{l.gripSpace.identity();step()}
  function aim(i,n){
    const angle=2*Math.PI*i/n
    r.targetRaySpace.setPosition(i<0?0:.115*Math.sin(angle),.238+(i<0?0:.115*Math.cos(angle)),.2)
    step()
  }
  function click(i,n){
    aim(i,n)
    button(r,0,true)
    step()
    button(r,0,false)
  }
  down();up()
  click(2,5)
  click(4,5)
  if(!axis) return {a,b,app,history,l,r,step,up,down,click,aim}
  click('XYZ'.indexOf(axis),3)
  assert.equal(history.alignment?.axis,axis)
  assert.equal(a.position[axis.toLowerCase()],b.position[axis.toLowerCase()])
  down()
  return {a,b,c,app,history,l,r,step,button,up,down,click}
}

test('XR context menu remains open across actions and Exit restores normal controls',t=>{
  for(const axis of 'XYZ'){
    const {a,b,app,history:h,up,down,click,button,r}=xr(t,axis),k=axis.toLowerCase()
    up()
    const ring=app.scene.children[0]
    assert.equal(ring.children.find(o=>o.scale.x===.014*7).material.color.getHex(),guideStyle.colors[axis])
    button(r,5,true);button(r,5,false)
    for(const i of [0,1,2]){
      click(i,3)
      assert.equal(a.position[k],b.position[k]+i-1)
      assert.equal(h.past.length,0)
      assert.ok(ring.visible)
    }
    down()
    assert.ok(h.alignment)
    up()
    click(-1,3)
    assert.equal(h.alignment,null)
    assert.equal(app.selection.length,2)
    assert.equal(h.past.length,1)
    assert.ok(!ring.visible)
    down();up()
    assert.ok(ring.visible)
    assert.equal(ring.children.length,11)
    down()
    button(r,5,true)
    assert.equal(app.selection.length,0)
    h.apply()
    near(a.position,v())
    h.apply(true)
    assert.equal(a.position[k],b.position[k]+1)
  }
})

test('XR locks either grip, handles tracking loss, ignores held exits and commits on fresh B',t=>{
  const {a,b,c,app,history:h,l,r,button,step}=xr(t,'X')
  const target=(hand,node)=>hand.targetRaySpace.setPosition(node.position.clone().add(v(0,0,.065)))
  for(const node of [b,c]){
    target(l,node)
    button(l,1,true)
    assert.ok(!h.alignment.grab)
    button(l,1,false)
  }
  target(l,a)
  button(l,1,true)
  l.targetRaySpace.elements[12]+=1
  step()
  target(r,a)
  button(r,1,true)
  button(r,5,true)
  assert.ok(!h.alignment.grab)
  assert.equal(a.position.x,5)
  l.targetRaySpace=null
  step()
  assert.ok(!h.alignment.grab)
  l.targetRaySpace=mat()
  step()
  assert.ok(!h.alignment.grab)
  button(l,1,false);button(r,1,false);button(r,5,false)
  target(r,a)
  button(r,1,true)
  r.targetRaySpace.elements[12]-=2
  step()
  assert.equal(a.position.x,3)
  button(r,1,false)
  button(r,5,true)
  assert.equal(app.selection.length,0)
  assert.equal(h.past.length,1)
  assert.equal(h.alignment,null)
})

test('XR empty trigger exit and GLB preserve all meshes and exclude guides',async t=>{
  const {a,app,history:h,r,button}=xr(t,'X')
  r.targetRaySpace.setPosition(4,0,.065)
  button(r,0,true);button(r,0,false)
  r.targetRaySpace.setPosition(20,0,0)
  button(r,4,true);button(r,0,true);button(r,4,false);button(r,0,false)
  assert.ok(h.alignment)
  const display=guides(workspace)
  display.update(app.selection,'X',h.alignment)
  t.after(()=>display.dispose())
  button(r,0,true)
  assert.equal(h.alignment,null)
  assert.equal(app.selection.length,0)
  assert.equal(a.position.x,4)
  const glb=await encode(app.model.scene)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,new DataView(glb).getUint32(12,true))))
  assert.equal(json.nodes.length,4)
  assert.equal(json.meshes.length,3)
  assert.equal(json.nodes.find(n=>n.mesh===0).matrix[12],4)
})

test('flat reference displays one sheet and returning to the original placement preserves redo',()=>{
  const {w,a,b,list}=fixture(),history=new History()
  b.geometry.attributes.position.array.fill(0)
  b.geometry.computeBoundingBox()
  b.position.x=.5
  w.updateMatrixWorld(true)
  const session=new Alignment(list,'X',w)
  const display=guides(w)
  display.update(list,'Y',session)
  assert.equal(w.children.at(-1).children.filter(o=>o.isMesh&&o.visible).length,1)
  history.future.push({replay(){}})
  session.all(2)
  near(a.position,v())
  session.finish(history)
  assert.equal(history.past.length,0)
  assert.equal(history.future.length,1)
  display.dispose()
})

test('XR ignores undo, redo and exit presses during an individual grab',t=>{
  const {a,app,history:h,l,r,button,up,down}=xr(t,'X')
  h.past.push({replay(){assert.fail('undo leaked')}})
  h.future.push({replay(){assert.fail('redo leaked')}})
  for(const i of [4,5]){button(l,i,true);button(l,i,false)}
  l.targetRaySpace.setPosition(4,0,.065)
  button(l,1,true)
  up()
  assert.equal(app.scene.children[0].visible,false)
  down()
  r.targetRaySpace.setPosition(20,0,0)
  button(r,0,true);button(r,5,true)
  button(l,1,false)
  button(r,0,false);button(r,5,false)
  assert.ok(h.alignment)
  near(a.position,v(4,0,0))
  app.finishAlignment()
  assert.ok(!h.locked)
  assert.equal(h.past.length,2)
  assert.equal(h.future.length,0)
})

function inspection(t){
  const original=workspace.matrix.clone()
  t.after(()=>{
    original.decompose(workspace.position,workspace.quaternion,workspace.scale)
    workspace.updateMatrixWorld(true)
  })
  return xr(t,'X')
}
function sameView(matrix){
  matrix.elements.forEach((value,i)=>assert.ok(Math.abs(workspace.matrix.elements[i]-value)<1e-8))
}

for(const side of ['left','right']) test(side+' empty grip inspects alignment, hands rebase and exits stay blocked',t=>{
  const {l,r,up,down,step,button,history:h,app,a,b}=inspection(t)
  const [first,second]=side==='left'?[l,r]:[r,l]
  const session=h.alignment,coords=session.coordinates.slice()
  up()
  button(first,1,true);button(second,1,true)
  down()
  first.targetRaySpace.setPosition(1,3,.065)
  step()
  sameView(mat())
  button(first,1,false);button(second,1,false)
  first.targetRaySpace.setPosition(0,2,.065)
  second.targetRaySpace.setPosition(3,2,.065)
  button(first,1,true)
  first.targetRaySpace.makeRotationZ(Math.PI/2).setPosition(1,2,.065)
  step()
  near(v(0,2,0).applyMatrix4(workspace.matrix),v(1,2,0))
  near(v(1,0,0).applyQuaternion(workspace.quaternion),v(0,1,0))
  const single=workspace.matrix.clone()
  button(second,1,true)
  sameView(single)
  second.targetRaySpace.setPosition(5,2,.065)
  step()
  near(workspace.scale,v(2,2,2))
  const pair=workspace.matrix.clone()
  up()
  assert.equal(app.scene.children[0].visible,false)
  down()
  button(r,5,true);button(l,0,true)
  button(first,1,false)
  sameView(pair)
  second.targetRaySpace.elements[13]+=1
  step()
  near(workspace.position,v().setFromMatrixPosition(pair).add(v(0,1,0)))
  button(second,1,false)
  step()
  button(r,5,false);button(l,0,false)
  assert.equal(h.alignment,session)
  assert.deepEqual(session.coordinates,coords)
  assert.equal(h.past.length,0)
  near(a.position,v(4,0,0))
  near(b.position,v(4,5,6))
})

test('second grip takes priority, guides follow view, fresh object grab uses new model axes',t=>{
  const {l,r,step,button,app,a,b,history:h}=inspection(t)
  const display=guides(workspace),root=workspace.children.at(-1)
  t.after(()=>display.dispose())
  const session=h.alignment
  l.targetRaySpace.setPosition(4,0,.065)
  button(l,1,true)
  l.targetRaySpace.setPosition(5,0,.065)
  step()
  assert.equal(a.position.x,5)
  l.targetRaySpace.setPosition(4,0,.065)
  r.targetRaySpace.setPosition(6,0,.065)
  button(r,1,true)
  assert.equal(a.position.x,5)
  assert.ok(!session.grab)
  sameView(mat())
  l.targetRaySpace.setPosition(0,0,.065)
  r.targetRaySpace.setPosition(0,0,-3.935)
  step()
  near(workspace.scale,v(2,2,2))
  near(v(1,0,0).applyQuaternion(workspace.quaternion),v(0,0,-1))
  near(v(5,0,0).applyMatrix4(workspace.matrix),v(0,0,-2))
  display.update(app.selection,'X',session)
  const sheets=root.children.filter(o=>o.isMesh)
  for(const [i,sheet] of sheets.entries()){
    near(sheet.getWorldPosition(v()),v(2.5+1.5*i,3,3.5).applyMatrix4(workspace.matrix))
  }
  const lines=root.children.filter(o=>o.isLineSegments)
  for(const [i,node] of [a,b].entries()) near(lines[i].getWorldPosition(v()),node.getWorldPosition(v()))
  const pair=workspace.matrix.clone()
  r.targetRaySpace=null
  step()
  sameView(pair)
  l.targetRaySpace.elements[14]-=2
  step()
  assert.equal(a.position.x,5)
  assert.ok(!session.grab)
  near(workspace.position,v().setFromMatrixPosition(pair).add(v(0,0,-2)))
  button(l,1,false)
  const view=workspace.matrix.clone()
  l.targetRaySpace.setPosition(a.getWorldPosition(v()).add(v(0,0,.065)))
  button(l,1,true)
  assert.ok(session.grab)
  l.targetRaySpace.elements[14]+=.9
  step()
  assert.equal(a.position.x,5)
  l.targetRaySpace.elements[14]+=.2
  step()
  assert.equal(a.position.x,4)
  button(l,1,false)
  app.finishAlignment()
  assert.equal(h.past.length,1)
  h.apply()
  near(a.position,v())
  sameView(view)
  h.apply(true)
  near(a.position,v(4,0,0))
  sameView(view)
})

test('Align hover switches axis without editing, clears on loss, Back, close and activation',t=>{
  const {app,a,b,aim,l,r,step,click,up,down,history}=xr(t)
  const original=app.selection
  for(const [i,axis] of [...'XYZ'].entries()){
    aim(i,3)
    assert.equal(app.previewAxis,axis)
    assert.equal(history.alignment,null)
    assert.equal(app.selection,original)
    assert.equal(history.past.length,0)
    assert.equal(settings.constraint,'YZ')
    near(a.position,v())
    near(b.position,v(4,5,6))
  }
  for(const [hand,key] of [[l,'gripSpace'],[r,'targetRaySpace']]){
    const pose=hand[key]
    hand[key]=null
    step()
    assert.equal(app.previewAxis,null)
    hand[key]=pose
    step()
    assert.equal(app.previewAxis,'Z')
  }
  r.targetRaySpace.setPosition(1,1,.2)
  step()
  assert.equal(app.previewAxis,null)
  aim(0,3)
  click(-1,3)
  assert.equal(app.previewAxis,null)
  click(4,5)
  aim(1,3)
  down()
  assert.equal(app.previewAxis,null)
  up();click(2,5);click(4,5)
  click(0,3)
  assert.equal(app.previewAxis,null)
  assert.equal(history.alignment.axis,'X')
})

test('preview uses model axes through the active center and restores the constraint',async t=>{
  const {w,a,b,list,model}=fixture()
  w.position.set(2,3,-1)
  w.rotation.set(.3,.8,-.4)
  w.scale.setScalar(.25)
  b.rotation.set(.4,.5,.6)
  b.geometry.translate(.3,-.4,.2)
  w.updateMatrixWorld(true)
  const display=guides(w),root=w.children.at(-1)
  t.after(()=>display.dispose())
  const [,movement]=root.children,[fill,...arrows]=movement.children
  const reference=box(b,w),combined=box(a,w).union(reference)
  const original=combined.getCenter(v())
  display.update(list,'X')
  let sheet
  for(const axis of 'XYZ'){
    display.update(list,'X',null,null,axis)
    const key=axis.toLowerCase()
    assert.ok(!movement.visible)
    const visible=root.children.filter(o=>o.isMesh && o.visible)
    assert.equal(visible.length,1)
    sheet??=visible[0]
    assert.equal(visible[0],sheet)
    assert.equal(sheet.material.color.getHex(),guideStyle.colors[axis])
    const center=original.clone()
    center[key]=reference.getCenter(v())[key]
    near(sheet.getWorldPosition(v()),w.localToWorld(center))
    const normal=v()
    normal[key]=1
    near(sheet.getWorldDirection(v()),normal.applyQuaternion(w.quaternion))
    for(const corner of [combined.min,combined.max]){
      const p=sheet.worldToLocal(w.localToWorld(corner.clone()))
      assert.ok(Math.abs(p.x)<.5 && Math.abs(p.y)<.5)
    }
    assert.equal(root.children.filter(o=>o.isLineSegments && o.visible).length,2)
  }
  const glb=await encode(model.scene)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,new DataView(glb).getUint32(12,true))))
  assert.equal(json.nodes.length,4)
  assert.equal(json.meshes.length,3)
  display.update(list,'YZ')
  assert.ok(!sheet.visible && movement.visible && fill.visible && arrows[1].visible && arrows[2].visible)
  near(movement.position,original)
  display.update(list,'Free',null,null,'Y')
  display.update(list,'Free')
  assert.ok(!movement.visible)
  const session=new Alignment(list,'X',w)
  display.update(list,'YZ',session,null,'X')
  assert.ok(!movement.visible)
  assert.equal(root.children.filter(o=>o.isMesh && o.visible).length,3)
})
