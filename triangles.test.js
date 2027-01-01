import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {GLTFLoader} from './public/three/GLTFLoader.js'
import {encode,prepare,load} from './public/files.js'
import {History} from './public/edit.js'
import {MeshData} from './public/mesh.js'
import {setSymmetry,includeVertex} from './public/precision.js'
import {canEditTriangles,editTriangles} from './public/triangles.js'
import {displaySurfaces,authored} from './public/materials.js'
import {operate} from './public/objects.js'
import {radialItems,available} from './public/input.js'

const create='createTriangle',del='deleteTriangles',flip='flipNormals'
const ids=t=>t.vs.map(v=>v.logicalId)
const vec=(...p)=>new T.Vector3(...p)
function host(model){
  return {model,history:new History(),selection:[model.meshes[0]],get mesh(){return this.selection.at(-1)},
    refreshMeshes(m){this.selection=m?[m].flat():[]}}
}
function custom(points,indices){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points.flat(),3))
  g.setAttribute('uv',new T.Float32BufferAttribute(points.flatMap(([x,y])=>[x,y]),2))
  g.setIndex(indices)
  const node=new T.Mesh(g),scene=new T.Group()
  scene.add(node)
  return host({scene,meshes:[new MeshData([node],node,points.map((_,i)=>i))]})
}
function pick(m,...ids){
  m.selectedVertices.clear()
  for(const id of ids) includeVertex(m,m.vertices.find(v=>v.logicalId===id))
}
const chosen=m=>Array.from(m.selectedVertices,v=>v.logicalId).sort((a,b)=>a-b)
const snapshot=m=>({points:m.vertices.map(v=>[v.logicalId,...v.p.toArray()]),faces:m.triangles.map(ids),
  pairs:m.pairs?.slice(),parts:m.parts.map(({geometry:g})=>[g.index,...Object.values(g.attributes)].map(a=>a.array.slice()))})
function disconnected(points){
  const vertices=points.slice(),indices=[]
  for(const [i,[x,y,z]] of points.entries()){
    indices.push(i,vertices.length,vertices.length+1)
    vertices.push([x+.13,y,z+.2],[x,y+.24,z+.4])
  }
  return custom(vertices,indices)
}
function quad(){
  return custom([[0,0,0],[1,0,0],[0,1,0],[1,1,0]],[0,1,2,2,1,3])
}

test('cube hole repair uses edge votes over the headset, retains picks and replays without new inference',async()=>{
  const app=host(await load('Cube')),{mesh:m,history:h}=app
  const original=m.triangles[0],selection=ids(original)
  pick(m,...selection.reverse())
  app.viewer=new T.Matrix4().setPosition(-5,0,0)
  assert.ok(editTriangles(app,del))
  assert.equal(m.triangles.length,11)
  assert.equal(m.selectedVertices.size,3)
  const hole=snapshot(m)
  assert.ok(editTriangles(app,create))
  assert.equal(m.triangles.length,12)
  assert.ok(m.triangles.at(-1).normal.equals(original.normal))
  assert.deepEqual(m.triangles.slice(0,-1).map(ids),hole.faces)
  const filled=snapshot(m)
  assert.equal(m.vertices.length,8)
  assert.ok(!editTriangles(app,create))
  assert.ok(editTriangles(app,flip))
  assert.ok(m.triangles.at(-1).normal.dot(original.normal)<0)
  assert.equal(m.selectedVertices.size,3)
  assert.equal(h.past.length,3)
  h.apply()
  assert.equal(m.selectedVertices.size,0)
  assert.deepEqual(snapshot(m),filled)
  h.apply()
  assert.deepEqual(snapshot(m),hole)
  app.viewer.makeTranslation(5,0,0)
  h.apply(true)
  assert.deepEqual(snapshot(m),filled)
  assert.equal(m.selectedVertices.size,0)
})

