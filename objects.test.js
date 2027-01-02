import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {History} from './public/edit.js'
import {load,prepare} from './public/files.js'
import {operate} from './public/objects.js'
import {setSymmetry} from './public/precision.js'
import {primitives,addPrimitive} from './public/primitives.js'

const v=(...args)=>new T.Vector3(...args)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-6,`${a.toArray()} vs ${b.toArray()}`)
function sameMatrix(a,b){
  a.elements.forEach((x,i)=>assert.ok(Math.abs(x-b.elements[i])<1e-9))
}
function host(model){
  const workspace=new T.Group()
  workspace.rotation.y=.8
  workspace.position.set(-1,3,2)
  workspace.scale.setScalar(.33)
  workspace.add(model.scene)
  workspace.updateMatrixWorld(true)
  return {workspace,model,mesh:model.meshes[0],history:new History(),
    refreshMeshes(mesh){this.mesh=model.meshes.includes(mesh)?mesh:undefined}}
}
function edit(app){
  const mesh=app.mesh,hand={pose:new T.Matrix4(),inside:new Set([mesh.vertices[0]])}
  app.history.begin(mesh,hand)
  hand.pose.makeTranslation(.01,.02,.03)
  app.history.move(hand,app.workspace,0)
  app.history.end(hand)
}
function snapshot(mesh){
  return {
    points:mesh.vertices.map(x=>x.p.toArray()),
    fans:mesh.vertices.map(x=>x.fans.map(f=>[f.n.toArray(),f.base.toArray()])),
    triangles:mesh.triangles.map(t=>t.vs.map(x=>x.id)),
    data:mesh.parts.map(({geometry:g})=>[g.index,...Object.values(g.attributes)].map(a=>a.array.slice())),
    matrix:mesh.node.matrix.toArray()
  }
}
function nested(){
  const scene=new T.Group(),parent=new T.Group()
  scene.add(parent)
  parent.position.set(5,6,7)
  parent.scale.set(.5,2,3)
  parent.rotation.z=.4
  const g=new T.BoxGeometry()
  g.computeTangents()
  const node=new T.Mesh(g),child=new T.Mesh(g,node.material),other=new T.Mesh(g,node.material)
  node.name='Parent'
  node.position.set(1,-2,3)
  node.rotation.set(.3,.5,.1)
  node.scale.set(-2,3,4)
  child.position.set(2,0,1)
  child.rotation.y=.37
  other.position.set(-3,2,1)
  node.add(child)
  parent.add(node,other)
  const app=host(prepare({scene}))
  return {app,parent,node,child,other,mesh:app.mesh,h:app.history}
}

test('each primitive duplicates independently with its original slot mapping and pair map',async()=>{
  for(const type of Object.keys(primitives)){
    const app=host(await load('Empty'))
    addPrimitive(app,type)
    app.mesh.node.position.set(1,2,3)
    app.mesh.node.updateMatrix()
    const original=app.mesh
    setSymmetry(original,'X')
    original.vertices[0].p.z+=.12
    original.sync([original.vertices[0]])
    const initial=snapshot(original)
    const texture=original.node.material.map=new T.Texture()
    operate(app,'duplicate')
    const copy=app.mesh
    assert.equal(copy.node.name,type+'.001')
    assert.notEqual(copy.node.uuid,original.node.uuid)
    assert.equal(copy.node.parent,original.node.parent)
    assert.notEqual(copy.node.geometry,original.node.geometry)
    assert.notEqual(copy.node.material,original.node.material)
    assert.equal(copy.node.material.map,texture)
    assert.deepEqual(snapshot(copy),initial)
    assert.notEqual(copy.pairs,original.pairs)
    assert.deepEqual(copy.pairs,original.pairs)
    for(const x of copy.vertices){
      const source=original.vertices[x.id]
      assert.notEqual(x,source)
      assert.deepEqual(x.slots.map(s=>s.i),source.slots.map(s=>s.i))
      assert.ok(x.slots.every(s=>s.g===copy.node.geometry))
      assert.ok([...x.neighbors].every(n=>n===copy.vertices[n.id]))
    }
    setSymmetry(copy,'Off')
    edit(app)
    assert.deepEqual(snapshot(original),initial)
    assert.equal(original.symmetry,'X')
    app.history.apply()
    app.history.apply()
    assert.equal(app.mesh,original)
    app.history.apply(true)
    assert.equal(app.mesh,copy)
    assert.equal(copy.symmetry,'X')
    assert.deepEqual(copy.pairs,original.pairs)
    assert.equal(copy.node.parent,original.node.parent)
    operate(app,'duplicate')
    assert.equal(app.mesh.node.name,type+'.002')
  }
})

