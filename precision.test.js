import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {History,query} from './public/edit.js'
import {load} from './public/files.js'
import {primitives,createPrimitive,addPrimitive} from './public/primitives.js'
import {setSymmetry,constraints,pairTolerance} from './public/precision.js'
import {guides} from './public/guides.js'

const vec=(...v)=>new T.Vector3(...v)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-8,a.toArray()+' vs '+b.toArray())
const hand=(...vertices)=>({pose:new T.Matrix4(),inside:new Set(vertices)})
function fixture(type='Cube'){
  const w=new T.Group(),scene=new T.Group()
  w.add(scene)
  const mesh=createPrimitive(type,{scene},w,vec(),0)
  scene.add(mesh.node)
  w.updateMatrixWorld(true)
  return {mesh,scene,w,node:mesh.node,h:new History()}
}
const mate=(mesh,v)=>mesh.vertices[mesh.pairs[v.id]]
function reflect(d,axis='x'){
  const result=d.clone()
  result[axis]*=-1
  return result
}
test('all primitives pair bidirectionally without altering positions or topology',()=>{
  for(const type of Object.keys(primitives)){
    const {mesh}=fixture(type)
    const original=mesh.vertices.map(v=>v.p.clone())
    assert.equal(mesh.symmetry,'Off')
    for(const axis of ['X','Y','Z']){
      setSymmetry(mesh,axis)
      for(const v of mesh.vertices){
        assert.ok(v.p.equals(original[v.id]))
        const p=mate(mesh,v)
        if(!p){
          assert.ok(axis==='Y' && ['Cone','Pyramid'].includes(type))
          continue
        }
        assert.equal(mate(mesh,p),v)
        near(p.p,reflect(v.p,axis.toLowerCase()))
      }
    }
    setSymmetry(mesh,'Off')
    assert.equal(mesh.pairs,null)
  }
})

test('imported topology, nearest matches, ties, center tolerance and explicit rebuilding',async()=>{
  const {meshes:[mesh]}=await load('Cube')
  setSymmetry(mesh,'X')
  assert.ok(mesh.pairs.every(id=>id>=0))
  const [a,b,c,d,e,f,g,k]=mesh.vertices
  a.p.set(1,0,0)
  b.p.set(-1,pairTolerance*.8,0)
  c.p.set(-1,pairTolerance*.2,0)
  d.p.copy(c.p)
  e.p.set(1,0,0)
  f.p.set(pairTolerance*.9,4,0)
  g.p.set(1,5,0)
  k.p.set(-1,5+pairTolerance*2,0)
  setSymmetry(mesh,'Off')
  setSymmetry(mesh,'X')
  assert.equal(mate(mesh,a),c)
  assert.equal(mate(mesh,e),d)
  assert.equal(mate(mesh,f),f)
  for(const v of [b,g,k]) assert.equal(mate(mesh,v),undefined)
  assert.equal(f.p.x,pairTolerance*.9)
  c.p.y=12
  setSymmetry(mesh,'X')
  assert.equal(mate(mesh,a),c)
  setSymmetry(mesh,'Off')
  setSymmetry(mesh,'X')
  assert.equal(mate(mesh,a),d)
})

test('mirrored hover, overlap priority, independent hand ownership and recorded undo',()=>{
  const {mesh,w,h}=fixture(),[a]=mesh.vertices
  setSymmetry(mesh,'X')
  const b=mate(mesh,a),c=mesh.vertices.find(v=>v!==a&&v!==b),d=mate(mesh,c)
  const left=hand(),right=hand(b,c),mirrored=new Set()
  query(mesh,a.p,.02,left.inside,undefined,mirrored)
  assert.deepEqual([...mirrored],[b])
  const start=a.p.clone(),other=b.p.clone(),pairs=mesh.pairs
  h.begin(mesh,left)
  assert.equal(left.grab.group,false)
  assert.equal(b.owner,left)
  h.begin(mesh,right)
  assert.equal(right.grab.rows.length,2)
  assert.equal(d.owner,right)
  left.pose.makeTranslation(.16,.1,0)
  h.move(left,w,.1)
  near(a.p,start.clone().add(vec(.2,.1,0)))
  near(b.p,other.clone().add(vec(-.2,.1,0)))
  h.end(left)
  h.end(right)
  assert.equal(h.past.length,1)
  assert.equal(h.past[0].edits.length,2)
  assert.ok(mesh.vertices.every(v=>!v.owner))
  h.apply()
  assert.equal(mesh.pairs,pairs)
  near(a.p,start)
  const both=hand(a,b)
  both.pose.setPosition(b.p)
  h.begin(mesh,both)
  assert.ok(both.grab.group)
  assert.equal(both.grab.primaries[0].id,b.id)
  both.pose.setPosition(a.p)
  h.move(both,w,0)
  h.end(both)
  near(b.p,start)
  near(a.p,other)
  setSymmetry(mesh,'Y')
  h.apply()
  near(a.p,start)
  h.apply(true)
  near(a.p,other)
})

