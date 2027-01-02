import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {load} from './public/files.js'
import {MeshData} from './public/mesh.js'
import {History,query,meshAt} from './public/edit.js'
import {workspace,manipulate} from './public/view.js'
import {create} from './server.js'
import {mkdtemp,realpath,writeFile,symlink,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'

const hand=(...vs)=>({pose:new T.Matrix4(),inside:new Set(vs),point:new T.Vector3()})
const close=(a,b)=>assert.ok(a.distanceTo(b)<1e-6)
test('seams move together and hard normals remain split',async()=>{
  for(const name of ['Cube','Sphere','Cylinder']){
    const mesh=(await load(name)).meshes[0]
    const v=mesh.vertices.find(v=>v.slots.length>1 && v.neighbors.size>2)
    if(name==='Cube'){
      assert.equal(mesh.vertices.length,8)
      assert.equal(v.fans.length,3)
    }
    const g=mesh.frame.geometry,uv=g.attributes.uv.array.slice()
    v.p.x+=.1
    mesh.sync([v])
    for(const s of v.slots) close(v.p,new T.Vector3().fromBufferAttribute(g.attributes.position,s.i))
    assert.deepEqual(g.attributes.uv.array,uv)
    const normals=v.slots.map(s=>new T.Vector3().fromBufferAttribute(g.attributes.normal,s.i))
    if(name==='Cube') assert.ok(normals[0].dot(normals[1])<.3)
    if(name==='Sphere') close(normals[0],normals[1])
    assert.ok(g.boundingBox.containsPoint(new T.Vector3().fromBufferAttribute(g.attributes.position,v.slots[0].i)))
  }
})
test('point-only contact remains disconnected',()=>{
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0,0,0,0,-1,0,0,0,-1,0],3))
  assert.equal(new MeshData([new T.Mesh(g)]).vertices.length,6)
})
test('snap group displacement through nested transforms and rotate around original point',async()=>{
  const {scene,meshes:[mesh]}=await load('Cube')
  const w=new T.Group()
  w.scale.setScalar(3)
  w.rotation.z=.5
  w.position.set(5,7,2)
  w.add(scene)
  scene.rotation.x=.3
  mesh.frame.scale.set(2,3,4)
  w.updateMatrixWorld(true)
  const [a,b]=mesh.vertices,h=hand(a,b),history=new History()
  const start=a.p.clone(),distance=a.p.distanceTo(b.p)
  history.begin(mesh,h)
  h.pose.setPosition(new T.Vector3(.14,.19,0).multiplyScalar(3).applyQuaternion(w.quaternion))
  history.move(h,w,.1)
  close(a.p.clone().sub(start).multiply(mesh.frame.scale).applyQuaternion(scene.quaternion),new T.Vector3(.1,.2,0))
  assert.ok(Math.abs(a.p.distanceTo(b.p)-distance)<1e-6)
  h.pose.makeRotationY(.7)
  history.move(h,w,0)
  close(a.p.clone().applyMatrix4(mesh.frame.matrixWorld),start.applyMatrix4(mesh.frame.matrixWorld).applyMatrix4(h.pose))
})
test('independent captures, history order, no-op and redo invalidation',async()=>{
  const m=(await load('Cube')).meshes[0], [a,b]=m.vertices
  const h=hand(a),k=hand(a,b),history=new History()
  const start=a.p.clone(),other=b.p.clone()
  history.begin(m,h)
  history.begin(m,k)
  assert.equal(k.grab.rows.length,1)
  query(m,a.p,.01,h.inside)
  assert.equal(h.inside.size,0)
  for(const c of [h,k]){
    c.pose.makeTranslation(1,0,0)
    history.move(c,new T.Group(),0)
    history.end(c)
    if(c===h){history.apply();assert.equal(history.past.length,1)}
  }
  history.apply()
  close(b.p,other)
  history.apply()
  close(a.p,start)
  history.apply(true)
  assert.equal(a.p.x,start.x+1)
  history.begin(m,k)
  history.end(k)
  assert.equal(history.future.length,1)
  history.begin(m,k)
  k.pose.makeTranslation(2,0,0)
  history.move(k,new T.Group(),0)
  history.end(k)
  assert.equal(history.future.length,0)
})
test('workspace grip transitions preserve pose and scale around midpoint',()=>{
  const a=hand(),b=hand()
  a.point.x=-1;b.point.x=1
  a.pose.setPosition(a.point)
  manipulate(a)
  a.pose.elements[13]=1
  manipulate(a)
  assert.equal(workspace.position.y,1)
  manipulate(a,b)
  b.point.x=2;a.point.x=-2
  manipulate(a,b)
  assert.equal(workspace.scale.x,2)
  assert.equal(workspace.position.y,2)
  manipulate(a)
  manipulate(a)
  assert.equal(workspace.scale.x,2)
  manipulate()
})
test('local development serves static assets only',async t=>{
  const dir=await realpath(await mkdtemp(tmpdir()+'/myron-'))
  await mkdir(dir+'/public')
  await writeFile(dir+'/public/index.html','Myron')
  await writeFile(dir+'/private.js','private')
  await symlink(dir+'/private.js',dir+'/public/link.js')
  const server=await create(dir)
  t.after(async()=>{server.close();await rm(dir,{recursive:true})})
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const request=(path,opts)=>fetch('http://127.0.0.1:'+server.address().port+path,opts)
  assert.equal(await (await request('/')).text(),'Myron')
  for(const path of ['/link.js','/..%2fprivate.js','/api/imports'])
    assert.equal((await request(path)).status,404)
  assert.equal((await request('/api/exports/test.glb',{method:'POST'})).status,404)
})
test('simulated XR input freezes capture, blocks held buttons after tracking loss and deselects with B',async t=>{
  t.after(()=>{workspace.visible=true})
  const {controls}=await import('./public/input.js')
  const {settings}=await import('./public/view.js')
  const model=await load('Cube'), mesh=model.meshes[0]
  const v=mesh.vertices[0], start=v.p.clone()
  const scene=new T.Scene()
  const panel={object:new T.Group(),removePointer(){},tick(){},updatePointer(){return {}}}
  panel.object.visible=false
  const app={scene,history:new History(),mesh,activate(i){this.mesh=model.meshes[i]},menu:{panel,ui:{setValue(id,value){settings[id]=value}}}}
  const xr={addEventListener(){},getCamera:()=>new T.Camera(),getReferenceSpace(){}}
  const tick=controls(app,xr)
  const buttons=Array.from({length:6},()=>({pressed:false}))
  const gamepad={buttons,axes:[0,0,0,0]}
  const pose=new T.Matrix4().setPosition(start.clone().add(new T.Vector3(0,0,.065)))
  let tracked=true
  const frame={session:{inputSources:[{handedness:'right',gamepad}],visibilityState:'visible'},
    getViewerPose:()=>true,getPose:()=>tracked?{transform:{matrix:pose.elements}}:null}
  const step=()=>tick(frame,.01)[1]
  step()
  buttons[0].pressed=true
  assert.equal(step().grab.rows.length,1)
  pose.elements[12]+=.3
  step()
  const last=v.p.clone()
  assert.ok(last.distanceTo(start)>.29)
  tracked=false
  step()
  assert.equal(app.history.active,0)
  tracked=true
  pose.elements[12]+=2
  step()
  close(v.p,last)
  buttons[0].pressed=false
  step()
  buttons[5].pressed=true
  step()
  assert.equal(app.mesh,undefined)
  assert.equal(panel.object.visible,false)
  assert.equal(workspace.visible,true)
  assert.equal(app.history.active,0)
})
test('material primitives share boundary vertices in one local frame',()=>{
  function triangle(coords){
    return new T.Mesh(new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(coords,3)))
  }
  const a=triangle([0,0,0,1,0,0,0,1,0])
  const b=triangle([1,0,0,1,1,0,0,1,0])
  const mesh=new MeshData([a,b])
  assert.equal(mesh.vertices.length,4)
  const seam=mesh.vertices[1]
  seam.p.z=.25
  mesh.sync([seam])
  assert.equal(a.geometry.attributes.position.getZ(1),.25)
  assert.equal(b.geometry.attributes.position.getZ(0),.25)
})

