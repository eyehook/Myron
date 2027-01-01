import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {GLTFLoader} from './public/three/GLTFLoader.js'
import {encode,prepare} from './public/files.js'
import {MeshData} from './public/mesh.js'
import {History} from './public/edit.js'
import {setSymmetry} from './public/precision.js'
import {symmetrize} from './public/symmetrize.js'
import {available,radialItems} from './public/input.js'
import {editVertices} from './public/vertices.js'

const merge='mergeVertices',del='deleteVertices'
const vec=(...p)=>new T.Vector3(...p)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-10,a.toArray()+' vs '+b.toArray())
const pick=(m,...ids)=>{for(const i of ids) m.selectedVertices.add(m.vertices[i])}
const selected=m=>[...m.selectedVertices]
function host(mesh){
  const scene=new T.Group()
  scene.add(mesh.node)
  return {model:{scene,meshes:[mesh]},selection:[mesh],history:new History(),
    get mesh(){return this.selection.at(-1)},
    refreshMeshes(target){this.selection=target?[target]:[]}}
}
function cube(){
  const g=new T.BoxGeometry()
  g.computeTangents()
  return host(new MeshData([new T.Mesh(g)]))
}
function custom(points,indices){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3))
  g.setIndex(indices)
  return host(new MeshData([new T.Mesh(g)],undefined,points.map((_,i)=>i)))
}
function check(m){
  assert.ok(m.triangles.length)
  assert.equal(new Set(m.vertices.map(v=>v.logicalId)).size,m.vertices.length)
  for(const v of m.vertices){
    assert.ok(v.faces.size && v.slots.length)
    for(const {g,i} of v.slots) assert.ok(vec().fromBufferAttribute(g.attributes.position,i).distanceTo(v.p)<1e-6)
    for(const n of v.neighbors) assert.ok(n.neighbors.has(v))
  }
  for(const {geometry:g} of m.parts){
    assert.equal(new Set(g.index.array).size,g.attributes.position.count)
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
    for(const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite))
  }
  for(const t of m.triangles){
    assert.equal(new Set(t.vs).size,3)
    assert.ok(t.normal.lengthSq()>0)
    for(const v of t.vs) assert.ok(v.faces.has(t))
  }
}
function snapshot(m){
  return {points:m.vertices.map(v=>[v.logicalId,...v.p.toArray()]),
    triangles:m.triangles.map(t=>t.vs.map(v=>v.logicalId)),pairs:m.pairs?.slice(),axis:m.symmetry,
    parts:m.parts.map(({geometry:g})=>[g.index,...Object.values(g.attributes)].map(a=>a.array.slice()))}
}

test('adjacent merge preserves local coordinates, parent, child, seams and replay across a grab',()=>{
  const app=cube(),{mesh:m,history:h}=app
  const child=new T.Group()
  m.node.add(child)
  app.model.scene.rotation.z=.4
  m.node.scale.set(1,3,2)
  m.node.position.set(4,5,6)
  child.position.set(1,3,5)
  app.model.scene.updateMatrixWorld()
  const world=child.matrixWorld.clone(),before=snapshot(m)
  pick(m,0,1)
  assert.ok(editVertices(app,merge))
  assert.equal(h.past.length,1)
  assert.equal(m.vertices.length,7)
  assert.equal(m.triangles.length,10)
  const [result]=selected(m)
  assert.equal(m.selectedVertices.size,1)
  assert.equal(result.logicalId,8)
  near(result.p,vec(.5,.5,0))
  assert.ok(result.fans.length>1)
  assert.ok(m.vertices.every(v=>v.logicalId>1))
  app.model.scene.updateMatrixWorld()
  assert.ok(child.matrixWorld.equals(world))
  check(m)
  const after=snapshot(m)
  const hand={inside:new Set([result]),pose:new T.Matrix4()}
  h.begin(m,hand)
  hand.pose.makeTranslation(.2,0,0)
  h.move(hand,app.model.scene,0)
  h.end(hand)
  h.apply()
  for(let j=0;j<3;j++){
    h.apply()
    assert.deepEqual(snapshot(m),before)
    assert.equal(m.selectedVertices.size,0)
    h.apply(true)
    assert.deepEqual(snapshot(m),after)
    assert.equal(m.selectedVertices.size,0)
  }
  h.apply(true)
  assert.ok(!result.p.equals(vec(.5,.5,0)))
})