test('shared render slots split only at flip boundary, retaining UVs and unrelated normals',()=>{
  const app=quad(),m=app.mesh
  const old=m.node.geometry
  old.computeTangents()
  pick(m,0,1,2)
  assert.ok(editTriangles(app,flip))
  const g=m.node.geometry
  assert.equal(g.attributes.position.count,6)
  assert.deepEqual(m.triangles.map(ids),[[0,2,1],[2,1,3]])
  for(let i=0;i<6;i++){
    const j=g.index.getX(i)
    assert.equal(g.attributes.normal.getZ(j),i<3?-1:1)
    assert.equal(g.attributes.tangent.getW(j),i<3?-1:1)
    assert.equal(g.attributes.uv.getX(j),g.attributes.position.getX(j))
    assert.equal(g.attributes.uv.getY(j),g.attributes.position.getY(j))
  }
  assert.ok(!editTriangles(app,create))
  editTriangles(app,flip)
  assert.deepEqual(m.triangles.map(ids),[[0,1,2],[2,1,3]])
  assert.equal(m.node.geometry.attributes.position.count,6)
})

test('only fully selected faces delete, compact orphans and keep surviving picks',()=>{
  const app=quad(),m=app.mesh
  pick(m,0,1,2)
  editTriangles(app,del)
  assert.deepEqual(m.triangles.map(ids),[[2,1,3]])
  assert.deepEqual(chosen(m),[1,2])
  assert.equal(m.vertices.length,3)
  assert.equal(m.node.geometry.attributes.position.count,3)
  assert.ok(!canEditTriangles(app))
  app.history.apply()
  assert.equal(m.vertices.length,4)
  assert.equal(m.selectedVertices.size,0)
})

test('bulk removal delegates empty object history including child compensation',()=>{
  const app=quad(),m=app.mesh,child=new T.Group()
  m.node.add(child)
  pick(m,0,1,2,3)
  assert.ok(editTriangles(app,del))
  assert.equal(app.mesh,undefined)
  assert.equal(child.parent.name,'ParentTransform')
  assert.equal(app.history.past.length,1)
  app.history.apply()
  assert.equal(app.mesh,m)
  assert.equal(child.parent,m.node)
  assert.equal(m.triangles.length,2)
  assert.equal(m.selectedVertices.size,0)
  app.history.apply(true)
  assert.equal(app.model.meshes.length,0)
})

test('eligibility rejects collinear, incomplete, duplicate, stale and busy actions without dropping redo',()=>{
  const app=disconnected([[0,0,0],[1,0,0],[2,0,0]]),m=app.mesh
  app.history.future.push({})
  for(const list of [[],[0,1],[0,1,2],[0,1,2,3],[0,3,4],[4,3,0]]){
    pick(m,...list)
    assert.ok(!canEditTriangles(app,create))
    assert.ok(!editTriangles(app,create))
  }
  const menu=radialItems.find(i=>i.label==='Mesh').children.at(-1)
  assert.equal(menu.label,'Triangles')
  assert.deepEqual(menu.children.filter(i=>available(app,i)).map(i=>i.label),['Delete','Flip Normals'])
  for(const key of ['stroke','active','box','grip','alignment']){
    app.history[key]=1
    assert.ok(!available(app,menu))
    assert.ok(!editTriangles(app,del))
    app.history[key]=null
  }
  pick(m,0,1,2)
  assert.ok(!available(app,menu))
  assert.ok(!editTriangles(app,flip))
  m.selectedVertices.add({id:2})
  assert.ok(!editTriangles(app,del))
  assert.equal(app.history.past.length,0)
  assert.equal(app.history.future.length,1)
})

