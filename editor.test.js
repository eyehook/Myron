import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {load} from './public/files.js'
import {MeshData} from './public/mesh.js'
import {History,query,meshAt} from './public/edit.js'
import {workspace,manipulate} from './public/view.js'
import {create} from './server.js'
import {mkdtemp,realpath,writeFile,readFile,symlink,rm,mkdir} from 'node:fs/promises'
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
test('binary files, no traversal or symlink reads, exclusive writes',async t=>{
  const dir=await realpath(await mkdtemp(tmpdir()+'/myron-'))
  await mkdir(dir+'/public')
  const server=await create(dir)
  t.after(async()=>{server.close();await rm(dir,{recursive:true})})
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const api=(path,opts)=>fetch('http://127.0.0.1:'+server.address().port+'/api/'+path,opts)
  const body=Buffer.alloc(20)
  body.write('glTF');body.writeUInt32LE(20,8)
  await writeFile(dir+'/imports/a.glb',body)
  await symlink(dir+'/imports/a.glb',dir+'/imports/b.glb')
  assert.deepEqual(await (await api('imports')).json(),['a.glb'])
  assert.deepEqual(Buffer.from(await (await api('imports/a.glb')).arrayBuffer()),body)
  for(const path of ['imports/b.glb','imports/..%2fa.glb']) assert.ok(!(await api(path)).ok)
  const opts={method:'POST',headers:{'Content-Type':'model/gltf-binary'},body}
  assert.ok(!(await api('exports/..%2fimports%2fa.glb',opts)).ok)
  const names=await Promise.all([1,2].map(async()=> (await api('exports/a_edited.glb',opts)).text()))
  assert.deepEqual(names.sort(),['a_edited.glb','a_edited_1.glb'])
  for(const file of ['imports/a.glb',...names.map(n=>'exports/'+n)]) assert.deepEqual(await readFile(dir+'/'+file),body)
})
test('simulated XR input freezes capture, blocks held buttons after tracking loss and isolates menu',async()=>{
  const {controls}=await import('./public/input.js')
  const {settings}=await import('./public/view.js')
  const model=await load('Cube'), mesh=model.meshes[0]
  const v=mesh.vertices[0], start=v.p.clone()
  const scene=new T.Scene()
  const panel={object:new T.Group(),removePointer(){},tick(){},updatePointer(){return {}}}
  const app={scene,history:new History(),mesh,menu:{panel,ui:{setValue(id,value){settings[id]=value}}}}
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
  assert.equal(panel.object.visible,true)
  buttons[5].pressed=false
  step()
  buttons[0].pressed=buttons[1].pressed=true
  assert.equal(step().grip,false)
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
