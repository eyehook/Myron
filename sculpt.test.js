import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {GLTFLoader} from './public/three/GLTFLoader.js'
import {load,encode,prepare} from './public/files.js'
import {createPrimitive} from './public/primitives.js'
import {History} from './public/edit.js'
import {setSymmetry} from './public/precision.js'
import {SculptStroke,brushes} from './public/sculpt.js'
import {MaskDisplay} from './public/mask.js'

const vec=(...xyz)=>new T.Vector3(...xyz)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-7,a.toArray()+' vs '+b.toArray())
globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}

test('level five Icosphere is closed, connected, outward, smooth and paired, including after GLB sculpt export',async()=>{
  const model=await load('Empty'),w=model.scene
  const mesh=createPrimitive('Icosphere',model,w,vec(),0)
  w.add(mesh.node)
  const {vertices,triangles,edges}=mesh,g=mesh.node.geometry
  assert.equal(vertices.length,10242)
  assert.equal(triangles.length,20480)
  const seen=new Set([vertices[0]])
  for(const v of seen) for(const n of v.neighbors) seen.add(n)
  assert.equal(seen.size,vertices.length)
  for(const adjacent of edges.values()) assert.equal(adjacent.length,2)
  for(const t of triangles) assert.ok(t.normal.dot(t.vs[0].p)>0)
  for(const v of vertices){
    assert.equal(v.fans.length,1)
    near(v.fans[0].n,v.p.clone().normalize())
  }
  assert.ok(g.attributes.uv.array.every(n=>n>=0 && n<=1))
  for(const axis of ['X','Y','Z']){
    setSymmetry(mesh,axis)
    assert.ok(mesh.pairs.every((j,i)=>j>=0 && mesh.pairs[j]===i))
  }
  const top=vertices.find(v=>v.p.y===.5)
  mesh.selectedVertices.add(top)
  const mask=new MaskDisplay(),mat=mesh.node.material
  mask.prepare(mesh)
  mask.attach()
  assert.equal(g.attributes.color.getX(top.slots[0].i),1)
  assert.ok(g.attributes.color.getX(0)<1)
  mask.detach()
  assert.equal(mesh.node.material,mat)
  assert.equal(g.attributes.color,undefined)
  const stroke=new SculptStroke(mesh,{point:top.p.clone()},w,.2,brushes[1],100)
  stroke.update(.01)
  assert.ok(top.p.y>.5)
  assert.equal(stroke.before.size,1)
  const copy=prepare(await new GLTFLoader().parseAsync(await encode(w),'')).meshes[0]
  assert.equal(copy.vertices.length,10242)
  assert.equal(copy.triangles.length,20480)
  assert.equal(copy.frame.geometry.attributes.color,undefined)
  assert.deepEqual(copy.frame.geometry.attributes.uv.array,g.attributes.uv.array)
  assert.ok(copy.vertices.some(v=>v.p.distanceTo(top.p)<1e-7))
})

test('Soft Grab captures physical falloff, returns exactly and ignores new targets under nested transforms',async()=>{
  const {scene,meshes:[m]}=await load('Cube'),w=new T.Group()
  w.add(scene)
  w.scale.setScalar(3)
  w.rotateY(.4)
  scene.scale.set(1,2,3)
  m.node.rotateZ(.3)
  w.updateMatrixWorld()
  const [a,b]=m.vertices,world=m.frame.matrixWorld
  const start=a.p.clone().applyMatrix4(world),hand={point:start.clone()},history=new History()
  const r=2*start.distanceTo(b.p.clone().applyMatrix4(world))
  const original=m.vertices.map(v=>v.p.clone())
  const s=new SculptStroke(m,hand,w,r,brushes[0],50)
  const d=vec(.4,.3,.1)
  hand.point.add(d)
  for(let i=0;i<5;i++) s.update(.01,true)
  for(const [v,f] of [[a,.5],[b,.25]])
    near(v.p.clone().applyMatrix4(world),original[v.id].clone().applyMatrix4(world).addScaledVector(d,f))
  hand.point.copy(start)
  s.update(.01)
  s.finish(history)
  assert.equal(history.past.length,0)
  assert.deepEqual(m.vertices.map(v=>v.p),original)
})