test('Free rotation reflects displacements and preserves small pairing differences',()=>{
  const {mesh,w,h}=fixture(),[a]=mesh.vertices
  setSymmetry(mesh,'X')
  const b=mate(mesh,a)
  b.p.z+=pairTolerance/2
  const before=a.p.clone(),mirror=b.p.clone()
  const c=hand(a)
  h.begin(mesh,c)
  c.pose.makeRotationY(.4)
  h.move(c,w,0)
  near(a.p,before.clone().applyMatrix4(c.pose))
  near(b.p.clone().sub(mirror),reflect(a.p.clone().sub(before)))
  const first=b.p.clone()
  for(let i=0;i<50;i++) h.move(c,w,0)
  near(b.p,first)
  h.end(c)
})

test('model constraints on single, group and object translation preserve off-grid components',()=>{
  for(const mode of constraints) for(const step of [0,.1]) for(const kind of ['single','group','object']){
    const {mesh,w,scene,node,h}=fixture()
    w.position.set(3,4,5)
    w.rotation.y=.7
    w.scale.setScalar(2.3)
    scene.rotation.z=.5
    scene.scale.set(2,3,.8)
    node.position.set(.013,.037,.019)
    node.rotation.x=.31
    w.updateMatrixWorld(true)
    const worldPoint=v=>w.worldToLocal(node.localToWorld(v.clone()))
    const [a,b]=mesh.vertices
    const point=()=>worldPoint(kind==='object'?vec():a.p)
    const initial=point(),second=worldPoint(b.p)
    const intended=vec(.167,-.318,.221),move=intended.clone().multiplyScalar(2.3).applyQuaternion(w.quaternion)
    const expected=initial.clone()
    for(const axis of ['x','y','z']) if(mode==='Free'||mode.includes(axis.toUpperCase())){
      if(!step) expected[axis]+=intended[axis]
      else if(kind==='single') expected[axis]=Math.round((initial[axis]+intended[axis])/step)*step
      else expected[axis]+=Math.round(intended[axis]/step)*step
    }
    if(kind==='object'){
      const c={position:vec()}
      h.beginGrip(mesh,mode)
      h.grip.move(c,null,w,step)
      c.position.copy(move)
      h.grip.move(c,null,w,step)
      h.endGrip()
    }else{
      const c=kind==='single'?hand(a):hand(a,b)
      h.begin(mesh,c,mode)
      if(mode!=='Free') c.pose.makeRotationX(1)
      c.pose.setPosition(move)
      h.move(c,w,step)
      h.end(c)
    }
    near(point(),expected)
    if(kind==='group') near(worldPoint(b.p).sub(second),expected.clone().sub(initial))
    h.apply()
    near(point(),initial)
    h.apply(true)
    near(point(),expected)
  }
})

test('rotated and nonuniform parents restrict both sides to a common subspace',()=>{
  for(const axis of ['X','Y','Z']) for(const mode of constraints) for(const step of [0,.1]){
    const {mesh,w,scene,node,h}=fixture()
    scene.rotation.set(.2,.31,.73)
    scene.scale.set(3,.6,1.7)
    node.rotation.set(.48,-.2,.15)
    node.scale.set(1.1,.75,1.37)
    w.rotation.set(-.3,.51,0)
    w.scale.setScalar(.25)
    w.updateMatrixWorld(true)
    setSymmetry(mesh,axis)
    const [a]=mesh.vertices,b=mate(mesh,a),first=a.p.clone(),second=b.p.clone()
    const c=hand(a)
    h.begin(mesh,c,mode)
    c.pose.makeTranslation(.13,.18,.29)
    h.move(c,w,step)
    h.end(c)
    const d=a.p.clone().sub(first),other=b.p.clone().sub(second)
    near(other,reflect(d,axis.toLowerCase()))
    if(mode.length===1){
      assert.equal(h.past.length,0)
      near(d,vec())
    }else assert.ok(d.length()>.001)
    const linear=new T.Matrix3().setFromMatrix4(scene.matrix.clone().multiply(node.matrix))
    if(mode!=='Free') for(const v of [d,other]){
      v.applyMatrix3(linear)
      for(const key of ['X','Y','Z']) if(!mode.includes(key)) assert.ok(Math.abs(v[key.toLowerCase()])<1e-8)
    }
  }
})

test('centerline and pairs share translation on a plane, unpaired rows can still move',()=>{
  const {mesh,w,h}=fixture('Pyramid')
  const apex=mesh.vertices.find(v=>v.p.y>0)
  apex.p.x=pairTolerance/2
  const [a]=mesh.vertices
  setSymmetry(mesh,'X')
  const c=hand(apex,a),first=a.p.clone()
  h.begin(mesh,c,'XY')
  h.move(c,w,0)
  assert.equal(apex.p.x,pairTolerance/2)
  c.pose.makeTranslation(.2,.24,.2)
  h.move(c,w,.1)
  near(apex.p,vec(0,.7,0))
  near(a.p.clone().sub(first),vec(0,.2,0))
  h.end(c)
  h.apply()
  assert.equal(apex.p.x,pairTolerance/2)
  setSymmetry(mesh,'Y')
  const free=hand(apex)
  h.begin(mesh,free,'Z')
  free.pose.makeTranslation(.3,.4,.5)
  h.move(free,w,0)
  near(apex.p,vec(pairTolerance/2,.5,.5))
  h.end(free)
})