test('absolute snap lands independent IDs together through nested transforms',async()=>{
  const {scene,meshes:[m]}=await load('Cube')
  const w=new T.Group()
  w.add(scene)
  w.position.set(3,4,5)
  w.rotation.y=.7
  w.scale.setScalar(2)
  scene.rotation.x=.3
  m.frame.scale.set(2,3,1)
  w.updateMatrixWorld(true)
  const history=new History(),[a,b,c]=m.vertices
  const target=w.localToWorld(new T.Vector3(.19,.03,-.21))
  for(const v of [a,b]){
    const h=hand(v)
    history.begin(m,h)
    h.pose.setPosition(target.clone().sub(m.frame.localToWorld(v.p.clone())))
    history.move(h,w,.1)
    history.end(h)
  }
  assert.deepEqual(a.p,b.p)
  close(w.worldToLocal(m.frame.localToWorld(a.p.clone())),new T.Vector3(.2,0,-.2))
  const center=m.frame.localToWorld(a.p.clone()),h=hand(),other=hand()
  query(m,center,.01,h.inside)
  assert.deepEqual([...h.inside],[a])
  history.begin(m,h)
  query(m,center,.01,other.inside)
  assert.deepEqual([...other.inside],[b])
  h.pose.makeTranslation(.013,0,0)
  history.move(h,w,0)
  history.end(h)
  close(m.frame.localToWorld(b.p.clone()),center)
  history.apply()
  assert.deepEqual(a.p,b.p)
  query(m,center,100,h.inside)
  assert.ok([a,b,c].every(v=>h.inside.has(v)))
  history.apply(true)
  assert.ok(!a.p.equals(b.p))
  assert.equal(m.vertices[0],a)
})