test('Delete keeps descendants, sibling order, selection and exact identities through replay',()=>{
  const {app,node,parent,child,other,mesh,h}=nested()
  const pos=child.matrixWorld.clone(),sibling=other.matrixWorld.clone()
  setSymmetry(mesh,'Z')
  const pairs=mesh.pairs.slice()
  operate(app,'delete')
  assert.equal(app.mesh,undefined)
  assert.equal(node.parent,null)
  assert.equal(child.parent.parent,parent)
  assert.deepEqual(app.model.meshes.map(m=>m.node),[child,other])
  sameMatrix(child.matrixWorld,pos)
  sameMatrix(other.matrixWorld,sibling)
  assert.equal(parent.children[1],other)
  app.mesh=app.model.meshes[1]
  h.apply()
  assert.equal(app.mesh,mesh)
  assert.equal(child.parent,node)
  assert.equal(parent.children[0],node)
  assert.deepEqual(mesh.pairs,pairs)
  assert.equal(app.model.meshes[0],mesh)
  setSymmetry(mesh,'Y')
  h.apply(true)
  assert.equal(app.mesh,undefined)
  sameMatrix(child.matrixWorld,pos)
  h.apply()
  assert.equal(mesh.symmetry,'Z')
})

test('Apply bakes local reflection and hard normals, preserves descendants, and replays exactly',()=>{
  const {app,h,mesh,node,parent,child,other}=nested()
  const before=snapshot(mesh),local=node.matrix.clone(),world=node.matrixWorld.clone()
  const g=node.geometry,childWorld=child.matrixWorld.clone(),unrelated=other.matrixWorld.clone()
  const ids=mesh.vertices.slice(),childState=snapshot(app.model.meshes[1])
  const normal=new T.Matrix3().getNormalMatrix(local)
  const n=g.attributes.normal.clone(),t=g.attributes.tangent.clone(),uv=g.attributes.uv.array.slice()
  setSymmetry(mesh,'X')
  const pairs=mesh.pairs.slice()
  operate(app,'apply')
  assert.equal(mesh.symmetry,'Off')
  assert.equal(mesh.pairs,null)
  assert.equal(node.parent,parent)
  assert.ok(node.matrix.equals(new T.Matrix4()))
  sameMatrix(childWorld,child.matrixWorld)
  sameMatrix(other.matrixWorld,unrelated)
  assert.deepEqual(snapshot(app.model.meshes[1]),childState)
  for(const x of ids){
    assert.equal(x,mesh.vertices[x.id])
    near(x.p.clone().applyMatrix4(node.matrixWorld),v(...before.points[x.id]).applyMatrix4(world))
    for(const s of x.slots) near(v().fromBufferAttribute(g.attributes.position,s.i),x.p)
  }
  assert.deepEqual(g.attributes.uv.array,uv)
  for(let i=0;i<n.count;i++){
    near(v().fromBufferAttribute(g.attributes.normal,i),v().fromBufferAttribute(n,i).applyNormalMatrix(normal))
    near(v().fromBufferAttribute(g.attributes.tangent,i),v().fromBufferAttribute(t,i).transformDirection(local))
    assert.equal(g.attributes.tangent.getW(i),-t.getW(i))
  }
  for(const [i,tri] of mesh.triangles.entries()){
    const [a,b,c]=before.triangles[i]
    assert.deepEqual(tri.vs.map(x=>x.id),[a,c,b])
    for(let j=0;j<3;j++){
      const slot=g.index.getX(i*3+j)
      assert.ok(tri.vs[j].slots.some(s=>s.i===slot))
      assert.ok(tri.normal.dot(v().fromBufferAttribute(g.attributes.normal,slot))>0)
    }
  }
  const baked=snapshot(mesh)
  for(let i=0;i<10;i++){
    app.mesh=app.model.meshes[2]
    h.apply()
    assert.equal(app.mesh,mesh)
    assert.equal(child.parent,node)
    sameMatrix(child.matrixWorld,childWorld)
    assert.deepEqual(snapshot(mesh),before)
    assert.deepEqual(mesh.pairs,pairs)
    setSymmetry(mesh,'Y')
    h.apply(true)
    assert.equal(mesh.symmetry,'Off')
    assert.deepEqual(snapshot(mesh),baked)
    sameMatrix(child.matrixWorld,childWorld)
  }
  edit(app)
  assert.notDeepEqual(snapshot(mesh).points,baked.points)
  h.apply()
  assert.deepEqual(snapshot(mesh).points,baked.points)
})

