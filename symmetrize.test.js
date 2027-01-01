import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {load,encode} from './public/files.js'
import {MeshData} from './public/mesh.js'
import {History} from './public/edit.js'
import {guides,guideStyle} from './public/guides.js'
import {setSymmetry} from './public/precision.js'
import {hasSurface,symmetrize} from './public/symmetrize.js'

function part(points,indices){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  if(indices) g.setIndex(indices)
  return new T.Mesh(g,new T.MeshStandardMaterial())
}

function exact(mesh){
  const key=mesh.symmetry.toLowerCase()
  const mate=v=>mesh.vertices[mesh.pairs[v.id]]
  assert.equal(new Set(mesh.vertices.map(v=>v.logicalId)).size,mesh.vertices.length)
  for(const v of mesh.vertices){
    assert.equal(mate(mate(v)).id,v.id)
    const p=v.p.clone()
    p[key]*=-1
    assert.ok(mate(v).p.equals(p))
    assert.equal(mate(v)===v,v.p[key]===0)
  }
  const ids=vs=>vs.map(v=>v.id).join()
  const faces=new Set(mesh.triangles.map(t=>ids(t.vs)))
  for(const {vs,normal} of mesh.triangles){
    assert.ok(normal.lengthSq()>0)
    if(vs.some(v=>v.p[key])){
      const [a,b,c]=vs.map(mate)
      assert.ok(faces.has(ids([a,c,b])))
    }
  }
}

for(const axis of 'XYZ') for(const sign of [1,-1]) test('asymmetric cube '+sign+axis,async()=>{
  const {scene,meshes:[m]}=await load('Cube'),h=new History()
  const key=axis.toLowerCase()
  for(const v of m.vertices) v.p[key]+=.125
  m.sync(m.vertices)
  const old=m.vertices.slice()
  const parent=new T.Group(),child=new T.Group()
  parent.add(scene)
  parent.scale.set(2,4,3)
  m.node.add(child)
  m.node.rotation.z=.6
  m.node.position.set(4,3,2)
  m.node.scale.set(2,1,4)
  parent.updateMatrixWorld()
  const frame=child.matrixWorld.clone()
  symmetrize(h,m,axis,sign)
  parent.updateMatrixWorld()
  assert.ok(child.matrixWorld.equals(frame))
  assert.equal(m.node.parent,scene)
  assert.equal(m.node.geometry.boundingBox.max[key],.5+sign*.125)
  assert.equal(m.vertices.length,16)
  assert.equal(m.triangles.length,28)
  assert.ok([...m.edges.values()].every(e=>e.length===2))
  for(const v of old) assert.equal(m.vertices.some(w=>w.logicalId===v.logicalId),sign*v.p[key]>0)
  exact(m)
  const count=m.node.geometry.attributes.position.count
  symmetrize(h,m,axis,sign)
  assert.equal(m.node.geometry.attributes.position.count,count)
  assert.equal(m.triangles.length,28)
  exact(m)
  symmetrize(h,m,axis==='X'?'Y':'X',-1)
  exact(m)
})

test('shared cut across material primitives preserves distinct UV, color, normal and tangent slots',()=>{
  const a=part([-1,0,0, 1,0,0, 1,1,0]),b=part([1,1,0, -1,1,1, -1,0,0])
  const parent=new T.Group()
  parent.add(a,b)
  for(const [i,{geometry:g}] of [a,b].entries()){
    g.setAttribute('uv',new T.Float32BufferAttribute([i,0,i,0,i+1,1],2))
    g.setAttribute('color',new T.Uint8BufferAttribute([0,0,0,0,0,0,255,0,0],3,true))
  }
  const m=new MeshData([a,b],parent)
  a.geometry.setAttribute('tangent',new T.Float32BufferAttribute([1,0,0,1,1,0,0,1,1,0,0,1],4))
  symmetrize(new History(),m,'X',1)
  assert.equal(m.triangles.length,6)
  exact(m)
  const seam=m.vertices.filter(v=>v.p.equals(new T.Vector3(0,.5,0)))
  assert.equal(seam.length,1)
  assert.equal(seam[0].slots.length,4)
  assert.deepEqual(new Set(seam[0].slots.map(({g,i})=>g.attributes.uv.getX(i))),new Set([.5,1.5]))
  for(const {g,i} of seam[0].slots){
    assert.equal(g.attributes.color.array[i*3],128)
    assert.ok(Math.abs(new T.Vector3().fromBufferAttribute(g.attributes.normal,i).length()-1)<1e-6)
  }
  const t=a.geometry.attributes.tangent
  assert.deepEqual(new Set(seam[0].slots.filter(s=>s.g===a.geometry).map(s=>t.getW(s.i))),new Set([1,-1]))
  for(let i=0;i<t.count;i++) assert.equal(t.getX(i),t.getW(i))
})

