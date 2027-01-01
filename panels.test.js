import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {PanelManager,panelLayoutKey} from './public/panels.js'
import {controls,available,radialItems} from './public/input.js'
import {History} from './public/edit.js'
import {load,encode} from './public/files.js'
import {settings,workspace,reset,manipulate} from './public/view.js'
import {constraints} from './public/precision.js'
import {Alignment} from './public/alignment.js'

globalThis.document={createElement:()=>({getContext:()=>({
  setTransform(){},fillRect(){},strokeRect(){},save(){},restore(){},scale(){},
  strokeText(){},fillText(){},beginPath(){},roundRect(){},arc(){},fill(){},stroke(){}
})})}
const mat=()=>new T.Matrix4()
const v=(...a)=>new T.Vector3(...a)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-7,a.toArray()+' vs '+b.toArray())
const same=(a,b)=>a.elements.forEach((x,i)=>assert.ok(Math.abs(x-b.elements[i])<1e-8))
const pin=radialItems.find(i=>i.label==='Transform').children[0].children.at(-1)

async function fixture(t){
  const prior={...settings}
  settings.snap=false
  settings.constraint='Free'
  const model=await load('Cube'),mesh=model.meshes[0],history=new History()
  workspace.add(model.scene)
  workspace.updateMatrixWorld(true)
  const settingsPanel={object:new T.Group(),removePointer(){},tick(){},updatePointer(){return {}}}
  const scene=new T.Scene()
  const app={model,history,scene,selection:[mesh],get mesh(){return this.selection.at(-1)},
    setSelection(next){this.selection=next},activate(){assert.fail('world selection leaked')},reset(){},menu:{panel:settingsPanel,ui:{setValue(){assert.fail('radius leaked')}}}}
  let end
  const tick=controls(app,{addEventListener(id,cb){end=cb},getReferenceSpace(){},getCamera:()=>new T.Camera()})
  const [l,r]=['left','right'].map(handedness=>({handedness,gripSpace:mat(),targetRaySpace:mat(),
    gamepad:{axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const pose=m=>m&&({transform:{matrix:m.elements}})
  const head=mat().setPosition(0,.238,.6)
  const frame={session:{inputSources:[l,r],visibilityState:'visible'},getPose:pose,getViewerPose:()=>pose(head)}
  const step=()=>{
    workspace.updateMatrixWorld(true)
    const hands=tick(frame,.01)
    workspace.updateMatrixWorld(true)
    return hands
  }
  const button=(hand,i,on)=>{hand.gamepad.buttons[i].pressed=on;return step()}
  const click=hand=>{button(hand,0,true);button(hand,0,false)}
  const up=()=>{l.gripSpace.makeRotationZ(Math.PI/2);step()}
  const down=()=>{l.gripSpace.identity();step()}
  const choose=(i,n)=>{
    const angle=Math.PI*2*i/n
    r.targetRaySpace.identity().setPosition(i<0?0:.115*Math.sin(angle),.238+(i<0?0:.115*Math.cos(angle)),.25)
    step()
    click(r)
  }
  function open(){
    down();up();choose(3,8);choose(0,3);choose(7,8)
    assert.ok(!scene.children[0].visible)
    down()
    return app.panels.opened.get('constraint')
  }
  const panel=open()
  assert.ok(panel)
  function point(hand,control,z=.04){
    const p=typeof control==='string'?panel.controls.find(c=>c.label===control):control
    hand.targetRaySpace.identity().setPosition(v(p.x,p.y,z).applyMatrix4(panel.object.matrix).add(v(0,0,.065)))
    return step()
  }
  t.after(()=>{
    app.panels.dispose()
    manipulate()
    workspace.remove(model.scene)
    workspace.visible=true
    workspace.position.setScalar(0)
    workspace.quaternion.identity()
    workspace.scale.setScalar(1)
    workspace.updateMatrixWorld(true)
    Object.assign(settings,prior)
  })
  return {app,mesh,history,panel,l,r,click,step,point,button,up,down,choose,open,end,head}
}

test('Pin, all option clicks, shared state, independent pointers, hysteresis and close',async t=>{
  const {app,history,panel,l,r,step,point,click,open,button}=await fixture(t)
  assert.equal(settings.constraint,'Free')
  assert.equal(pin.action,'pinConstraint')
  assert.equal(available(app,pin),false)
  assert.equal(app.panels.opened.size,1)
  assert.equal(panel.object.parent,app.scene)
  const [left,right]=point(l,'X')
  assert.ok(left.cone.visible && !left.ball.visible && right.ball.visible)
  const version=panel.object.material.map.version
  step();step()
  assert.equal(panel.object.material.map.version,version)
  const {depth,hysteresis}=panel.config
  point(l,'X',depth+hysteresis/2)
  assert.ok(left.cone.visible)
  point(l,'X',depth+2*hysteresis)
  assert.ok(left.ball.visible && !left.cone.visible)
  point(l,'X',depth+hysteresis/2)
  assert.ok(left.ball.visible)
  for(const [i,id] of constraints.entries()){
    const hand=i%2?r:l
    point(hand,id)
    click(hand)
    assert.equal(settings.constraint,id)
    assert.deepEqual(panel.controls.filter(c=>c.selected).map(c=>c.value),[id])
  }
  point(l,'Z')
  button(l,0,true)
  point(l,'Y')
  assert.equal(settings.constraint,'Z')
  point(l,'Y',.3)
  assert.ok(left.cone.visible)
  button(l,0,false)
  assert.ok(left.ball.visible)
  point(r,panel.close)
  button(r,0,true)
  assert.ok(!panel.object.parent && available(app,pin))
  step()
  button(r,0,false)
  assert.equal(settings.constraint,'Z')
  assert.equal(open(),panel)
  assert.equal(history.past.length,0)
})

test('panel consumes blank clicks, grip, thumbstick and shortcuts without joining the other hand',async t=>{
  const {app,mesh,history:h,panel,l,r,step,point,button,click}=await fixture(t)
  h.past.push({replay(){assert.fail('undo leaked')}})
  h.future.push({replay(){assert.fail('redo leaked')}})
  const blank={x:0,y:panel.controls[1].y-panel.config.rowHeight/2-panel.config.gap/2}
  point(r,blank)
  click(r)
  r.gamepad.axes[3]=1
  button(r,5,true);button(r,4,true);button(r,1,true)
  assert.ok(!h.locked)
  l.targetRaySpace.setPosition(-.5,0,.3)
  button(l,1,true)
  l.targetRaySpace.makeRotationY(.5).setPosition(-.2,0,.3)
  step()
  assert.ok(Math.abs(mesh.node.rotation.y-.5)<1e-7)
  assert.ok(!h.grip.b)
  button(r,1,false);button(r,4,false);button(r,5,false)
  point(r,'Z')
  click(r)
  assert.equal(h.grip.mode,'Free')
  assert.equal(settings.constraint,'Z')
  button(l,1,false)
  point(l,'X')
  button(l,4,true);button(l,4,false);button(l,5,true);button(l,5,false)
  assert.equal(app.selection.length,1)
  assert.equal(h.past.length,2)
})

test('title placement preserves offset, locks controls, tracks rotation, releases safely and restores pose',async t=>{
  const {app,panel,l,r,head,step,point,button,click,open,up,down}=await fixture(t)
  const title={x:-.04,y:panel.titleY}
  point(l,title)
  const original=panel.object.matrix.clone(),ray=l.targetRaySpace.clone()
  button(l,1,true)
  same(original,panel.object.matrix)
  up()
  assert.ok(!app.scene.children[0].visible)
  down()
  point(r,title)
  button(r,1,true)
  const change=mat().makeRotationY(.65).setPosition(.1,.2,.1)
  l.targetRaySpace.premultiply(change)
  step()
  const moved=original.clone().premultiply(change)
  same(panel.object.matrix,moved)
  point(r,'Y')
  click(r)
  assert.equal(settings.constraint,'Free')
  button(r,1,false)
  l.targetRaySpace=null
  step()
  assert.equal(panel.mover,null)
  same(panel.object.matrix,moved)
  l.targetRaySpace=ray
  step()
  assert.ok(!app.history.locked)
  button(l,1,false)
  point(r,'XY')
  click(r)
  assert.equal(settings.constraint,'XY')
  point(r,panel.close);click(r)
  assert.equal(open(),panel)
  same(panel.object.matrix,moved)
  head.setPosition(1,2,3)
  reset(app.model.scene,head)
  step()
  same(panel.object.matrix,moved)
  assert.equal(app.history.past.length,0)
})

test('world grips, vertex grabs and selection drags crossing the volume retain their owners',async t=>{
  const {app,mesh,history:h,l,r,button,point,step}=await fixture(t)
  const [left,right]=step()
  button(l,1,true)
  point(l,'Y')
  assert.ok(left.ball.visible && h.grip.a===left)
  button(l,1,false)
  step()
  assert.ok(left.cone.visible)
  h.apply()
  r.targetRaySpace.setPosition(mesh.vertices[0].p.clone().add(v(0,0,.065)))
  button(r,0,true)
  assert.ok(right.grab)
  point(r,'X')
  assert.ok(right.ball.visible && right.grab)
  button(r,0,false)
  h.apply()
  r.targetRaySpace.setPosition(2,2,2)
  button(r,0,true)
  point(r,'Z')
  assert.ok(h.box && right.ball.visible)
  app.cancelBox()
  button(r,0,false)
  assert.equal(settings.constraint,'Free')
})

test('modal precedence, constraint synchronization, alignment lockout, tracking loss and session cleanup',async t=>{
  const {app,history:h,mesh,panel,l,r,point,click,button,step,up,down,choose,end}=await fixture(t)
  point(l,'X')
  up()
  assert.ok(app.scene.children[0].visible && panel.object.parent)
  choose(3,8);choose(0,3);choose(2,7)
  assert.equal(settings.constraint,'Y')
  assert.ok(panel.controls.find(c=>c.value==='Y').selected)
  down()
  const other=(await load('Cube')).meshes[0]
  app.model.scene.add(other.node)
  app.model.meshes.push(other)
  app.selection=[mesh,other]
  h.alignment=new Alignment(app.selection,'X',workspace)
  point(r,'X')
  assert.ok(!panel.controls[1].enabled)
  click(r)
  button(r,5,true);button(r,5,false)
  assert.ok(h.alignment && !h.alignment.grab)
  assert.equal(settings.constraint,'Y')
  app.finishAlignment()
  step()
  point(r,'X')
  button(r,0,true)
  assert.ok(app.panels.active)
  r.targetRaySpace=null
  step()
  assert.ok(!app.panels.active)
  r.targetRaySpace=mat()
  point(r,'Z')
  button(r,0,false)
  assert.equal(settings.constraint,'X')
  end()
  assert.equal(app.panels.opened.size,0)
  assert.equal(app.panels.owners.size,0)
  assert.equal(panel.object.parent,null)
})

test('overlapping panels choose nearest surface, retain ownership and release resources once',()=>{
  const scene=new T.Scene(),manager=new PanelManager(scene)
  const spec={id:'one',title:'One',rows:[[{label:'Go'}]],activate(){}}
  const one=manager.open(spec,mat()),two=manager.open({...spec,id:'two'},mat())
  assert.equal(manager.open(spec,mat()),one)
  const point=one.object.localToWorld(v(0,0,.05))
  assert.equal(manager.nearest(point),one)
  two.object.translateZ(.025)
  two.sync()
  assert.equal(manager.nearest(point),two)
  assert.equal(manager.nearest(point,one),one)
  let count=0
  one.object.material.map.addEventListener('dispose',()=>count++)
  manager.close(one)
  assert.equal(manager.open(spec,mat()),one)
  manager.dispose()
  assert.equal(count,1)
  assert.equal(scene.children.length,0)
})

test('workspace and GLB exclude the panel, and view motion creates no history',async t=>{
  const {app,history:h,panel,l,point,button,step}=await fixture(t)
  const original=panel.object.matrix.clone()
  app.selection=[]
  button(l,1,true)
  point(l,'Y')
  step()
  button(l,1,false)
  assert.ok(!h.locked && !h.past.length)
  same(panel.object.matrix,original)
  globalThis.FileReader=class{
    async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  const data=await encode(app.model.scene)
  const json=JSON.parse(new TextDecoder().decode(new Uint8Array(data,20,new DataView(data).getUint32(12,true))))
  assert.equal(json.nodes.length,2)
  assert.equal(json.meshes.length,1)
})

test('a panel title grab survives the other controller finishing box selection and alignment',async t=>{
  const {app,history:h,mesh,panel,l,r,point,button,step}=await fixture(t)
  point(l,{x:0,y:panel.titleY})
  button(l,1,true)
  const owner=panel.mover
  r.targetRaySpace.setPosition(2,2,2)
  button(r,0,true)
  assert.ok(h.box)
  r.targetRaySpace.setPosition(0,0,.065)
  step()
  button(r,0,false)
  step()
  assert.equal(panel.mover,owner)
  const other=(await load('Cube')).meshes[0]
  app.model.scene.add(other.node)
  h.alignment=new Alignment([mesh,other],'X',workspace)
  app.finishAlignment()
  const original=panel.object.position.clone()
  l.targetRaySpace.elements[12]+=.1
  step()
  assert.equal(panel.mover,owner)
  near(panel.object.position,original.add(v(.1,0,0)))
  button(l,1,false)
  assert.equal(panel.mover,null)
})

test('Settings takes priority over floating controls and waits for release on exit',async t=>{
  const {app,l,r,point,button,up,down,choose,step,panel}=await fixture(t)
  point(l,'Z')
  up()
  choose(7,8)
  assert.ok(app.menu.panel.object.visible)
  assert.ok(panel.object.parent)
  down()
  point(r,'XY')
  button(r,0,true)
  assert.equal(settings.constraint,'Free')
  app.menu.close()
  step()
  assert.equal(settings.constraint,'Free')
  button(r,0,false)
  step()
  button(r,0,true)
  assert.equal(settings.constraint,'XY')
})

test('Tools shares radial and panel choices, updates both brushes and locks during painting',async t=>{
  const {app,mesh,history,panel,l,r,step,button,click,up,down,choose}=await fixture(t)
  assert.equal(settings.tool,'Vertex Transform')
  up();choose(4,8);choose(1,4)
  assert.equal(settings.tool,'Vertex Select')
  choose(3,4);down()
  const tools=app.panels.opened.get('tools')
  assert.equal(app.panels.opened.size,2)
  assert.ok(!tools.object.position.equals(panel.object.position))
  const item=radialItems.find(i=>i.label==='Tools').children.at(-1)
  assert.equal(available(app,item),false)
  assert.deepEqual(tools.controls.slice(1).map(item=>item.label),['Vertex Transform','Vertex Select'])
  assert.ok(tools.controls[2].selected)
  const touch=control=>{
    r.targetRaySpace.setPosition(v(control.x,control.y,.03).applyMatrix4(tools.object.matrix).add(v(0,0,.065)))
    step();click(r)
  }
  touch(tools.controls[1])
  assert.equal(settings.tool,'Vertex Transform')
  assert.ok(step().every(h=>!h.brush.visible))
  up();choose(4,8);choose(1,3);down()
  assert.ok(tools.controls[2].selected)
  assert.ok(step().every(h=>h.brush.visible))
  l.targetRaySpace.setPosition(mesh.vertices[0].p.clone().add(v(0,0,.065)))
  step();button(l,0,true)
  assert.ok(history.stroke)
  touch(tools.controls[1])
  assert.equal(settings.tool,'Vertex Select')
  button(l,0,false)
  touch(tools.controls[1])
  assert.equal(settings.tool,'Vertex Transform')
  assert.equal(mesh.selectedVertices.size,1)
  button(l,0,true)
  assert.ok(history.active)
  touch(tools.controls[2])
  assert.equal(settings.tool,'Vertex Transform')
  button(l,0,false)
  touch(tools.close)
  assert.ok(available(app,item))
  assert.equal(app.panels.opened.size,1)
  assert.equal(history.past.length,0)
})

test('back, edge, button and blank grips keep the panel offset without activating controls',async t=>{
  const {history,panel,l,point,button,click}=await fixture(t)
  const control=panel.controls.find(c=>c.label==='Y')
  assert.ok(panel.body.geometry.parameters.depth>0)
  assert.equal(panel.body.material.transparent,false)
  assert.equal(panel.body.material.map,null)
  point(l,control,-.02)
  click(l)
  assert.equal(settings.constraint,'Free')
  for(const [location,z] of [[control,-.02],[control,.02],[{x:.132,y:0},0],[{x:0,y:control.y+.026},.01]]){
    const [hand]=point(l,location,z)
    const start=panel.object.matrix.clone()
    button(l,1,true)
    assert.equal(panel.mover,hand)
    same(panel.object.matrix,start)
    button(l,0,true)
    l.targetRaySpace.elements[12]+=.04
    button(l,0,false)
    assert.ok(Math.abs(panel.object.position.x-start.elements[12]-.04)<1e-7)
    button(l,1,false)
    assert.equal(panel.mover,null)
    assert.equal(settings.constraint,'Free')
    assert.ok(!history.locked)
  }
})

test('Mesh Vertices commits with either tool, dismisses until palm reset and requires fresh input',async t=>{
  const {mesh,history,l,r,step,button,up,down,choose}=await fixture(t)
  settings.tool='Vertex Select'
  settings.snap=true
  settings.constraint='Z'
  const aim=i=>{
    l.targetRaySpace.setPosition(mesh.vertices[i].p.clone().add(v(0,0,.065)))
    step()
  }
  aim(0);button(l,0,true);aim(1);button(l,0,false)
  assert.equal(mesh.selectedVertices.size,2)
  down();up();choose(2,8);choose(2,3)
  r.targetRaySpace.setPosition(0,.353,.25)
  step();button(r,0,true)
  assert.equal(history.past.length,1)
  assert.equal(mesh.vertices.length,7)
  assert.equal(mesh.selectedVertices.size,1)
  assert.equal(settings.tool,'Vertex Select')
  assert.equal(settings.constraint,'Z')
  assert.ok(settings.snap)
  const [,right]=step()
  assert.ok(right.group.visible && !right.ready)
  assert.ok(!history.locked)
  button(r,0,false)
  assert.ok(step()[1].group.visible)
  down();up();choose(4,8);choose(0,4);down()
  assert.equal(settings.tool,'Vertex Transform')
  up();choose(2,8);choose(2,3);choose(0,1)
  assert.equal(history.past.length,2)
  assert.equal(mesh.vertices.length,6)
  assert.equal(mesh.selectedVertices.size,0)
  assert.ok(step()[1].group.visible)
  assert.equal(settings.tool,'Vertex Transform')
})

function storageFixture(t){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const storage={raw:null,writes:0,
    getItem(key){if(key==='myron.panelLayout.v1') return this.legacy??null;assert.equal(key,panelLayoutKey);return this.raw},
    setItem(key,value){assert.equal(key,panelLayoutKey);this.raw=value;this.writes++}}
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage})
  t.after(()=>{
    if(previous) Object.defineProperty(globalThis,'localStorage',previous)
    else delete globalThis.localStorage
  })
  return storage
}

test('XR reload restores both poses, preserves closed placement and writes only at gesture boundaries',async t=>{
  const storage=storageFixture(t)
  const {app,panel,l,r,button,step,up,down,choose,end}=await fixture(t)
  down();up();choose(4,8);choose(3,4);down()
  const tools=app.panels.opened.get('tools')
  assert.equal(storage.writes,2)
  for(const [i,p] of [panel,tools].entries()){
    const hand=i?r:l
    const target=v(0,0,.02).applyMatrix4(p.object.matrix).add(v(0,0,.065))
    hand.targetRaySpace.identity().setPosition(target)
    step();button(hand,1,true)
    assert.ok(p.mover)
    for(let j=0;j<5;j++){
      hand.targetRaySpace.premultiply(mat().makeRotationZ(.06).setPosition(.01,.02,-.01))
      step()
    }
    assert.equal(storage.writes,2+i)
    button(hand,1,false)
    assert.equal(storage.writes,3+i)
  }
  const poses=[panel,tools].map(p=>p.object.matrix.clone())
  for(const row of JSON.parse(storage.raw))
    assert.deepEqual(Object.keys(row).sort(),['id','open','orientation','position'])
  end()
  assert.equal(storage.writes,4)
  step()
  assert.equal(app.panels.opened.size,2)
  const originalHead=mat().setPosition(0,.238,.6)
  const newHead=mat().makeRotationY(Math.PI).setPosition(4,5,6)
  const expected=poses.map(p=>newHead.clone().multiply(originalHead.clone().invert()).multiply(p))
  function reload(){
    const next={scene:new T.Scene(),model:app.model,history:new History(),selection:[],menu:app.menu,reset(){}}
    const tick=controls(next,{addEventListener(){},getReferenceSpace(){return {}}})
    const frame={session:{inputSources:[],visibilityState:'visible'},getViewerPose:()=>null}
    tick(frame,.01)
    assert.equal(next.panels.opened.size,0)
    const tilted=newHead.clone().multiply(mat().makeRotationX(.5)).multiply(mat().makeRotationZ(.2))
    frame.getViewerPose=()=>({transform:{matrix:tilted.elements}})
    tick(frame,.01)
    frame.getViewerPose=()=>({transform:{matrix:originalHead.elements}})
    tick(frame,.01)
    assert.equal(next.panels.owners.size,0)
    for(const p of next.panels.opened.values()){
      assert.equal(p.mover,null)
      assert.ok(!p.controls.some(item=>item.hot))
    }
    t.after(()=>next.panels.dispose())
    return next.panels
  }
  workspace.scale.setScalar(5)
  const second=reload()
  same(second.opened.get('constraint').object.matrix,expected[0])
  same(second.opened.get('tools').object.matrix,expected[1])
  assert.equal(storage.writes,4)
  second.close(second.opened.get('tools'))
  second.dispose()
  assert.equal(storage.writes,5)
  const third=reload()
  assert.deepEqual([...third.opened.keys()],['constraint'])
  same(third.open(tools.spec,mat()).object.matrix,expected[1])
  assert.equal(storage.writes,6)
})

test('invalid entries and unavailable storage leave default placement and session caching usable',t=>{
  const storage=storageFixture(t)
  const spec={id:'future',title:'Future',rows:[]}
  const good={id:spec.id,open:true,position:[1,2,3],orientation:[0,0,0,1]}
  for(const raw of [null,'{','{}',...[
    {orientation:[0,0,0,0]},{orientation:[0,0,1]},{orientation:[0,0,0,8]},
    {position:[1,null,2]},{position:[1,2,1e100]},{open:1},{id:'unknown'}
  ].map(overrides=>JSON.stringify([{...good,...overrides}]))]){
    storage.raw=raw
    const manager=new PanelManager(new T.Scene())
    manager.restore([spec])
    assert.equal(manager.cache.size,0)
    const panel=manager.open(spec,mat())
    near(panel.object.position,v(.29,-.19,-.48))
    manager.dispose()
  }
  storage.raw=JSON.stringify([null,{...good,id:'unknown'},good])
  const manager=new PanelManager(new T.Scene())
  manager.restore([spec])
  assert.equal(manager.cache.size,1)
  near(manager.opened.get(spec.id).object.position,v(1,2,3))
  manager.dispose()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked')}})
  const blocked=new PanelManager(new T.Scene())
  blocked.restore([spec])
  const first=blocked.open(spec,mat())
  blocked.endSession()
  blocked.restore([spec])
  assert.equal(blocked.opened.get(spec.id),first)
  blocked.close(first)
  blocked.dispose()
})

test('legacy room poses reset once and cached panels follow a different XR entry frame',t=>{
  const storage=storageFixture(t)
  const specs=['tools','constraint'].map((id,i)=>({id,title:id,rows:[],config:{side:i?.29:-.29}}))
  storage.legacy=JSON.stringify(specs.map(({id},i)=>({id,open:i===0,position:[9,9,9],orientation:[0,1,0,0]})))
  const manager=new PanelManager(new T.Scene())
  const head=mat().makeRotationY(.9).setPosition(2,1.7,-3)
  manager.restore(specs,head)
  const tools=manager.opened.get('tools')
  assert.equal(manager.opened.size,1)
  near(tools.object.position,v(-.29,-.19,-.48).applyMatrix4(head))
  assert.equal(storage.writes,1)
  const relative=head.clone().invert().multiply(tools.object.matrix)
  manager.endSession()
  const next=mat().makeRotationY(-1.2).setPosition(-1,1.4,2)
  manager.restore(specs,next)
  same(tools.object.matrix,next.clone().multiply(relative))
  near(manager.open(specs[1],next).object.position,v(.29,-.19,-.48).applyMatrix4(next))
  manager.dispose()
})

test('XR triangle commands preserve the tool, selection and dismissal guards across hole repair',async t=>{
  const {mesh,history,up,down,choose,step}=await fixture(t)
  const face=mesh.triangles[0]
  mesh.selectedVertices=new Set(face.vs)
  settings.tool='Vertex Select'
  function action(i,n){
    down();up();choose(2,8);choose(3,4);choose(i,n)
    assert.ok(step()[1].group.visible)
    assert.equal(mesh.selectedVertices.size,3)
    assert.ok(!history.locked)
  }
  action(0,2) // Delete
  assert.equal(mesh.triangles.length,11)
  assert.equal(settings.tool,'Vertex Select')
  action(0,1) // Create
  assert.equal(mesh.triangles.length,12)
  assert.ok(mesh.triangles.at(-1).normal.equals(face.normal))
  settings.tool='Vertex Transform'
  action(1,2) // Flip Normals
  assert.ok(mesh.triangles.at(-1).normal.dot(face.normal)<0)
  assert.equal(settings.tool,'Vertex Transform')
  assert.equal(history.past.length,3)
})

test('Sculpt pin shares radio state, captures intensity drag and locks strokes through tracking loss',async t=>{
  const {app,mesh,history,l,r,click,step,button,up,down,choose}=await fixture(t)
  up();choose(4,8);choose(2,4);choose(3,4);down()
  const panel=app.panels.opened.get('sculpt')
  assert.ok(panel)
  assert.equal(available(app,radialItems[4].children[2].children.at(-1)),false)
  const touch=(i,x=0)=>{
    r.targetRaySpace.identity().setPosition(v(x,panel.controls[i].y,.03).applyMatrix4(panel.object.matrix).add(v(0,0,.065)))
    step()
  }
  touch(4);button(r,0,true)
  assert.equal(settings.intensity,50)
  touch(4,.12);button(r,0,false)
  assert.equal(settings.intensity,100)
  touch(1);click(r)
  assert.equal(settings.tool,'Soft Grab')
  assert.ok(panel.controls[1].selected)
  const a=mesh.vertices[0],p=a.p.clone()
  l.targetRaySpace.identity().setPosition(p.clone().add(v(0,0,.065)))
  step();button(l,0,true)
  assert.equal(history.stroke.hand.side,'left')
  touch(2);click(r)
  touch(4,-.12);click(r)
  assert.equal(settings.intensity,100)
  assert.equal(settings.tool,'Soft Grab')
  l.targetRaySpace.setPosition(p.clone().add(v(.1,0,.065)))
  step()
  near(a.p,p.clone().add(v(.1,0,0)))
  r.targetRaySpace.identity()
  step();button(r,0,true)
  assert.equal(history.stroke.hand.side,'left')
  const ray=l.targetRaySpace
  l.targetRaySpace=null
  step()
  assert.equal(history.past.length,1)
  l.targetRaySpace=ray
  step()
  assert.ok(!history.locked)
  button(l,0,false);button(r,0,false)
  button(r,0,true)
  assert.equal(history.stroke.hand.side,'right')
  button(r,0,false)
  assert.equal(history.past.length,1)
})