test('Clear leaves symmetry and geometry alone while descendants follow the object',()=>{
  const {app,node,child,mesh,h}=nested()
  const before=snapshot(mesh),world=child.matrixWorld.clone()
  setSymmetry(mesh,'X')
  const pairs=mesh.pairs
  operate(app,'clear')
  assert.ok(node.matrix.equals(new T.Matrix4()))
  assert.equal(child.parent,node)
  assert.ok(!child.matrixWorld.equals(world))
  assert.deepEqual(snapshot(mesh).data,before.data)
  assert.equal(mesh.pairs,pairs)
  setSymmetry(mesh,'Y')
  h.apply()
  sameMatrix(child.matrixWorld,world)
  assert.equal(mesh.symmetry,'Y')
  h.apply(true)
  assert.equal(mesh.symmetry,'Y')
  assert.equal(operate(app,'clear'),false)
  assert.equal(h.past.length,1)
})

test('identity, singular and busy operations leave history intact',async()=>{
  const app=host(await load('Cube')),mesh=app.mesh,h=app.history
  assert.equal(operate(app,'apply'),false)
  assert.equal(operate(app,'clear'),false)
  setSymmetry(mesh,'Z')
  operate(app,'apply')
  assert.equal(mesh.symmetry,'Off')
  h.apply()
  assert.equal(mesh.symmetry,'Z')
  mesh.node.scale.x=0
  assert.throws(()=>operate(app,'apply'),/singular/)
  assert.equal(h.future.length,1)
  assert.equal(h.past.length,0)
  assert.equal(mesh.symmetry,'Z')
  h.beginGrip(null)
  for(const id of ['apply','clear','delete','duplicate']) assert.equal(operate(app,id),false)
  assert.equal(app.model.meshes.length,1)
})

test('creation, mirrored edit, duplicate, grips, Apply, edit, Delete and full replay',async()=>{
  const app=host(await load('Empty')),h=app.history,w=app.workspace
  addPrimitive(app,'Cube')
  app.mesh.node.position.set(1,0,0)
  app.mesh.node.updateMatrix()
  const original=app.mesh
  setSymmetry(original,'X')
  edit(app)
  operate(app,'duplicate')
  const copy=app.mesh,first=copy.vertices[0],initial=snapshot(copy)
  const a={position:v()},b={position:v(1)}
  h.beginGrip(copy)
  h.grip.move(a,null,w,0)
  a.position.y=.2
  h.grip.move(a,null,w,0)
  h.endGrip()
  h.beginGrip(copy)
  h.grip.move(a,b,w,0)
  b.position.x=2
  h.grip.move(a,b,w,0)
  h.endGrip()
  operate(app,'apply')
  edit(app)
  const final=snapshot(copy)
  operate(app,'delete')
  assert.equal(h.past.length,8)
  for(let i=0;i<8;i++) h.apply()
  assert.equal(app.model.meshes.length,0)
  for(let i=0;i<3;i++) h.apply(true)
  assert.equal(app.mesh,copy)
  assert.equal(copy.vertices[0],first)
  assert.deepEqual(snapshot(copy),initial)
  for(let i=0;i<4;i++) h.apply(true)
  assert.deepEqual(snapshot(copy),final)
  h.apply(true)
  assert.deepEqual(app.model.meshes,[original])
  assert.equal(app.mesh,undefined)
  h.apply()
  assert.equal(app.mesh,copy)
  assert.deepEqual(snapshot(copy),final)
})