test('guide transforms track bounds without moving the local origin or modifying content',()=>{
  const {mesh,w,scene,node}=fixture()
  const display=guides(w),root=w.children.at(-1),[local,move]=root.children
  const [fill,x,y,z]=move.children
  w.rotation.y=.65
  scene.rotation.x=.3
  node.rotation.y=.2
  node.position.set(.5,-.5,2)
  node.scale.set(1,2,3)
  w.updateMatrixWorld(true)
  setSymmetry(mesh,'Y')
  display.update(mesh,'XZ')
  assert.ok(local.visible && move.visible && fill.visible && x.visible && z.visible && !y.visible)
  assert.equal(x.children.length,3)
  assert.equal(scene.children.length,1)
  near(local.localToWorld(vec()),node.localToWorld(vec()))
  near(x.getWorldDirection(vec()),vec(0,0,1).applyQuaternion(x.quaternion).applyQuaternion(w.quaternion))
  const plane=local.children[0]
  const width=plane.scale.x,origin=local.localToWorld(vec())
  mesh.vertices[0].p.x=3
  mesh.sync([mesh.vertices[0]])
  display.update(mesh,'XZ')
  near(local.localToWorld(vec()),origin)
  assert.ok(plane.scale.x>width)
  near(move.position,node.geometry.boundingBox.clone().applyMatrix4(local.matrix).getCenter(vec()))
  node.position.x+=.8
  w.updateMatrixWorld(true)
  display.update(mesh,'X')
  near(local.localToWorld(vec()),node.localToWorld(vec()))
  assert.ok(!fill.visible && !z.visible)
  display.update(null,'X')
  assert.ok(!root.visible)
  display.update(mesh,'Free')
  assert.ok(local.visible && !move.visible)
  setSymmetry(mesh,'Off')
  display.update(mesh,'Free')
  assert.ok(!root.visible)
  display.dispose()
  assert.equal(w.children.length,1)
})

test('creation undo retains per-object symmetry, pairings and previous selection',async()=>{
  const model=await load('Cube'),w=new T.Group(),history=new History()
  w.add(model.scene)
  const previous=model.meshes[0]
  const app={model,history,mesh:previous,refreshMeshes(active){this.mesh=active}}
  setSymmetry(previous,'X')
  const pairs=previous.pairs
  addPrimitive(app,'Torus',w,vec(),0)
  const created=app.mesh
  assert.equal(created.symmetry,'Off')
  setSymmetry(created,'Z')
  const torusPairs=created.pairs
  history.apply()
  assert.equal(app.mesh,previous)
  assert.equal(app.mesh.pairs,pairs)
  history.apply(true)
  assert.equal(app.mesh,created)
  assert.equal(app.mesh.pairs,torusPairs)
})

test('aligned locked axes preserve off-grid coordinates on both sides, scale rebases',()=>{
  const {mesh,w,node,h}=fixture()
  node.position.set(.03,.047,.021)
  w.updateMatrixWorld(true)
  setSymmetry(mesh,'X')
  const [a]=mesh.vertices,b=mate(mesh,a),first=a.p.clone(),second=b.p.clone()
  const c=hand(a)
  h.begin(mesh,c,'X')
  c.pose.makeRotationZ(1).setPosition(.13,.3,.3)
  h.move(c,w,.1)
  const dx=Math.round((first.x+.03+.13)*10)/10-first.x-.03
  near(a.p,first.clone().add(vec(dx,0,0)))
  near(b.p,second.clone().add(vec(-dx,0,0)))
  h.end(c)
  const l={position:vec()},r={position:vec(1)}
  h.beginGrip(mesh,'Y')
  const move=other=>h.grip.move(l,other,w,0)
  move(null)
  l.position.set(1,1,1)
  move(null)
  near(node.position,vec(.03,1.047,.021))
  move(r)
  r.position.set(1,-1,-1)
  move(r)
  near(node.scale,vec(2,2,2))
  const pos=node.position.clone()
  move(null)
  l.position.add(vec(1,2,3))
  move(null)
  near(node.position,pos.add(vec(0,2,0)))
  h.endGrip()
})

test('group rotation mirrors once per pair and handles a stable tie',()=>{
  const {mesh,w,h}=fixture()
  setSymmetry(mesh,'X')
  const [a]=mesh.vertices,b=mate(mesh,a)
  const d=mesh.vertices.find(v=>v!==a&&v.p.x===a.p.x),e=mate(mesh,d)
  const start=mesh.vertices.map(v=>v.p.clone())
  const c=hand(b,a,d)
  h.begin(mesh,c)
  assert.equal(c.grab.primaries.length,2)
  assert.equal(c.grab.primaries[0].id,a.id)
  c.pose.makeRotationY(.42)
  h.move(c,w,0)
  for(const [primary,other] of [[a,b],[d,e]]){
    near(primary.p,start[primary.id].clone().applyMatrix4(c.pose))
    near(other.p,reflect(primary.p))
  }
  h.end(c)
  assert.equal(h.past[0].edits.length,4)
})