test('headset fallback works through a reflected, scaled and rotated hierarchy and ignores selection order',()=>{
  for(const z of [-4,4,0]){
    const app=disconnected([[0,0,0],[1,0,0],[0,1,0]]),m=app.mesh
    const parent=new T.Group()
    parent.add(app.model.scene)
    parent.rotation.z=.7
    parent.scale.setScalar(.25)
    app.model.scene.rotation.x=.25
    m.node.scale.set(-2,3,.4)
    m.node.position.set(1,2,3)
    m.node.rotation.y=.8
    parent.updateMatrixWorld()
    const eye=vec(.3,.3,z).applyMatrix4(m.node.matrixWorld)
    app.viewer=new T.Matrix4().setPosition(eye)
    pick(m,2,0,1)
    assert.ok(editTriangles(app,create))
    const face=m.triangles.at(-1)
    assert.deepEqual(ids(face),z<0?[0,2,1]:[0,1,2])
    if(z){
      const n=face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(m.node.matrixWorld))
      assert.ok(n.dot(eye.sub(m.node.position.clone().setFromMatrixPosition(m.node.matrixWorld)))>0)
    }
  }
})

test('conflicting edge votes fall back to the headset, consistent votes override it',()=>{
  for(const conflict of [false,true]){
    const app=custom([[0,0,0],[1,0,0],[0,1,0],[0,0,1],[1,1,0]],
      [0,1,3,...(conflict?[2,1,4]:[1,2,4])])
    app.viewer=new T.Matrix4().setPosition(0,0,2)
    pick(app.mesh,0,1,2)
    editTriangles(app,create)
    assert.equal(Math.sign(app.mesh.triangles.at(-1).normal.z),conflict?1:-1)
  }
})

for(let centers=0;centers<=3;centers++) test('symmetrical create, flip and delete with '+centers+' centerline points',()=>{
  const points=[[1,0,0],[1,1,0],[1,0,1]]
  for(let i=0;i<centers;i++) points[i][0]=0
  points.push(...points.slice(centers).map(([x,y,z])=>[-x,y,z]))
  const app=disconnected(points),m=app.mesh
  setSymmetry(m,'X')
  pick(m,2,0,1)
  const pairs=m.pairs.slice(),count=m.triangles.length,added=centers===3?1:2
  const positions=m.vertices.map(v=>v.p.clone())
  assert.equal(m.selectedVertices.size,6-centers)
  assert.ok(editTriangles(app,create))
  assert.equal(m.triangles.length,count+added)
  assert.deepEqual(m.pairs,pairs)
  assert.deepEqual(m.vertices.map(v=>v.p),positions)
  const faces=m.triangles.slice(count).map(ids)
  if(added===2){
    const [a,b,c]=faces[0]
    assert.deepEqual(faces[1],[pairs[a],pairs[c],pairs[b]])
  }
  assert.ok(editTriangles(app,flip))
  assert.deepEqual(m.triangles.slice(count).map(ids),faces.map(([a,b,c])=>[a,c,b]))
  assert.ok(editTriangles(app,del))
  assert.equal(m.triangles.length,count)
  assert.equal(m.selectedVertices.size,6-centers)
  assert.equal(app.history.past.length,3)
})

test('missing counterpart or one existing side blocks paired creation, independent repair works',()=>{
  const app=disconnected([[1,0,0],[1,1,0],[1,0,1],[-1,0,0],[-1,1,0],[-1,0,1]]),m=app.mesh
  pick(m,0,1,2)
  editTriangles(app,create)
  setSymmetry(m,'X')
  assert.ok(!editTriangles(app,create))
  assert.equal(app.history.past.length,1)
  pick(m,0,1,6)
  assert.ok(!editTriangles(app,create))
  pick(m,0,1,2)
  m.selectedVertices.delete(m.vertices[4])
  assert.ok(!editTriangles(app,create))
  setSymmetry(m,'Off')
  pick(m,3,4,5)
  assert.ok(editTriangles(app,create))
})