test('coincident logical weld keeps independent render slots, texture, material groups and unselected overlaps',()=>{
  const app=custom([[0,0,0],[1,0,0],[0,1,0],[0,0,0],[0,0,1],[0,2,0],[0,0,0],[0,-1,0],[0,0,-1]],
    [0,1,2,3,4,5,6,7,8])
  const m=app.mesh,g=m.node.geometry,texture=new T.Texture()
  const materials=m.node.material=[new T.MeshStandardMaterial({map:texture}),new T.MeshStandardMaterial()]
  g.addGroup(0,3,0);g.addGroup(3,6,1)
  g.setAttribute('uv',new T.Float32BufferAttribute(Array.from({length:18},(_,i)=>i/32),2))
  const colors=new T.InterleavedBuffer(Uint8Array.from({length:36},(_,i)=>i),4)
  g.setAttribute('color',new T.InterleavedBufferAttribute(colors,3,1,true))
  pick(m,0,3)
  editVertices(app,merge)
  const [v]=selected(m)
  assert.equal(m.vertices.length,8)
  assert.equal(m.vertices.filter(w=>w.p.equals(vec())).length,2)
  assert.equal(v.slots.length,2)
  assert.equal(v.fans.length,2)
  assert.deepEqual(v.slots.map(s=>s.g.attributes.uv.getX(s.i)),[0,6/32])
  assert.deepEqual(Array.from(m.node.geometry.attributes.color.array.slice(9,12)),[13,14,15])
  assert.deepEqual(m.node.geometry.groups,g.groups)
  assert.equal(m.node.material,materials)
  assert.equal(materials[0].map,texture)
  check(m)
})

test('logical duplicate cleanup preserves existing back faces, removes new conflicts, flat faces and orphans',()=>{
  const app=custom([[0,1,0],[0,-1,0],[1,0,0],[1,1,0],[2,0,0],[3,0,0],[4,0,0],[4,1e-10,0]],
    [0,2,3,3,2,0,2,3,1,1,3,2,0,1,2,0,2,4,5,6,7])
  const m=app.mesh
  pick(m,0,1)
  editVertices(app,merge)
  assert.deepEqual(m.triangles.map(t=>t.vs.map(v=>v.logicalId)),[[8,2,3],[3,2,8],[5,6,7]])
  check(m)
})

test('only meaningful operations appear, stale selections and active gestures cannot commit',()=>{
  const app=cube(),{mesh:m,history:h}=app
  const item=radialItems.find(i=>i.label==='Mesh').children.find(i=>i.label==='Vertices')
  const labels=()=>item.children.filter(i=>available(app,i)).map(i=>i.label)
  assert.equal(item.label,'Vertices')
  assert.ok(!available(app,item))
  setSymmetry(m,'X')
  pick(m,0,m.pairs[0])
  assert.ok(available(app,item))
  assert.deepEqual(labels(),['Delete'])
  assert.ok(!editVertices(app,merge))
  pick(m,1)
  assert.deepEqual(labels(),['Merge','Delete'])
  for(const key of ['stroke','box','grip','alignment','active']){
    h[key]=1
    assert.ok(!editVertices(app,merge))
    assert.ok(!editVertices(app,del))
    h[key]=null
  }
  app.selection.unshift({})
  assert.ok(!available(app,item))
  app.selection.shift()
  m.selectedVertices.add({id:0})
  assert.ok(!editVertices(app,del))
  assert.equal(h.past.length,0)
})

test('off-center symmetry normalizes missing partners, merges each side and replays exact pairings',()=>{
  const app=cube(),{mesh:m,history:h}=app
  setSymmetry(m,'X')
  const before=snapshot(m)
  pick(m,0,1)
  editVertices(app,merge)
  const [a,b]=selected(m)
  assert.equal(m.selectedVertices.size,2)
  assert.equal(m.pairs[a.id],b.id)
  assert.equal(a.p.x,-b.p.x)
  assert.equal(Math.abs(a.p.x),.5)
  assert.equal(m.symmetry,'X')
  check(m)
  const after=snapshot(m)
  h.apply()
  assert.deepEqual(snapshot(m),before)
  h.apply(true)
  assert.deepEqual(snapshot(m),after)
  assert.equal(m.selectedVertices.size,0)
})

for(const mixed of [false,true]) test('symmetrized cube projects '+(mixed?'mixed':'centerline')+' merge onto plane',()=>{
  const app=cube(),{mesh:m,history:h}=app
  symmetrize(h,m,'Z',1)
  const before=snapshot(m)
  const centers=m.vertices.filter(v=>!v.p.z),side=m.vertices.find(v=>v.p.z>0)
  const a=centers[0],b=mixed?side:centers[1]
  pick(m,a.id,b.id)
  const expected=a.p.clone().add(b.p)
  if(mixed) expected.add(m.vertices[m.pairs[b.id]].p)
  expected.divideScalar(mixed?3:2).z=0
  assert.ok(editVertices(app,merge))
  assert.equal(m.selectedVertices.size,1)
  const [result]=selected(m)
  near(result.p,expected)
  assert.equal(result.p.z,0)
  assert.equal(m.pairs[result.id],result.id)
  check(m)
  h.apply()
  assert.deepEqual(snapshot(m),before)
})

test('unpaired vertices merge on one side while surviving singleton keeps its identity',()=>{
  const app=custom([[1,0,0],[3,0,0],[-1,0,0],[0,1,0],[0,0,1],[0,3,0]],
    [0,3,4,1,4,5,2,4,3])
  const m=app.mesh
  setSymmetry(m,'X')
  pick(m,0,1)
  editVertices(app,merge)
  assert.deepEqual(selected(m).map(v=>v.p.x).sort((a,b)=>a-b),[-1,2])
  assert.ok(selected(m).some(v=>v.logicalId===2))
  assert.ok(selected(m).every(v=>m.pairs[v.id]===-1))
  check(m)
})

