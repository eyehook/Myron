import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {addPrimitive,createPrimitive} from './public/primitives.js'
import {History} from './public/edit.js'
import {load} from './public/files.js'

const vec=(...args)=>new T.Vector3(...args)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-6)
const counts={Cube:[8,12],Sphere:[86,168],Cone:[14,24],Cylinder:[26,48],Pyramid:[5,6],Torus:[128,256]}
for(const [type,[vertices,faces]] of Object.entries(counts)){
  test(type+' has closed oriented topology and editable UV splits',async()=>{
    const mesh=createPrimitive(type,await load('Empty'))
    const g=mesh.node.geometry
    assert.equal(mesh.vertices.length,vertices)
    assert.equal(mesh.triangles.length,faces)
    assert.equal(g.attributes.position.count,mesh.vertices.reduce((n,v)=>n+v.slots.length,0))
    near(g.boundingBox.getCenter(vec()),vec())
    for(const [key,pair] of mesh.edges){
      assert.equal(pair.length,2)
      const [a,b]=key.split('|').map(Number)
      const orientation=({vs})=>vs[(vs.indexOf(mesh.vertices[a])+1)%3]===mesh.vertices[b]
      assert.notEqual(orientation(pair[0]),orientation(pair[1]))
    }
    for(const t of mesh.triangles){
      assert.ok(t.normal.lengthSq()>1e-10)
      for(const v of t.vs){
        const fan=v.fans.find(f=>f.faces.has(t))
        assert.ok(fan.n.dot(t.normal)>0)
      }
    }
    if(type==='Sphere') assert.equal(mesh.vertices.filter(v=>v.slots.length===12).length,2)
    if(type==='Cone') assert.equal(mesh.vertices.find(v=>v.p.y>0).slots.length,12)
    const uv=g.attributes.uv.array.slice()
    for(const v of mesh.vertices){
      v.p.add(vec(.2,-.1,.3))
      mesh.sync([v])
      for(const slot of v.slots) near(vec().fromBufferAttribute(g.attributes.position,slot.i),v.p)
    }
    assert.deepEqual(g.attributes.uv.array,uv)
  })
}

test('placement, mixed history, identity, previous selection and discarded redo resources',async()=>{
  const model=await load('Cube'),original=model.meshes[0],w=new T.Group(),history=new History()
  const app={model,mesh:original,history,refreshMeshes(active){this.mesh=active}}
  w.add(model.scene)
  w.position.set(5,3,2)
  w.rotation.z=.7
  w.scale.setScalar(2.5)
  addPrimitive(app,'Cube')
  const created=app.mesh,node=created.node,v=created.vertices[0],start=v.p.clone()
  assert.equal(node.name,'Cube.001')
  near(node.position,vec())
  near(node.getWorldPosition(vec()),w.position)
  assert.equal(node.quaternion.w,1)
  const a={position:vec()},b={position:vec(1)}
  history.beginGrip(created)
  history.grip.move(a,null,w,0)
  a.position.x=.5
  history.grip.move(a,null,w,0)
  history.endGrip()
  const moved=node.position.clone()
  history.beginGrip(created)
  history.grip.move(a,b,w,0)
  b.position.x=1.5
  history.grip.move(a,b,w,0)
  history.endGrip()
  const hand={inside:new Set([v]),pose:new T.Matrix4()}
  history.begin(created,hand)
  hand.pose.makeTranslation(.2,.1,.1)
  history.move(hand,w,0)
  history.end(hand)
  const edited=v.p.clone()
  assert.equal(history.past.length,4)
  for(let i=0;i<4;i++) history.apply()
  assert.equal(app.mesh,original)
  assert.equal(node.parent,null)
  history.apply(true)
  assert.equal(app.mesh,created)
  assert.equal(app.mesh.vertices[0],v)
  near(v.p,start)
  near(node.position,vec())
  near(node.getWorldPosition(vec()),w.position)
  near(node.scale,vec(1,1,1))
  for(let i=0;i<3;i++) history.apply(true)
  near(node.position,moved)
  near(node.scale,vec(2,2,2))
  near(v.p,edited)
  for(let i=0;i<4;i++) history.apply()
  let disposed=0
  for(const resource of [node.geometry,node.material]) resource.addEventListener('dispose',()=>disposed++)
  addPrimitive(app,'Pyramid')
  near(app.mesh.node.position,vec())
  assert.equal(disposed,2)
  assert.equal(history.future.length,0)
  assert.equal(model.meshes.length,2)
})