test('multi-material groups copy only render parts, edit and bake them together',()=>{
  const scene=new T.Group(),group=new T.Group(),associations=new Map()
  scene.add(group)
  group.position.x=2
  associations.set(group,{meshes:0})
  for(const x of [-1,1]){
    const part=new T.Mesh(new T.BoxGeometry().translate(x,0,0))
    group.add(part)
    associations.set(part,{meshes:0})
  }
  const sibling=new T.Mesh(new T.BoxGeometry())
  group.add(sibling)
  associations.set(sibling,{meshes:1})
  const app=host(prepare({scene,parser:{associations}})),source=app.mesh
  const before=snapshot(source)
  operate(app,'duplicate')
  assert.equal(app.mesh.node.children.length,2)
  assert.equal(app.mesh.parts.length,2)
  operate(app,'apply')
  for(const part of app.mesh.parts) assert.ok(part.geometry.boundingBox.min.x>0)
  assert.deepEqual(snapshot(source),before)
  app.mesh=source
  const world=sibling.matrixWorld.clone()
  operate(app,'delete')
  sameMatrix(sibling.matrixWorld,world)
  assert.ok(app.model.meshes.some(m=>m.node===sibling))
  app.history.apply()
  assert.equal(sibling.parent,group)
})

test('discarded duplicate releases its own buffers and scene teardown releases shared resources once',async()=>{
  const app=host(await load('Sphere')),h=app.history,source=app.mesh
  const texture=source.node.material.map=new T.Texture()
  const events=[]
  function track(resource){
    resource.addEventListener('dispose',()=>events.push(resource))
  }
  track(texture)
  track(source.node.geometry)
  track(source.node.material)
  operate(app,'duplicate')
  const {geometry,material}=app.mesh.node
  track(geometry)
  track(material)
  operate(app,'delete')
  h.apply()
  h.apply()
  assert.equal(events.length,0)
  operate(app,'delete')
  assert.deepEqual(events,[geometry,material])
  assert.equal(h.future.length,0)
  h.dispose(app.model.scene)
  assert.equal(events.length,5)
  assert.equal(new Set(events).size,5)
  assert.equal(h.past.length,0)
})

test('smooth normals on a rotated nonuniform object and a representable child transform',async()=>{
  const app=host(await load('Sphere')),mesh=app.mesh,node=mesh.node
  const child=new T.Group()
  child.position.set(5,2,1)
  node.add(child)
  node.rotation.set(.2,.6,-.5)
  node.scale.set(1.5,.75,3)
  node.updateWorldMatrix(true,true)
  const placement=child.matrixWorld.clone()
  const normal=new T.Matrix3().getNormalMatrix(node.matrix)
  const attr=node.geometry.attributes.normal,before=attr.clone()
  operate(app,'apply')
  sameMatrix(child.matrixWorld,placement)
  assert.equal(child.parent,node)
  for(let i=0;i<attr.count;i++){
    near(v().fromBufferAttribute(attr,i),v().fromBufferAttribute(before,i).applyNormalMatrix(normal))
  }
  app.history.apply()
  sameMatrix(child.matrixWorld,placement)
  assert.deepEqual(attr.array,before.array)
})

test('invalid transformed buffers reject before touching scene or redo',async()=>{
  const app=host(await load('Cube')),mesh=app.mesh
  operate(app,'duplicate')
  app.history.apply()
  mesh.node.position.set(1e40,1,2)
  mesh.node.updateMatrix()
  const before=snapshot(mesh)
  assert.throws(()=>operate(app,'apply'),/Invalid baked geometry/)
  assert.deepEqual(snapshot(mesh),before)
  assert.equal(app.history.future.length,1)
  assert.equal(app.history.past.length,0)
  assert.equal(app.mesh,mesh)
})