test('continuous strokes enter from empty space, reverse live, clamp stalls and replay one sparse edit',async()=>{
  const {scene,meshes:[m]}=await load('Plane'),hand={point:vec(2,2,2)},h=new History()
  const v=m.vertices.find(v=>v.p.length()===0)
  m.selectedVertices.add(v)
  const s=new SculptStroke(m,hand,scene,.2,brushes[1],100)
  s.update(1)
  assert.equal(s.before.size,0)
  hand.point.setScalar(0)
  s.update(10)
  assert.ok(v.p.z>0 && v.p.z<=.00401)
  const high=v.p.z
  s.update(.01,true)
  assert.ok(v.p.z<high)
  const end=v.p.clone()
  s.finish(h)
  assert.equal(h.past.length,1)
  assert.equal(h.past[0].edits.length,1)
  h.apply()
  near(v.p,vec())
  h.apply(true)
  assert.deepEqual(v.p,end)
  assert.ok(m.selectedVertices.has(v))
})

for(const brush of brushes) test(brush+' respects masks, symmetry ownership, centerline and zero intensity',async()=>{
  const {scene,meshes:[m]}=await load('Plane')
  setSymmetry(m,'X')
  const a=m.vertices.find(v=>v.p.x===.0625 && !v.p.y),b=m.vertices[m.pairs[a.id]]
  const c=m.vertices.find(v=>!v.p.length())
  a.p.z=b.p.z=c.p.z=.1
  m.sync([a,b,c])
  m.selectedVertices.add(a);m.selectedVertices.add(c)
  const hand={point:c.p.clone()}
  for(const strength of [0,100]){
    const s=new SculptStroke(m,hand,scene,.3,brush,strength)
    hand.point.x+=.1
    hand.point.z+=.1
    s.update(.01)
    hand.point.copy(c.p)
    assert.equal(s.before.size,strength?3:0)
    assert.equal(c.p.x,0)
    near(a.p,vec(-b.p.x,b.p.y,b.p.z))
    if(brush==='Smooth' && strength) assert.ok(a.p.z<.1)
  }
})

test('Inflate uses the model normal under nested nonuniform scale independent of magnification',async()=>{
  for(const zoom of [.5,4]){
    const {scene,meshes:[m]}=await load('Plane'),w=new T.Group()
    w.add(scene)
    w.scale.setScalar(zoom)
    w.rotateZ(.4)
    scene.scale.set(2,3,.5)
    m.node.rotateY(Math.PI/4)
    w.updateMatrixWorld()
    const v=m.vertices.find(v=>!v.p.length())
    const stroke=new SculptStroke(m,{point:vec()},w,.01,brushes[1],100)
    stroke.update(.01)
    const model=new T.Matrix4().multiplyMatrices(scene.matrix,m.node.matrix)
    near(v.p.clone().applyMatrix4(model),vec(.5,0,2).setLength(.0012))
  }
})

test('stationary continuous strokes agree at 72, 90 and 120 Hz',async()=>{
  for(const brush of brushes.slice(1)){
    const results=[]
    for(const hz of [72,90,120]){
      const {scene,meshes:[m]}=await load('Plane')
      const v=m.vertices.find(v=>!v.p.length())
      v.p.z=.03
      m.sync([v])
      m.selectedVertices.add(v)
      const stroke=new SculptStroke(m,{point:v.p.clone()},scene,.2,brush,50)
      for(let i=0;i<hz;i++) stroke.update(1/hz)
      results.push(v.p.z)
    }
    assert.ok(Math.max(...results)-Math.min(...results)<.0002)
  }
})

test('Smooth reads one pre-step neighborhood, including protected vertices',async()=>{
  const {scene,meshes:[m]}=await load('Plane')
  const a=m.vertices.find(v=>!v.p.length()),b=[...a.neighbors][0]
  a.p.z=.12
  b.p.z=-.05
  m.selectedVertices.add(a)
  m.selectedVertices.add(b)
  const expected=[a,b].map(v=>{
    const mean=vec()
    for(const n of v.neighbors) mean.add(n.p)
    const t=v.p.length()
    return v.p.clone().lerp(mean.divideScalar(v.neighbors.size),1-Math.exp(-.14*(1-3*t*t+2*t*t*t)))
  })
  const stroke=new SculptStroke(m,{point:vec()},scene,1,brushes[2],100)
  stroke.update(.01)
  near(a.p,expected[0])
  near(b.p,expected[1])
  assert.equal(stroke.before.size,2)
})