test('symmetrical delete removes incident faces on both sides and keeps an editable open mesh',()=>{
  const app=cube(),{mesh:m,history:h}=app
  setSymmetry(m,'X')
  const before=snapshot(m),removed=new Set([0,m.pairs[0]])
  const surviving=before.triangles.filter(face=>!face.some(i=>removed.has(i)))
  pick(m,0)
  assert.ok(editVertices(app,del))
  assert.equal(m.selectedVertices.size,0)
  assert.deepEqual(snapshot(m).triangles,surviving)
  assert.equal(m.symmetry,'X')
  check(m)
  const after=snapshot(m)
  h.apply()
  assert.deepEqual(snapshot(m),before)
  h.apply(true)
  assert.deepEqual(snapshot(m),after)
})

for(const action of [merge,del]) test(action+' removes orphaned component without selecting unused results',()=>{
  const app=custom([[0,0,0],[1,0,0],[0,1,0],[3,0,0],[4,0,0],[3,1,0]],[0,1,2,3,4,5])
  const m=app.mesh
  pick(m,0,1)
  editVertices(app,action)
  assert.deepEqual(m.vertices.map(v=>v.logicalId),[3,4,5])
  assert.equal(m.selectedVertices.size,0)
  assert.equal(m.node.geometry.boundingBox.min.x,3)
  check(m)
})

for(const [action,ids] of [[merge,[0,1]],[del,[0]],[del,[0,1,2]]]) test(action+' empty result from '+ids.length+' picks uses one hierarchy history entry',()=>{
  const app=custom([[0,0,0],[1,0,0],[0,1,0]],[0,1,2])
  const {mesh:m,history:h,model:{scene}}=app,child=new T.Group()
  m.node.add(child)
  m.node.position.set(1,2,3)
  scene.updateMatrixWorld()
  const before=snapshot(m),world=child.matrixWorld.clone()
  pick(m,...ids)
  assert.ok(editVertices(app,action))
  assert.equal(app.mesh,undefined)
  assert.equal(h.past.length,1)
  assert.equal(child.parent.name,'ParentTransform')
  assert.ok(child.matrixWorld.equals(world))
  h.apply()
  assert.equal(app.mesh,m)
  assert.equal(child.parent,m.node)
  assert.equal(m.selectedVertices.size,0)
  assert.deepEqual(snapshot(m),before)
  pick(m,0)
  h.apply(true)
  assert.equal(m.selectedVertices.size,0)
  assert.equal(app.model.meshes.length,0)
})

test('replacement errors leave live data, selected vertices and redo untouched',()=>{
  const app=cube(),{mesh:m,history:h}=app
  const g=m.node.geometry
  g.attributes.uv.array.fill(NaN)
  h.future.push({})
  pick(m,0,1)
  assert.throws(()=>editVertices(app,merge),/Invalid replacement/)
  assert.equal(m.node.geometry,g)
  assert.equal(m.selectedVertices.size,2)
  assert.equal(h.future.length,1)
  assert.equal(h.past.length,0)
})

test('GLB round trip after merge and delete retains compact indices and editable attributes',async()=>{
  const app=cube(),m=app.mesh
  pick(m,0,1)
  editVertices(app,merge)
  editVertices(app,del)
  globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  const bytes=await encode(app.model.scene)
  const model=prepare(await new GLTFLoader().parseAsync(bytes,''))
  const copy=model.meshes[0]
  assert.equal(copy.triangles.length,m.triangles.length)
  assert.deepEqual(copy.node.geometry.index.array,m.node.geometry.index.array)
  assert.deepEqual(copy.node.geometry.attributes.uv.array,m.node.geometry.attributes.uv.array)
  check(copy)
})

test('three disconnected origins contribute equally, including one with additional faces',()=>{
  const app=custom([[1,0,0],[2,0,0],[4,0,0],[0,1,0],[0,0,1],[0,2,0],[0,0,2],[0,3,0]],
    [0,3,4,0,4,5,1,5,6,2,6,7])
  const m=app.mesh
  pick(m,2,0,1)
  editVertices(app,merge)
  const [result]=selected(m)
  near(result.p,vec(7/3,0,0))
  assert.equal(result.faces.size,4)
  check(m)
})

test('approximate partners keep independent local means instead of being forced to match',()=>{
  const app=cube(),m=app.mesh
  const negative=m.vertices.filter(v=>v.p.x<0)
  for(const v of negative) v.p.x-=4e-7
  m.sync(negative)
  setSymmetry(m,'X')
  pick(m,0,1)
  editVertices(app,merge)
  const [a,b]=selected(m).sort((a,b)=>a.p.x-b.p.x)
  assert.ok(Math.abs(a.p.x+.5000004)<1e-12)
  assert.equal(b.p.x,.5)
  assert.equal(m.pairs[a.id],b.id)
  check(m)
})