test('local boxes resolve overlaps by world center then import order and follow history',async()=>{
  const meshes=await Promise.all([1,2].map(async()=> (await load('Cube')).meshes[0]))
  const [a,b]=meshes,root=new T.Group()
  root.add(a.frame.parent,b.frame.parent)
  root.position.x=5
  root.rotation.z=Math.PI/4
  b.frame.position.x=.5
  b.frame.scale.setScalar(3)
  root.updateMatrixWorld(true)
  const at=x=>root.localToWorld(new T.Vector3(x,0,0))
  assert.equal(meshAt(meshes,at(.2)),0)
  assert.equal(meshAt(meshes,at(.4)),1)
  assert.equal(meshAt([a],at(.6)),-1)
  b.frame.position.x=0
  root.updateMatrixWorld(true)
  assert.equal(meshAt(meshes,at(0)),0)
  const history=new History(),h=hand(...a.vertices)
  history.begin(a,h)
  h.pose.makeTranslation(1,1,0)
  history.move(h,root,0)
  history.end(h)
  assert.equal(meshAt([a],at(0)),-1)
  history.apply()
  assert.equal(meshAt([a],at(0)),0)
  history.apply(true)
  assert.equal(meshAt([a],at(0)),-1)
})

test('XR activation consumes a press and the other hand cannot switch during a grab',async()=>{
  const {controls}=await import('./public/input.js')
  const a=(await load('Cube')).meshes[0],b=(await load('Cube')).meshes[0]
  b.frame.position.set(2,0,0)
  b.frame.updateMatrixWorld()
  const app={scene:new T.Scene(),history:new History(),mesh:a,model:{meshes:[a,b]},
    menu:{panel:{removePointer(){}},ui:{}},activate(i){this.mesh=this.model.meshes[i]}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,targetRaySpace:new T.Matrix4(),
    gamepad:{buttons:[{pressed:false}],axes:[]}}))
  const frame={session:{inputSources:sources,visibilityState:'visible'},getViewerPose:()=>true,
    getPose:m=>({transform:{matrix:m.elements}})}
  const [l,r]=sources
  l.targetRaySpace.makeTranslation(2.5,.5,.565)
  r.targetRaySpace.makeTranslation(0,0,.065)
  tick(frame,.01)
  l.gamepad.buttons[0].pressed=true
  tick(frame,.01)
  assert.equal(app.mesh,b)
  assert.equal(tick(frame,.01)[0].grab,undefined)
  assert.equal(app.history.past.length,0)
  l.gamepad.buttons[0].pressed=false
  tick(frame,.01)
  l.gamepad.buttons[0].pressed=r.gamepad.buttons[0].pressed=true
  assert.equal(tick(frame,.01)[0].grab.rows.length,1)
  assert.equal(app.mesh,b)
})