test('coplanar surface, coincident components, on-plane endpoints and unavailable half',()=>{
  const h=new History(),points=[1e-8,0,0, 0,1,0, 0,0,1]
  const node=part([...points,...points])
  const m=new MeshData([node],node,[0,1,2,3,4,5])
  symmetrize(h,m,'X',-1)
  assert.equal(m.triangles.length,2)
  assert.equal(m.vertices.length,6)
  assert.ok(m.vertices.every(v=>v.p.x===0))
  exact(m)
  const open=new MeshData([part([0,0,0, 1,1,0, -1,1,0])])
  symmetrize(h,open,'X',1)
  assert.equal(open.triangles.length,2)
  assert.equal(open.vertices.length,4)
  exact(open)
  const single=new MeshData([part([2,0,0, 2,1,0, 2,0,1])])
  const before=single.vertices
  assert.equal(hasSurface(single,'X',-1),false)
  assert.throws(()=>symmetrize(h,single,'X',-1),/No usable/)
  assert.equal(single.vertices,before)
  assert.equal(h.past.length,2)
  symmetrize(h,single,'X',1)
  assert.equal(single.vertices.length,6)
  exact(single)
})

test('grabs on either topology replay with original pair maps and stable IDs',async()=>{
  const {scene,meshes:[m]}=await load('Cube'),h=new History()
  function edit(vertex){
    const hand={inside:new Set([vertex]),pose:new T.Matrix4()}
    h.begin(m,hand)
    hand.pose.makeTranslation(.125,.25,.125)
    h.move(hand,scene,0)
    h.end(hand)
  }
  const original=m.vertices,p=original[0].p.clone()
  setSymmetry(m,'Y')
  const old=m.pairs
  edit(original[0])
  symmetrize(h,m,'X',1)
  const rebuilt=m.vertices,pairs=m.pairs,g=m.node.geometry
  const reflected=rebuilt.find(v=>v.p.x<0),start=reflected.p.clone()
  edit(reflected)
  const finish=reflected.p.clone()
  assert.ok(!finish.equals(start))
  exact(m)
  for(let i=0;i<3;i++){
    h.apply()
    assert.ok(reflected.p.equals(start))
    h.apply()
    assert.equal(m.vertices,original)
    assert.equal(m.pairs,old)
    assert.equal(m.symmetry,'Y')
    h.apply()
    assert.ok(original[0].p.equals(p))
    h.apply(true)
    h.apply(true)
    assert.equal(m.vertices,rebuilt)
    assert.equal(m.pairs,pairs)
    assert.equal(m.node.geometry,g)
    h.apply(true)
    assert.ok(reflected.p.equals(finish))
  }
  h.apply()
  h.apply()
  let disposed=0
  g.addEventListener('dispose',()=>disposed++)
  symmetrize(h,m,'Z',-1)
  assert.equal(disposed,1)
  assert.equal(h.future.length,0)
  assert.ok(m.vertices.every(v=>v.logicalId<8 || !rebuilt.some(w=>w.logicalId===v.logicalId)))
})

test('guide borrows local buffers, flips sign and restores ordinary guides',async()=>{
  const {scene,meshes:[m]}=await load('Cube'),workspace=new T.Group()
  workspace.add(scene)
  setSymmetry(m,'Z')
  const ui=guides(workspace),root=workspace.children.at(-1),[local,movement]=root.children
  const g=m.node.geometry,pairs=m.pairs
  for(const sign of [1,-1]){
    ui.update(m,'XY',null,null,null,{axis:'X',sign})
    const surface=local.children.at(-1).children[0]
    assert.equal(surface.geometry,g)
    assert.equal(surface.material.uniforms.direction.value.x,sign)
    assert.equal(local.children[0].material.color.getHex(),guideStyle.colors.X)
    assert.equal(movement.visible,false)
  }
  ui.update(m,'XY')
  assert.equal(local.children.length,1)
  assert.equal(movement.visible,true)
  assert.equal(m.pairs,pairs)
  assert.equal(local.children[0].material.color.getHex(),guideStyle.colors.Z)
  ui.dispose()
})