test('material with two shared edges wins, preserving existing color and UV bytes',()=>{
  const app=custom([[0,0,0],[1,0,0],[0,1,0],[0,0,1],[2,1,0],[-1,0,0]],
    [0,1,3,1,2,4,2,0,5]),m=app.mesh,g=m.node.geometry
  m.node.material=[new T.MeshStandardMaterial(),new T.MeshStandardMaterial()]
  g.addGroup(0,3,0);g.addGroup(3,6,1)
  g.setAttribute('color',new T.Uint8BufferAttribute(Uint8Array.from({length:18},(_,i)=>i+1),3,true))
  pick(m,1,0,2)
  editTriangles(app,create)
  const next=m.node.geometry
  assert.equal(next.groups.at(-1).materialIndex,1)
  for(const key of ['uv','color']){
    const a=g.attributes[key],b=next.attributes[key]
    assert.deepEqual(b.array.slice(0,a.array.length),a.array)
    for(const [j,id] of ids(m.triangles.at(-1)).entries()) assert.equal(b.getX(6+j),a.getX(id))
  }
})

globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}
test('editor culling isolates shared materials and exports authored sides, winding and normals',async()=>{
  const app=quad(),m=app.mesh
  const original=m.node.material,other=new T.Mesh(m.node.geometry,original)
  m.node.material=[original,new T.MeshStandardMaterial({side:T.DoubleSide})]
  m.node.geometry.addGroup(0,3,0);m.node.geometry.addGroup(3,3,1)
  pick(m,0,1,2)
  editTriangles(app,flip)
  const before=snapshot(m)
  for(const cull of [false,true,false]){
    displaySurfaces(app.model,{wire:true,cull})
    assert.ok(m.node.material.every(x=>x.side===(cull?T.FrontSide:T.DoubleSide)))
    assert.equal(other.material.side,T.FrontSide)
    assert.equal(authored(m.node.material[0]),original)
    const bytes=await encode(app.model.scene)
    const gltf=await new GLTFLoader().parseAsync(bytes,'')
    const copy=prepare(gltf).meshes[0]
    assert.deepEqual(copy.parts.map(p=>p.material.side),[T.FrontSide,T.DoubleSide])
    assert.equal(copy.triangles.length,2)
    assert.ok(copy.triangles[0].normal.z<0)
    assert.equal(copy.parts[0].geometry.attributes.normal.getZ(0),-1)
    assert.deepEqual(snapshot(m),before)
  }
  operate(app,'duplicate')
  displaySurfaces(app.model,{wire:false,cull:true})
  assert.equal(authored(app.mesh.node.material[1]).side,T.DoubleSide)
})

test('opposite-side edge alone drives approximate mirrored winding and each side inherits its own material',()=>{
  const app=custom([[1,0,0],[1,1,0],[1,0,1],[-1.0000004,0,0],[-1,1,0],[-1,0,1],
    [2,2,0],[2,3,1],[-2,2,0],[-2,3,1]],
    [0,6,7,1,6,7,2,6,7,4,3,8,5,8,9])
  const m=app.mesh,g=m.node.geometry
  m.node.material=[new T.MeshStandardMaterial(),new T.MeshStandardMaterial()]
  g.addGroup(0,9,0);g.addGroup(9,6,1)
  setSymmetry(m,'X')
  pick(m,2,0,1)
  const before=m.vertices.map(v=>v.p.clone())
  app.viewer=new T.Matrix4().setPosition(8,0,0)
  assert.ok(editTriangles(app,create))
  const [a,b]=m.triangles.slice(-2)
  assert.deepEqual(ids(a),[0,2,1])
  assert.deepEqual(ids(b),[3,4,5])
  assert.deepEqual(m.node.geometry.groups.slice(-2).map(i=>i.materialIndex),[0,1])
  assert.deepEqual(m.vertices.map(v=>v.p),before)
})

test('independent material primitives can share new corners without losing logical pair identities',()=>{
  const left=custom([[0,0,0],[0,1,0],[2,0,0]],[0,1,2]).mesh.node
  const right=custom([[0,0,1],[2,1,2],[2,0,1]],[0,1,2]).mesh.node
  const parent=new T.Group(),scene=new T.Group()
  parent.add(left,right);scene.add(parent)
  const m=new MeshData([left,right],parent),app=host({scene,meshes:[m]})
  setSymmetry(m,'X')
  pick(m,0,1,3)
  assert.ok(editTriangles(app,create))
  assert.equal(left.geometry.index.count,6)
  assert.equal(right.geometry.index.count,3)
  assert.equal(m.vertices.length,6)
  assert.deepEqual(chosen(m),[0,1,3])
  assert.equal(m.vertices.find(v=>v.logicalId===3).slots.length,2)
  for(const v of m.vertices) assert.equal(m.pairs[v.id],v.p.x===0?v.id:-1)
  assert.ok(editTriangles(app,flip))
  assert.ok(editTriangles(app,del))
  assert.equal(m.vertices.length,6)
})

