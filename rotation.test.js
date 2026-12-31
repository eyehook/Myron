import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {History,transform} from './public/edit.js'
import {prepare} from './public/files.js'
import {settings} from './public/view.js'
import {setSymmetry} from './public/precision.js'

const vec=(...args)=>new T.Vector3(...args)
const q=(axis,degrees)=>new T.Quaternion().setFromAxisAngle(axis,degrees*Math.PI/180)
const x=vec(1,0,0),y=vec(0,1,0),z=vec(0,0,1)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-8)
const same=(a,b)=>assert.ok(a.angleTo(b)<1e-6)
const hand=()=>({position:vec(),pose:new T.Matrix4()})

function setup(mode='Free',step=0,angle=0,aligned=false){
  const w=new T.Group(),parent=new T.Group(),h=new History(),a=hand(),b=hand()
  const node=new T.Mesh(new T.BoxGeometry().translate(2,0,0))
  node.scale.set(-2,1,.5)
  node.rotation.set(.2,.3,-.1)
  parent.rotation.z=.5
  if(aligned) node.quaternion.copy(parent.quaternion).invert()
  parent.scale.setScalar(2)
  w.rotation.y=.8
  w.scale.setScalar(3)
  w.add(parent)
  parent.add(node)
  const {meshes:[mesh]}=prepare({scene:parent})
  w.updateMatrixWorld(true)
  const center=()=>w.worldToLocal(node.localToWorld(vec(2,0,0)))
  const start=center(),before=transform(node)
  const pose=r=>a.pose.makeRotationFromQuaternion(w.quaternion.clone().multiply(r))
  pose(new T.Quaternion())
  const move=(other=null,A=false)=>h.grip.move(a,other,w,A)
  h.beginGrip(mesh,mode,step,angle)
  return {node,mesh,w,parent,h,a,b,center,start,before,pose,move}
}

test('model axes, twist, relative snap and wrap under rotated workspace and parent',()=>{
  assert.equal(settings.angular,15)
  for(const [mode,axis] of Object.entries({Free:vec(1,2,3).normalize(),X:x,Y:y,Z:z,XY:z,XZ:y,YZ:x})){
    for(const step of [0,.1]) for(const degrees of [0,15,30,45]){
      const increment=step?degrees:0
      const {node,parent,w,center,before,pose,move}=setup(mode,step,degrees)
      const freeSnap=mode==='Free' && increment
      if(freeSnap){
        node.quaternion.copy(parent.quaternion).invert()
        before.rotation.copy(node.quaternion)
        w.updateMatrixWorld(true)
      }
      const start=center()
      const initial=parent.quaternion.clone().multiply(before.rotation)
      move()
      for(const d of [0,23,-38,179,181,216,359,360]){
        const swing=mode==='Free'?new T.Quaternion():q(axis===x?y:x,67)
        pose(swing.multiply(q(freeSnap?vec(.01,1,.01).normalize():axis,d)))
        move()
        same(parent.quaternion.clone().multiply(node.quaternion),
          q(freeSnap?y:axis,increment?Math.round(d/increment)*increment:d).multiply(initial))
        near(center(),start)
        near(node.scale,before.scale)
      }
    }
  }
})

test('offset pivot, snap, multiple A resets and scaling share a history entry',()=>{
  const {node,mesh,w,h,a,b,center,start,before,pose,move}=setup('XY',.25,15)
  setSymmetry(mesh,'Y')
  const pairs=mesh.pairs,attribute=node.geometry.attributes.position,version=attribute.version
  move()
  a.position.set(.8,0,3).applyQuaternion(w.quaternion)
  pose(q(z,31))
  move()
  const pivot=start.clone().addScaledVector(x,.25)
  near(center(),pivot)
  assert.ok(node.quaternion.angleTo(before.rotation)>.5)
  b.position.copy(a.position).add(x)
  move(b)
  pose(q(x,60))
  b.position.copy(a.position).addScaledVector(y,1.6)
  move(b)
  const scale=node.scale.clone()
  assert.ok(scale.y>1.5)
  for(const held of [true,false,true]){
    move(b,held)
    near(center(),pivot)
    near(node.scale,scale)
    assert.ok(node.quaternion.equals(before.rotation))
  }
  b.position.copy(a.position).addScaledVector(z,2)
  move(b,true)
  assert.ok(node.scale.y>scale.y)
  move(null,true)
  pose(q(y,50))
  move(null,true)
  move()
  same(node.quaternion,before.rotation)
  pose(q(z,46).multiply(q(y,50)))
  move()
  assert.ok(node.quaternion.angleTo(before.rotation)>.7)
  move(null,true)
  near(center(),pivot)
  assert.ok(node.quaternion.equals(before.rotation))
  move()
  pose(q(z,90).multiply(q(y,50)))
  move()
  near(center(),pivot)
  const after=transform(node)
  h.endGrip()
  assert.equal(h.past.length,1)
  h.apply()
  assert.deepEqual(transform(node),before)
  h.apply(true)
  assert.deepEqual(transform(node),after)
  assert.equal(mesh.pairs,pairs)
  assert.equal(attribute.version,version)
})