const grip=(x=0,y=0,z=0)=>({position:new T.Vector3(x,y,z)})
test('nested object grip uses grid axes, retains pivot and shares history with vertex edits',async()=>{
  const {scene,meshes:[mesh]}=await load('Cube')
  const w=new T.Group(),node=mesh.node,history=new History()
  w.add(scene)
  w.position.set(1,2,3)
  w.scale.setScalar(3)
  w.rotation.y=.7
  scene.rotation.z=Math.PI/2
  scene.scale.set(2,1,1)
  node.position.set(.03,.07,.12)
  node.scale.set(.4,.4,.2)
  node.rotation.x=Math.PI
  for(const v of mesh.vertices) v.p.x+=2
  mesh.sync(mesh.vertices)
  w.updateMatrixWorld(true)
  const center=()=>w.worldToLocal(node.localToWorld(new T.Vector3(2,0,0)))
  const initial=center(),rotation=node.quaternion.clone(),vertices=mesh.vertices.map(v=>v.p.clone())
  const a=grip(),b=grip(1),step=.25
  history.beginGrip(mesh,'Free',step)
  const move=()=>history.grip.move(a,b,w)
  history.grip.move(a,null,w)
  a.position.set(.21,.01,-.48).multiplyScalar(3).applyQuaternion(w.quaternion)
  history.grip.move(a,null,w)
  const pivot=initial.clone().add(new T.Vector3(.25,0,-.5))
  close(center(),pivot)
  a.position.setScalar(0)
  move()
  a.position.set(1,2,0)
  b.position.set(1,3,0)
  move()
  close(node.scale,new T.Vector3(.4,.4,.2))
  b.position.y=3.475
  move()
  close(node.scale,new T.Vector3(.625,.625,.3125))
  close(center(),pivot)
  history.grip.move(b,null,w)
  move()
  history.grip.move(a,null,w)
  close(center(),pivot)
  assert.ok(node.quaternion.equals(rotation))
  assert.deepEqual(mesh.vertices.map(v=>v.p),vertices)
  history.endGrip()
  assert.equal(history.past.length,1)
  assert.equal(meshAt([mesh],w.localToWorld(pivot.clone())),0)
  const h=hand(),v=mesh.vertices[0]
  query(mesh,node.localToWorld(v.p.clone()),.001,h.inside)
  history.begin(mesh,h)
  h.pose.makeTranslation(.1,0,0)
  history.move(h,w,0)
  history.end(h)
  const edited=v.p.clone()
  assert.ok(!edited.equals(vertices[0]))
  history.apply()
  close(v.p,vertices[0])
  history.apply()
  close(center(),initial)
  history.apply(true)
  close(center(),pivot)
  history.apply(true)
  close(v.p,edited)
})

test('dual grip waits for separation, avoids zero scales and ignores no-op gestures',async()=>{
  const {scene,meshes:[mesh]}=await load('Cube')
  const w=new T.Group(),history=new History(),a=grip(),b=grip()
  w.add(scene)
  w.updateMatrixWorld(true)
  const move=()=>history.grip.move(a,b,w)
  history.beginGrip(mesh,'Free',.3)
  move()
  b.position.x=1
  move()
  move()
  history.endGrip()
  assert.equal(history.past.length,0)
  history.beginGrip(mesh,'Free',.3)
  move()
  b.position.x=0
  move()
  assert.equal(mesh.node.scale.x,.3)
  history.endGrip()
  history.beginGrip(mesh)
  b.position.x=.3
  move()
  b.position.x=0
  move()
  assert.ok(mesh.node.scale.x>0)
  b.position.x=1.23
  move()
  assert.ok(Math.abs(mesh.node.scale.x-1.23)<1e-10)
  history.endGrip()
})