test('binary export keeps transformed mesh, winding, materials and attributes, omits empty primitive',async()=>{
  globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  const {scene,meshes:[m]}=await load('Cube')
  m.node.position.x=3
  m.node.material=Array.from({length:6},()=>new T.MeshStandardMaterial())
  symmetrize(new History(),m,'X',1)
  const discarded=part([-1,0,0,-1,1,0,-1,0,1]),keep=part([1,0,0,1,1,0,1,0,1])
  const parent=new T.Group()
  parent.add(discarded,keep)
  scene.add(parent)
  symmetrize(new History(),new MeshData([discarded,keep],parent),'X',1)
  const glb=await encode(scene)
  const length=new DataView(glb).getUint32(12,true)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(glb,20,length)))
  assert.equal(json.meshes.length,2)
  assert.equal(json.nodes.find(n=>n.mesh===0).matrix[12],3)
  const primitives=json.meshes[0].primitives
  assert.equal(new Set(primitives.map(p=>p.material)).size,5)
  const indices=[]
  for(const p of primitives){
    assert.ok('TEXCOORD_0' in p.attributes && 'NORMAL' in p.attributes)
    const a=json.accessors[p.indices],view=json.bufferViews[a.bufferView]
    indices.push(...new Uint16Array(glb,28+length+view.byteOffset+(a.byteOffset??0),a.count))
  }
  assert.deepEqual(indices,Array.from(m.node.geometry.index.array))
})

test('failed attribute validation leaves live graph, buffers and existing redo intact',async()=>{
  const {meshes:[m]}=await load('Cube'),h=new History()
  symmetrize(h,m,'Y',1)
  h.apply()
  const original=m.vertices,g=m.node.geometry,redo=h.future[0]
  g.attributes.uv.array.fill(NaN)
  assert.throws(()=>symmetrize(h,m,'X',1),/Invalid replacement attribute/)
  assert.equal(m.vertices,original)
  assert.equal(m.node.geometry,g)
  assert.equal(h.future[0],redo)
  assert.equal(h.past.length,0)
  assert.equal(m.symmetry,'Off')
})

test('simultaneous constrained and snapped grabs respect new centerline and pair ownership',async()=>{
  const {scene,meshes:[m]}=await load('Cube'),h=new History()
  symmetrize(h,m,'X',1)
  const centers=m.vertices.filter(v=>!v.p.x),sides=m.vertices.filter(v=>v.p.x>0)
  const hand=(...vertices)=>({inside:new Set(vertices),pose:new T.Matrix4()})
  const left=hand(centers[0],sides[0]),right=hand(sides[1],m.vertices[m.pairs[sides[0].id]])
  h.begin(m,left,'Y')
  h.begin(m,right,'Z')
  assert.equal(m.vertices[m.pairs[sides[0].id]].owner,left)
  assert.equal(sides[1].owner,right)
  for(const controller of [left,right]){
    controller.pose.makeTranslation(.2,.2,.2)
    h.move(controller,scene,.125)
    h.end(controller)
  }
  assert.equal(centers[0].p.x,0)
  assert.equal(sides[0].p.x,.5)
  assert.equal(sides[1].p.x,.5)
  assert.equal(h.past.length,3)
  exact(m)
})

test('topology installation clears persistent vertex selection on commit, undo and redo',async()=>{
  const {meshes:[m]}=await load('Cube'),h=new History()
  m.selectedVertices.add(m.vertices[0])
  symmetrize(h,m,'X',1)
  assert.equal(m.selectedVertices.size,0)
  for(const redo of [false,true]){
    m.selectedVertices.add(m.vertices[0])
    h.apply(redo)
    assert.equal(m.selectedVertices.size,0)
  }
})