test('A before grip, rotation reset and sign-equivalent orientations leave history empty',()=>{
  const {node,mesh,h,move,pose,before,center,start}=setup()
  move(null,true)
  pose(q(x,50))
  move(null,true)
  same(node.quaternion,before.rotation)
  move()
  pose(q(y,123))
  move()
  move(null,true)
  near(center(),start)
  h.endGrip()
  assert.equal(h.past.length,0)
  assert.deepEqual(transform(node),before)
  h.beginGrip(mesh)
  node.quaternion.fromArray(node.quaternion.toArray().map(n=>-n))
  h.endGrip()
  assert.equal(h.past.length,0)
})

test('anisotropic parent rejects shear but permits rigid turns and translation',()=>{
  const {node,w,parent,a,move,pose,before}=setup()
  parent.scale.set(2,2,3)
  w.updateMatrixWorld(true)
  move()
  pose(q(x,40))
  a.position.x=1
  move()
  same(node.quaternion,before.rotation)
  assert.ok(node.position.length()>0)
  pose(q(z,40))
  move()
  same(node.quaternion,q(z,40).multiply(before.rotation))
})

test('XR A modifies either hand, B is ignored during grips and X/Y replay a whole session',async t=>{
  const {controls}=await import('./public/input.js')
  const {workspace}=await import('./public/view.js')
  const {load}=await import('./public/files.js')
  const model=await load('Cube'),mesh=model.meshes[0],node=mesh.node
  workspace.add(model.scene)
  workspace.updateMatrixWorld(true)
  t.after(()=>workspace.remove(model.scene))
  const history=new History()
  const app={mesh,model,history,scene:new T.Scene(),menu:{panel:{},ui:{}}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,targetRaySpace:new T.Matrix4(),
    gamepad:{axes:[],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const [left,right]=sources.map(s=>s.gamepad.buttons)
  const frame={session:{inputSources:sources,visibilityState:'visible'},getViewerPose:()=>true,
    getPose:m=>({transform:{matrix:m.elements}})}
  const step=()=>tick(frame,.01)
  step()
  for(const hand of sources){
    const grip=hand.gamepad.buttons[1]
    right[4].pressed=true
    step()
    assert.ok(!history.locked)
    grip.pressed=true
    step()
    right[5].pressed=true
    hand.targetRaySpace.makeRotationZ(.3)
    step()
    same(node.quaternion,new T.Quaternion())
    right[4].pressed=false
    step()
    hand.targetRaySpace.makeRotationZ(.7)
    step()
    same(node.quaternion,q(z,.4*180/Math.PI))
    right[4].pressed=true
    step()
    same(node.quaternion,new T.Quaternion())
    right[4].pressed=false
    step()
    hand.targetRaySpace.makeRotationZ(1.2)
    step()
    right[5].pressed=false
    grip.pressed=false
    step()
    assert.equal(history.past.length,1)
    for(const index of [4,5,4]){
      left[index].pressed=true
      step()
      same(node.quaternion,index===4?new T.Quaternion():q(z,.5*180/Math.PI))
      left[index].pressed=false
      step()
    }
  }
})

test('Free snap holds the full orientation through cross-axis wrist motion',()=>{
  for(const step of [15,30,45]){
    const {node,parent,w,pose,move,center}=setup('Free',.1,step)
    node.quaternion.copy(parent.quaternion).invert()
    w.updateMatrixWorld(true)
    const start=center(),before=transform(node)
    move()
    pose(q(y,step*.6))
    move()
    const held=transform(node)
    for(const d of [1,-2,3,-1,0]){
      pose(q(x,d).multiply(q(y,step)))
      move()
      assert.deepEqual(transform(node),held)
    }
    pose(q(x,step))
    move()
    assert.ok(node.quaternion.angleTo(held.rotation)>.1)
    near(center(),start)
    pose(q(x,0))
    move()
    same(node.quaternion,before.rotation)
  }
})

test('repeated noisy Free grips stay on the model grid across hand changes',()=>{
  for(const degrees of [15,30,45]){
    const {node,mesh,parent,w,h,a,b,center}=setup('Free',.1,degrees,true)
    const pivot=center()
    for(let i=0;i<72;i++){
      const hand=i%2?a:b
      if(i) h.beginGrip(mesh,'Free',.1,degrees)
      hand.pose.makeRotationFromQuaternion(w.quaternion)
      h.grip.move(hand,null,w)
      const axis=[x,y,z][Math.floor(i/24)%3]
      const noisy=axis.clone().add(vec(.04,-.03,.05)).normalize()
      hand.pose.makeRotationFromQuaternion(w.quaternion.clone().multiply(q(noisy,degrees+2)))
      h.grip.move(hand,null,w)
      h.endGrip()
      const orientation=parent.quaternion.clone().multiply(node.quaternion)
      same(orientation,q(axis,((i%24)+1)*degrees))
      near(center(),pivot)
    }
  }
})

test('Free snap composes Y then X around grid axes within and across grips',()=>{
  for(const degrees of [15,30,45]) for(const regrab of [false,true]){
    const {node,mesh,parent,h,pose,move,center}=setup('Free',.1,degrees,true)
    const pivot=center(),yaw=q(y,degrees),combined=q(x,degrees).multiply(yaw)
    const orientation=()=>parent.quaternion.clone().multiply(node.quaternion)
    move()
    pose(yaw)
    move()
    same(orientation(),yaw)
    if(regrab){
      h.endGrip()
      h.beginGrip(mesh,'Free',.1,degrees)
      move()
    }
    for(let d=1;d<=degrees;d++){
      pose(q(z,1).multiply(q(x,d)).multiply(yaw))
      move()
      same(orientation(),d<=degrees/2?yaw:combined)
      near(center(),pivot)
    }
    h.endGrip()
    h.apply()
    same(orientation(),regrab?yaw:new T.Quaternion())
    h.apply(true)
    same(orientation(),combined)
  }
})

test('successive noisy grips choose the nearest compound grid orientation',()=>{
  const {node,mesh,parent,h,pose,move,center}=setup('Free',.1,45,true)
  const pivot=center(),orientation=()=>parent.quaternion.clone().multiply(node.quaternion)
  const grid=[]
  for(let i=0;i<8;i++) for(let j=0;j<8;j++) for(let k=0;k<8;k++){
    grid.push(new T.Quaternion().setFromEuler(new T.Euler(i*Math.PI/4,j*Math.PI/4,k*Math.PI/4,'XYZ')))
  }
  for(let i=0;i<36;i++){
    if(i) h.beginGrip(mesh,'Free',.1,45)
    pose(new T.Quaternion())
    move()
    const wrist=q([x,z,y][i%3],47).multiply(q(y,3))
    const target=wrist.clone().multiply(orientation())
    pose(wrist)
    move()
    h.endGrip()
    onGrid(orientation(),45)
    const nearest=Math.min(...grid.map(frame=>frame.angleTo(target)))
    assert.ok(Math.abs(orientation().angleTo(target)-nearest)<1e-6)
    near(center(),pivot)
  }
})

test('Free grid snap keeps the exact off-grid start on grab and return',()=>{
  const {node,before,move,pose}=setup('Free',.1,45)
  move()
  move()
  assert.deepEqual(transform(node),before)
  pose(q(z,80))
  move()
  assert.ok(node.quaternion.angleTo(before.rotation)>1)
  pose(new T.Quaternion())
  move()
  assert.deepEqual(transform(node),before)
})

function onGrid(rotation,degrees){
  const angles=new T.Euler().setFromQuaternion(rotation,'XYZ')
  for(const angle of [angles.x,angles.y,angles.z]){
    const steps=angle*180/Math.PI/degrees
    assert.ok(Math.abs(steps-Math.round(steps))<1e-6,'off-grid angle '+angle*180/Math.PI)
  }
}

test('multi-axis wrist paths stay quantized and give the same pose at the same endpoint',()=>{
  for(const degrees of [15,30,45]){
    const {node,parent,pose,move,center}=setup('Free',.1,degrees,true)
    const pivot=center(),orientation=()=>parent.quaternion.clone().multiply(node.quaternion)
    const target=q(x,37).multiply(q(y,-53)).multiply(q(z,24))
    move()
    pose(target)
    move()
    const direct=orientation()
    for(let i=0;i<360;i++){
      pose(q(x,i*2).multiply(q(y,133*Math.sin(i*.041))).multiply(q(z,-i*3)))
      move()
      onGrid(orientation(),degrees)
      near(center(),pivot)
    }
    pose(target)
    move()
    same(orientation(),direct)
    pose(new T.Quaternion())
    move()
    same(orientation(),new T.Quaternion())
  }
})