test('XR grips follow wrist rotation, lock selection and switch to workspace on a miss',async t=>{
  const {controls}=await import('./public/input.js')
  const model=await load('Cube'),mesh=model.meshes[0],scene=new T.Scene()
  const previous=workspace.clone(false)
  workspace.position.setScalar(0)
  workspace.scale.setScalar(1)
  workspace.quaternion.identity()
  workspace.add(model.scene)
  workspace.updateMatrixWorld(true)
  t.after(()=>{
    manipulate()
    workspace.remove(model.scene)
    workspace.copy(previous,false)
    workspace.updateMatrixWorld(true)
  })
  const app={scene,model,mesh,selection:[mesh],history:new History(),menu:{panel:{removePointer(){}},ui:{}},
    activate(i){this.mesh=model.meshes[i]}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const buttons=[{pressed:false},{pressed:false}],pose=new T.Matrix4()
  const frame={session:{inputSources:[{handedness:'right',gamepad:{buttons,axes:[]}}],visibilityState:'visible'},
    getViewerPose:()=>true,getPose:()=>({transform:{matrix:pose.elements}})}
  function step(x,trigger=false,held=false){
    pose.setPosition(x,0,0)
    buttons[0].pressed=trigger
    buttons[1].pressed=held
    tick(frame,.01)
    workspace.updateMatrixWorld(true)
  }
  step(3)
  step(3,false,true)
  pose.makeRotationY(1)
  step(3,true,true)
  assert.equal(app.mesh,mesh)
  assert.equal(mesh.node.position.length(),0)
  assert.ok(Math.abs(mesh.node.rotation.y-1)<1e-8)
  step(4,false,true)
  step(4)
  assert.equal(mesh.node.position.x,1)
  assert.equal(app.history.past.length,1)
  step(4,true)
  assert.equal(app.mesh,mesh)
  step(4)
  assert.equal(app.mesh,undefined)
  step(1,false,true)
  step(1,true,true)
  assert.equal(app.mesh,undefined)
  step(2,false,true)
  step(2)
  assert.equal(workspace.position.x,1)
  assert.equal(app.history.past.length,1)
  step(2,true)
  assert.equal(app.mesh,mesh)
})

test('shared primitive node scales as one object and markers retain physical size',async()=>{
  const {prepare}=await import('./public/files.js')
  const {markers,settings}=await import('./public/view.js')
  const root=new T.Group(),node=new T.Group(),w=new T.Group(),scene=new T.Scene()
  root.add(node)
  w.add(root)
  w.scale.setScalar(4)
  const associations=new Map([[node,{meshes:1}]])
  for(const x of [-1,1]){
    const part=new T.Mesh(new T.BoxGeometry().translate(x,0,0))
    associations.set(part,{meshes:1})
    node.add(part)
  }
  const {meshes}=prepare({scene:root,parser:{associations}})
  w.updateMatrixWorld(true)
  assert.equal(meshes.length,1)
  const mesh=meshes[0],history=new History(),a=grip(),b=grip(1)
  const dots=markers(scene,mesh),hands=[hand(),hand()]
  dots.draw(hands)
  const instances=scene.children[0],version=instances.instanceColor.version
  history.beginGrip(mesh)
  history.grip.move(a,b,w,0)
  b.position.x=2
  history.grip.move(a,b,w,0)
  history.endGrip()
  dots.draw(hands)
  assert.equal(node.scale.x,2)
  for(const part of mesh.parts) assert.equal(part.scale.x,1)
  const matrix=new T.Matrix4()
  instances.getMatrixAt(0,matrix)
  assert.ok(Math.abs(matrix.getMaxScaleOnAxis()-settings.size/1000)<1e-8)
  close(new T.Vector3().setFromMatrixPosition(matrix),mesh.frame.localToWorld(mesh.vertices[0].p.clone()))
  assert.equal(instances.instanceColor.version,version)
  dots.dispose()
})

test('spawn and repeated Reset align tracking and retain objects, selection and history',async t=>{
  const {controls}=await import('./public/input.js')
  const model=await load('Cube'),previous=workspace.clone(false)
  workspace.add(model.scene)
  model.scene.position.set(2,-3,4)
  t.after(()=>{
    workspace.remove(model.scene)
    workspace.copy(previous,false)
    workspace.updateMatrixWorld(true)
  })
  const mesh=model.meshes[0],vertex=mesh.vertices[0]
  const app={scene:new T.Scene(),model,selection:[mesh],history:new History(),
    menu:{panel:{object:{},removePointer(){}},ui:{}}}
  const xr=new T.EventDispatcher()
  const {spatialSession}=await import('./public/spatial.js')
  globalThis.XRRigidTransform=class extends T.Matrix4 {
    constructor(p,q){super();this.makeRotationFromQuaternion(q).setPosition(p)}
  }
  t.after(()=>{delete globalThis.XRRigidTransform})
  let adjusted,base,viewer
  xr.getReferenceSpace=()=>adjusted??base
  xr.setReferenceSpace=space=>{adjusted=space}
  const tick=controls(app,xr)
  const ready=spatialSession(xr,app)
  const controllerObjects=app.scene.children.slice()
  const frame={getViewerPose(space){
    if(!viewer) return null
    const pose=space===base?viewer:space.clone().invert().multiply(viewer)
    return {transform:{matrix:pose.elements}}
  }}
  frame.getPose=(ray,space)=>{
    assert.equal(space,adjusted)
    return {transform:{matrix:space.clone().invert().multiply(viewer).multiply(ray).elements}}
  }
  const inputSources=['left','right'].map((handedness,i)=>({
    handedness,gamepad:{buttons:[],axes:[]},targetRaySpace:new T.Matrix4().makeTranslation(i-.5,-.2,-.3)
  }))
  function enter(){
    base={getOffsetReferenceSpace:origin=>origin}
    frame.session={inputSources,visibilityState:'visible'}
    xr.dispatchEvent({type:'sessionstart'})
  }
  function checkSpawn(yaw,height){
    viewer=new T.Matrix4().makeRotationFromEuler(new T.Euler(-.3,yaw,.1,'YXZ')).setPosition(3,height,-2)
    assert.equal(ready(frame),false)
    assert.deepEqual(workspace.matrix,new T.Matrix4().makeScale(.25,.25,.25))
    assert.equal(ready(frame),true)
    const hands=tick(frame,.01)
    const expected=new T.Matrix4().makeRotationFromEuler(new T.Euler(-.3,0,.1,'YXZ')).setPosition(0,.65,.75)
    assert.ok(app.viewer.elements.every((x,i)=>Math.abs(x-expected.elements[i])<1e-6))
    hands.forEach((h,i)=>close(h.point,new T.Vector3(i-.5,-.2,-.365).applyMatrix4(expected)))
    viewer.elements[12]+=.3
    assert.ok(ready(frame))
    tick(frame,.01)
    assert.ok(Math.abs(new T.Vector3().setFromMatrixPosition(app.viewer).distanceTo(new T.Vector3(0,.65,.75))-.3)<1e-6)
  }
  enter()
  assert.equal(ready(frame),false)
  checkSpawn(1.2,1.1)
  mesh.selectedVertices.add(vertex)
  const before=mesh.node.position.clone(),after=before.clone().addScalar(.25)
  mesh.node.position.copy(after)
  app.history.record({replay(redo){mesh.node.position.copy(redo?after:before)}})
  for(let i=0;i<3;i++){
    app.history.apply()
    workspace.position.set(1,2,3)
    workspace.scale.setScalar(4)
    workspace.rotation.y=.9
    app.reset()
    viewer=new T.Matrix4().makeRotationX(Math.PI/2)
    assert.equal(ready(frame),false)
    assert.equal(workspace.scale.x,4)
    checkSpawn(i+Math.PI,1.85)
    close(mesh.node.position,before)
    app.history.apply(true)
    close(mesh.node.position,after)
    xr.dispatchEvent({type:'sessionend'})
    assert.equal(app.viewer,null)
    assert.equal(app.selection[0],mesh)
    assert.ok(mesh.selectedVertices.has(vertex))
    enter()
    checkSpawn(-i,1.1)
    assert.deepEqual(app.scene.children,controllerObjects)
    close(mesh.node.position,after)
    app.history.apply()
    close(mesh.node.position,before)
    app.history.apply(true)
    close(mesh.node.position,after)
  }
})