test('small valid triangles survive, and failed validation leaves the original graph and redo intact',()=>{
  const app=disconnected([[0,0,0],[1e-9,0,0],[0,1e-9,0]]),m=app.mesh
  pick(m,0,1,2)
  assert.ok(editTriangles(app,create))
  app.history.apply()
  pick(m,0,1,2)
  const before=m.vertices,geometry=m.node.geometry
  geometry.attributes.uv.setX(0,NaN)
  assert.throws(()=>editTriangles(app,create),/Invalid replacement/)
  assert.equal(m.vertices,before)
  assert.equal(m.node.geometry,geometry)
  assert.deepEqual(chosen(m),[0,1,2])
  assert.equal(app.history.future.length,1)
  assert.equal(app.history.past.length,0)
})

test('asymmetric connectivity only flips and deletes complete faces in the normalized selection',()=>{
  const app=custom([[1,0,0],[1,1,0],[1,0,1],[-1,0,0],[-1,1,0],[-1,0,1],[2,0,1],[-2,0,1]],
    [0,1,2,1,2,6,3,4,7,4,5,7])
  const m=app.mesh
  setSymmetry(m,'X')
  pick(m,0,1,2)
  m.selectedVertices.delete(m.vertices[0])
  const faces=m.triangles.map(ids)
  assert.ok(editTriangles(app,flip))
  assert.deepEqual(m.triangles.map(ids),[[0,2,1],...faces.slice(1)])
  assert.equal(m.selectedVertices.size,6)
  assert.ok(editTriangles(app,del))
  assert.deepEqual(m.triangles.map(ids),faces.slice(1))
  assert.deepEqual(chosen(m),[1,2,3,4,5])
  assert.equal(m.symmetry,'X')
})

test('a degenerate reflected proposal rejects both faces atomically',()=>{
  const app=disconnected([[1,0,0],[1,1,0],[1,2,4e-7],[-1,0,0],[-1,1,0],[-1,2,0]])
  setSymmetry(app.mesh,'X')
  pick(app.mesh,0,1,2)
  assert.equal(app.mesh.selectedVertices.size,6)
  assert.ok(!editTriangles(app,create))
  assert.equal(app.history.past.length,0)
})

test('culling covers grouped and unselected surfaces without changing selection, redo or overlays',async()=>{
  const app=host(await load('Cube')),m=app.mesh
  const other=(await load('Sphere')).meshes[0]
  app.model.scene.add(other.node)
  app.model.meshes.push(other)
  const overlay=new T.Mesh(new T.PlaneGeometry(),m.node.material)
  pick(m,...ids(m.triangles[0]))
  editTriangles(app,flip)
  app.history.apply()
  pick(m,0,1)
  const redo=app.history.future[0]
  displaySurfaces(app.model,{cull:true,wire:false})
  assert.equal(other.node.material.side,T.FrontSide)
  assert.equal(m.node.material.side,T.FrontSide)
  assert.equal(overlay.material.side,T.DoubleSide)
  assert.deepEqual(chosen(m),[0,1])
  assert.equal(app.history.future[0],redo)
  app.history.apply(true)
  assert.equal(m.node.material.side,T.FrontSide)
  app.selection=[m,other]
  assert.ok(operate(app,'group'))
  const prior=other.node.material
  displaySurfaces(app.model,{cull:false,wire:false})
  assert.equal(other.node.material,prior)
  for(const part of app.mesh.parts) assert.equal(part.material.side,T.DoubleSide)
})
