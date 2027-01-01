import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from './public/three/three.module.min.js'
import {RadialMenu} from './public/radial.js'
import {testMenu} from './public/radial-demo.js'
import {available,controls,radialItems} from './public/input.js'
import {History} from './public/edit.js'
import {load} from './public/files.js'
import {workspace,settings} from './public/view.js'

// Only the canvas paint calls need a stand-in for Node.
globalThis.document={createElement:()=>({getContext:()=>({strokeText(){},fillText(){},beginPath(){},roundRect(){},arc(){},fill(){},stroke(){}})})}
const mat=()=>new T.Matrix4()
const vec=(...args)=>new T.Vector3(...args)
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-7)
function fixture(options={}){
  const scene=new T.Scene(),actions=[]
  const menu=new RadialMenu(scene,testMenu,id=>actions.push(id),options)
  const head=mat().setPosition(0,.238,1)
  const anchor=mat().makeRotationZ(Math.PI/2),ray=mat()
  const main={rayPose:ray,pressed:false},off={gripPose:anchor}
  const hands={[menu.config.offHand]:off,[menu.config.mainHand]:main}
  const step=(pressed=false,now=100)=>{
    main.pressed=pressed
    return menu.update(head,hands,true,now)
  }
  function aim(i){
    const p=menu.ring.localToWorld(menu.slots[i].ball.position.clone())
    ray.setPosition(p.sub(menu.forward.clone().multiplyScalar(.4)))
  }
  function click(i){
    aim(i)
    step()
    step(true)
  }
  return {scene,menu,head,off,anchor,main,ray,step,aim,click,actions}
}

test('palm thresholds, wrist pivot, head-facing tilt and flat selector',()=>{
  const {menu,anchor,head,step,ray}=fixture({ringRadius:.16,clearance:.1,pointerDirection:[1,0,0]})
  const tilt=angle=>anchor.makeRotationZ(T.MathUtils.degToRad(90-angle)).setPosition(1,1,1)
  tilt(45)
  assert.equal(step(),false)
  tilt(25)
  head.makeRotationX(1).setPosition(3,2,1)
  ray.makeRotationZ(Math.PI/2)
  assert.equal(step(),true)
  const normal=menu.ring.getWorldDirection(vec())
  const expected=vec(0,menu.ring.position.dot(normal)/normal.y,0)
  near(menu.tip,expected)
  assert.equal(menu.pointer.geometry.type,'CircleGeometry')
  near(menu.pointer.getWorldPosition(vec()),menu.tip)
  near(menu.pointer.getWorldScale(vec()),vec(.006,.006,.006))
  function checkFacing(){
    for(const {ball,label} of menu.slots){
      near(label.getWorldDirection(vec()),menu.ring.getWorldDirection(vec()))
      near(label.getWorldPosition(vec()),ball.getWorldPosition(vec()))
      assert.ok(menu.pointer.renderOrder>label.renderOrder)
    }
    near(menu.ring.localToWorld(vec(0,-.16,0)),vec(1,1.133,1))
    near(menu.ring.getWorldDirection(vec()),vec().setFromMatrixPosition(head).sub(menu.ring.position).normalize())
  }
  checkFacing()
  const top=menu.ring.localToWorld(menu.slots[0].ball.position.clone())
  assert.ok(top.x<1)
  tilt(45)
  head.setPosition(1,2,1)
  assert.equal(step(),true)
  checkFacing()
  head.setPosition(1,1.293,2)
  step()
  checkFacing()
  near(menu.ring.getWorldDirection(vec()),vec(0,0,1))
  tilt(69)
  assert.equal(step(),true)
  tilt(71)
  assert.equal(step(),false)
  assert.ok(!menu.pointer.visible)
})

test('buttons and labels stay flat on the panel at both lateral extremes, including Back',()=>{
  const {menu,anchor,head,step,click}=fixture()
  step()
  click(0)
  head.makeRotationZ(.3).setPosition(0,.45,.15)
  for(const x of [-.7,.7]){
    anchor.setPosition(x,0,0)
    step()
    for(const {ball,label} of menu.slots){
      const center=ball.getWorldPosition(vec())
      near(label.getWorldPosition(vec()),center)
      assert.equal(ball.geometry.type,'CircleGeometry')
      for(const mesh of [ball,label,menu.pointer]){
        assert.equal(mesh.parent,menu.ring)
        assert.equal(mesh.position.z,0)
        assert.ok(mesh.quaternion.equals(new T.Quaternion()))
      }
    }
  }
})

test('fresh presses, nested Back, action flashes, tracking loss and repeated use',()=>{
  const {menu,main,step,aim,click,actions,ray,scene}=fixture()
  ray.setPosition(0,.353,.125)
  step(true)
  assert.equal(menu.count,4)
  assert.equal(menu.stack.length,1)
  assert.equal(menu.hover,menu.slots[0])
  click(0)
  assert.equal(menu.stack.length,2)
  step(true)
  assert.equal(menu.stack.length,2)
  click(0)
  assert.equal(menu.count,3)
  assert.equal(menu.stack.length,3)
  aim(1)
  step(true)
  assert.deepEqual(actions,[])
  click(1)
  assert.equal(menu.slots[1].ball.material,menu.colors.active)
  step(true,500)
  assert.equal(menu.slots[1].ball.material,menu.colors.hover)
  assert.deepEqual(actions,['test.a1b'])
  click(2)
  assert.equal(menu.stack.length,2)
  click(3)
  assert.equal(menu.stack.length,1)
  ray.setPosition(1,1,1)
  step()
  step(true)
  aim(2)
  step(true)
  assert.deepEqual(actions,['test.a1b'])
  click(2)
  click(1)
  click(0)
  assert.deepEqual(actions,['test.a1b','test.c','test.b1'])
  step(false)
  main.rayPose=null
  assert.equal(step(true),true)
  assert.equal(menu.stack.length,2)
  assert.equal(menu.hover,null)
  assert.equal(menu.pointer.visible,false)
  main.rayPose=ray
  step(true)
  assert.equal(menu.pointer.visible,true)
  assert.equal(menu.stack.length,2)
  assert.equal(actions.length,3)
  click(0)
  assert.equal(actions.length,4)
  const labels=menu.labels.size,slot=menu.slots[0]
  for(let i=0;i<100;i++){
    menu.close()
    step()
    click(0)
    click(0)
    click(2)
    click(3)
  }
  assert.equal(menu.labels.size,labels)
  assert.equal(menu.slots[0],slot)
  let disposed=0
  for(const m of menu.labels.values()) m.map.addEventListener('dispose',()=>disposed++)
  menu.dispose()
  assert.equal(disposed,labels)
  assert.equal(scene.children.length,0)
})

test('alternate definition, reversed roles, adaptive spacing and stable overlap ties',()=>{
  const {menu,step,actions,click}=fixture({mainHand:'left',offHand:'right'})
  step()
  menu.setItems(Array.from({length:16},(_,i)=>({label:String(i),action:i})))
  assert.equal(menu.open,false)
  step()
  assert.ok(menu.radius>.18)
  click(12)
  assert.deepEqual(actions,[12])
  menu.localTip.setScalar(0)
  menu.slots[0].ball.position.set(.01,0,0)
  menu.slots[1].ball.position.set(-.01,0,0)
  assert.equal(menu.hit(),menu.slots[0])
  menu.slots[1].ball.position.x=0
  assert.equal(menu.hit(),menu.slots[1])
})

test('XR modal routing preserves selection, blocks shortcuts and waits for release',async()=>{
  const model=await load('Cube'),mesh=model.meshes[0],history=new History()
  const panel={object:new T.Group(),removePointer(){},tick(){},updatePointer(){return {}}}
  panel.object.visible=false
  const app={model,mesh,history,scene:new T.Scene(),reset(){},activate(){assert.fail('selection leaked')},
    menu:{panel,ui:{setValue(){assert.fail('shortcut leaked')}}}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){},getCamera:()=>new T.Camera()})
  const sources=['left','right'].map(handedness=>({handedness,gripSpace:mat(),targetRaySpace:mat().setPosition(3,0,0),
    gamepad:{axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const [left,right]=sources
  const pose=m=>({transform:{matrix:m.elements}})
  const head=mat()
  const frame={session:{inputSources:sources,visibilityState:'visible'},getViewerPose:()=>pose(head),getPose:m=>m&&pose(m)}
  const step=()=>tick(frame,.01)
  const up=()=>left.gripSpace.makeRotationZ(Math.PI/2)
  const down=()=>left.gripSpace.identity()
  const {buttons,axes}=right.gamepad
  const start=workspace.matrix.clone()
  step()
  buttons[1].pressed=true
  step()
  up()
  assert.ok(step()[1].group.visible)
  buttons[1].pressed=false
  step()
  assert.ok(!step()[1].group.visible)
  axes[3]=1
  for(const i of [0,1,4,5]) buttons[i].pressed=true
  step()
  down()
  assert.ok(step()[1].group.visible)
  step()
  assert.ok(!history.locked)
  assert.ok(!panel.object.visible)
  for(const b of buttons) b.pressed=false
  step()
  axes[3]=0
  step()
  assert.equal(app.mesh,mesh)
  assert.equal(history.past.length,0)
  assert.ok(workspace.matrix.equals(start))
  app.activate=i=>{assert.equal(i,-1);app.mesh=undefined}
  buttons[5].pressed=true
  step()
  assert.equal(app.mesh,undefined)
  assert.ok(!panel.object.visible)
  buttons[5].pressed=false
  up()
  assert.ok(!step()[1].group.visible)
  right.targetRaySpace=null
  assert.ok(!step()[0].group.visible)
  sources.pop()
  assert.ok(!step()[0].group.visible)
  sources.push(right)
  assert.ok(!step()[0].group.visible)
  down()
  right.targetRaySpace=mat().setPosition(3,0,0)
  step()
  buttons[1].pressed=true
  step()
  assert.ok(history.locked)
})

test('external toggles change cached graphics and dismiss requires palm reset',()=>{
  let enabled=false
  const requests=[]
  const {menu,step,click,anchor}=fixture({
    getToggle:()=>enabled,
    onToggle:(id,value)=>requests.push([id,value])
  })
  menu.setItems([{label:'Lights',toggle:'light'}])
  step()
  const slot=menu.slots[0],off=slot.label.material
  click(0)
  step(true)
  assert.deepEqual(requests,[['light',true]])
  assert.equal(slot.label.material,off)
  enabled=true
  step()
  assert.notEqual(slot.label.material,off)
  click(0)
  assert.deepEqual(requests[1],['light',false])
  menu.dismiss()
  assert.equal(menu.stack.length,0)
  assert.equal(menu.hover,null)
  assert.equal(step(),false)
  anchor.identity()
  step()
  enabled=false
  anchor.makeRotationZ(Math.PI/2)
  assert.ok(step())
  assert.equal(slot.label.material,off)
  assert.equal(menu.labels.size,2)
})

test('XR Add, Snap, Settings route through existing model, controls and history',async t=>{
  assert.deepEqual(radialItems.map(i=>i.label),['Add','Object','Mesh','Transform','Tools','Snap','View','Settings'])
  assert.deepEqual(radialItems[0].children.map(i=>i.label),['Cube','Sphere','Cone','Pyramid','Torus','Icosphere'])
  const model=await load('Empty'),history=new History()
  workspace.add(model.scene)
  const previous={...settings}
  settings.snap=false
  t.after(()=>{workspace.remove(model.scene);workspace.visible=true;Object.assign(settings,previous)})
  const panel={object:new T.Group(),removePointer(){},tick(){},updatePointer(){return {}}}
  panel.object.visible=false
  const writes=[]
  const ui={setValue(id,value){writes.push([id,value]);settings[id]=value}}
  let resets=0
  const app={model,history,scene:new T.Scene(),reset(){resets++},menu:{panel,ui},
    refreshMeshes(mesh){this.mesh=mesh},activate(){assert.fail('trigger leaked')}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){},getCamera:()=>new T.Camera()})
  const sources=['left','right'].map(handedness=>({handedness,gripSpace:mat(),targetRaySpace:mat(),
    gamepad:{axes:[],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const [left,right]=sources,buttons=right.gamepad.buttons
  const pose=m=>({transform:{matrix:m.elements}})
  const frame={session:{inputSources:sources,visibilityState:'visible'},getPose:pose,
    getViewerPose:()=>pose(mat().setPosition(0,.238,.6))}
  function step(pressed=false){
    buttons[0].pressed=pressed
    return tick(frame,.01)[1]
  }
  function click(x,y){
    right.targetRaySpace.setPosition(x,y,.125)
    step()
    step(true)
  }
  const up=()=>left.gripSpace.makeRotationZ(Math.PI/2)
  up()
  click(.1,.295) // Transform without selection
  click(0,.353) // Constraint
  click(.09,.31)
  assert.equal(settings.constraint,'X')
  click(0,.238)
  click(0,.238)
  click(0,.123) // Snap
  assert.equal(settings.snap,true)
  assert.equal(step(true).group.visible,false)
  assert.equal(settings.snap,true)
  click(-.1,.18) // View
  for(const [id,x,y] of [['grid',0,.353],['wire',.1094,.2735],['markers',.0676,.145],['cull',-.0676,.145]]){
    const before=settings[id]
    click(x,y)
    assert.deepEqual(writes.at(-1),[id,!before])
    assert.equal(settings[id],!before)
    assert.equal(settings.snap,true)
    assert.ok(!step(true).group.visible)
    ui.setValue(id,before)
    step()
    click(x,y)
    assert.equal(settings[id],!before)
    click(x,y)
  }
  click(-.1094,.2735) // Reset Workspace
  assert.equal(resets,2) // initial viewer pose and the action
  assert.ok(step(true).group.visible)
  assert.equal(history.past.length,0)
  left.gripSpace.identity()
  step()
  up()
  click(0,.353)
  click(0,.238) // Back
  click(0,.353)
  click(.012,.353) // tip inside Cube, off center
  app.selection=[app.mesh]
  assert.equal(app.mesh.node.name,'Cube')
  near(app.mesh.node.position,vec(0,.4,0))
  assert.ok(step(true).group.visible)
  assert.ok(!history.locked)
  assert.equal(history.past.length,1)
  step()
  buttons[4].pressed=true
  step()
  assert.equal(settings.snap,true)
  buttons[4].pressed=false
  left.gripSpace.identity()
  step()
  up()
  click(.115,.238) // Mesh
  click(0,.353) // Symmetry
  click(.115,.238)
  assert.equal(app.mesh.symmetry,'X')
  assert.ok(app.mesh.pairs.every(i=>i>=0))
  assert.equal(settings.constraint,'X')
  click(0,.238)
  click(0,.123) // Symmetrize
  right.targetRaySpace.setPosition(0,.353,.125)
  step()
  assert.equal(app.symmetrizePreview.label,'+X to -X')
  right.targetRaySpace.setPosition(.1,.295,.125)
  step()
  assert.equal(app.symmetrizePreview.label,'-X to +X')
  frame.session.inputSources=[right]
  step()
  assert.equal(app.symmetrizePreview,null)
  frame.session.inputSources=sources
  step()
  step()
  assert.equal(app.symmetrizePreview.label,'-X to +X')
  click(0,.238) // Back
  assert.equal(app.symmetrizePreview,null)
  assert.equal(history.past.length,1)
  click(0,.123)
  click(.1,.18) // +Y to -Y
  assert.equal(app.symmetrizePreview,null)
  assert.equal(app.mesh.symmetry,'Y')
  assert.equal(app.mesh.triangles.length,28)
  assert.equal(history.past.length,2)
  assert.ok(step(true).group.visible)
  assert.ok(step().group.visible)
  history.apply()
  assert.equal(app.mesh.symmetry,'X')
  left.gripSpace.identity()
  step()
  up()
  click(-.081,.319)
  assert.ok(panel.object.visible)
  step()
  buttons[5].pressed=true
  step()
  buttons[5].pressed=false
  assert.ok(panel.object.visible)
  panel.updatePointer=(side,point,direction,pressed)=>{
    if(pressed) app.menu.close()
    return {}
  }
  step(true)
  assert.ok(!panel.object.visible)
  assert.equal(step(true).ready,false)
  assert.ok(step().group.visible)
  assert.equal(history.past.length,1)
  history.apply()
  assert.equal(model.meshes.length,0)
  assert.equal(app.mesh,undefined)
  assert.equal(settings.constraint,'X')
})

test('radial radio groups use host state, ignore repeats and filter by context',()=>{
  let value='Free',selected=false
  const changes=[]
  const {menu,step,click}=fixture({
    available:item=>available({mesh:selected},item),
    getToggle:()=>false,
    getOption:()=>value,
    onOption:(group,next)=>{changes.push([group,next]);value=next}
  })
  menu.setItems(radialItems)
  step()
  assert.equal(menu.count,6)
  click(1)
  assert.equal(menu.slots[0].item.label,'Constraint')
  click(0)
  assert.equal(menu.count,9)
  const [free,x,y]=menu.slots
  assert.equal(free.label.material,free.on)
  click(0)
  assert.deepEqual(changes,[])
  click(1)
  step(true)
  assert.deepEqual(changes,[['constraint','X']])
  assert.equal(x.label.material,x.on)
  assert.equal(free.label.material,free.off)
  value='Y'
  step()
  assert.equal(y.label.material,y.on)
  assert.equal(x.label.material,x.off)
  click(8)
  menu.close()
  selected=true
  step()
  assert.equal(menu.count,8)
  click(1)
  assert.deepEqual(menu.slots.slice(0,2).map(s=>s.item.label),['Duplicate','Delete'])
  click(2)
  click(2)
  assert.equal(menu.slots[0].item.label,'Symmetry')
  click(0)
  assert.equal(menu.count,5)
  click(3)
  assert.deepEqual(changes.at(-1),['symmetry','Z'])
})

test('missing anchor or headset freezes the open ring until full tracking resumes',()=>{
  const {menu,step,click,head,anchor,off,main}=fixture()
  step()
  click(0)
  const position=menu.ring.position.clone(),rotation=menu.ring.quaternion.clone()
  off.gripPose=null
  head.setPosition(2,1,1)
  assert.ok(step())
  off.gripPose=anchor.setPosition(.3,0,0)
  assert.ok(menu.update(null,{left:off,right:main}))
  near(menu.ring.position,position)
  assert.ok(menu.ring.quaternion.equals(rotation))
  assert.equal(menu.stack.length,2)
  assert.ok(step())
  assert.ok(menu.ring.position.distanceTo(position)>.1)
  anchor.identity()
  assert.equal(step(),false)
  assert.equal(menu.stack.length,0)
})

test('occluded anchor keeps live pointer, navigation and fresh presses at the frozen ring',()=>{
  const {menu,off,anchor,head,step,click,aim,actions}=fixture()
  off.gripPose=null
  assert.equal(step(),false)
  off.gripPose=anchor
  step()
  const position=menu.ring.position.clone(),rotation=menu.ring.quaternion.clone()
  aim(0)
  step()
  off.gripPose=null
  head.setPosition(.3,.5,1)
  step(true)
  assert.ok(menu.pointer.visible)
  assert.equal(menu.stack.length,2)
  aim(1)
  step(true)
  assert.equal(menu.hover,menu.slots[1])
  assert.deepEqual(actions,[])
  click(1)
  assert.deepEqual(actions,['test.a2'])
  near(menu.tip,menu.ring.localToWorld(menu.slots[1].ball.position.clone()))
  click(3)
  assert.equal(menu.stack.length,1)
  near(menu.ring.position,position)
  assert.ok(menu.ring.quaternion.equals(rotation))
})

test('XR Object and Transform actions dismiss and suppress menu and held triggers without changing global settings',async t=>{
  const model=await load('Cube'),history=new History(),initial=model.meshes[0]
  const prior={snap:settings.snap,constraint:settings.constraint}
  settings.snap=true
  settings.constraint='XZ'
  t.after(()=>Object.assign(settings,prior))
  initial.node.position.set(.013,.62,.057)
  model.scene.updateMatrixWorld(true)
  const app={scene:new T.Scene(),model,mesh:initial,history,reset(){},
    menu:{panel:{removePointer(){}},ui:{}},refreshMeshes(m){this.mesh=m},
    activate(){assert.fail('trigger leaked')}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,gripSpace:mat(),targetRaySpace:mat(),
    gamepad:{axes:[],buttons:[{pressed:false}]}}))
  const [left,right]=sources
  const pose=m=>({transform:{matrix:m.elements}})
  const frame={session:{inputSources:sources,visibilityState:'visible'},getPose:pose,
    getViewerPose:()=>pose(mat().setPosition(0,.238,.6))}
  function step(pressed){
    right.gamepad.buttons[0].pressed=pressed
    return tick(frame,.01)[1]
  }
  function action(category,index,count){
    left.gripSpace.identity()
    step(false)
    left.gripSpace.makeRotationZ(Math.PI/2)
    const root=2*Math.PI*category/8
    right.targetRaySpace.setPosition(.115*Math.sin(root),.238+.115*Math.cos(root),.125)
    step(false)
    assert.ok(!step(true).group.visible)
    const angle=2*Math.PI*index/count
    right.targetRaySpace.setPosition(.115*Math.sin(angle),.238+.115*Math.cos(angle),.125)
    step(false)
    assert.ok(step(true).group.visible)
    assert.ok(step(true).group.visible)
    assert.ok(!history.locked)
    assert.ok(step(false).group.visible)
  }
  action(1,0,2)
  const copy=app.mesh
  assert.notEqual(copy,initial)
  near(copy.node.position,initial.node.position)
  action(3,2,3)
  near(copy.node.position,vec())
  assert.equal(copy.symmetry,'Off')
  history.apply()
  action(3,1,3)
  near(copy.node.position,vec())
  near(copy.vertices[0].p,initial.vertices[0].p.clone().add(initial.node.position))
  action(1,1,2)
  assert.equal(app.mesh,undefined)
  assert.equal(model.meshes.length,1)
  assert.equal(history.past.length,3)
  assert.equal(settings.constraint,'XZ')
  assert.equal(settings.snap,true)
})

test('selector follows wrist rotation on a tilted ring even during anchor occlusion',()=>{
  const {menu,step,head,off,ray,actions}=fixture()
  head.setPosition(.4,.7,.6)
  step()
  const normal=menu.ring.getWorldDirection(vec())
  const origin=menu.ring.position.clone().addScaledVector(normal,.55)
  for(const i of [0,2]){
    const target=menu.ring.localToWorld(menu.slots[i].ball.position.clone())
    ray.lookAt(origin,target,vec(0,1,0)).setPosition(origin)
    step()
    near(menu.pointer.getWorldPosition(vec()),target)
    near(menu.tip,target)
    assert.equal(menu.hover,menu.slots[i])
    off.gripPose=null
  }
  step(true)
  assert.deepEqual(actions,['test.c'])
})

test('parallel and backward rays clear the selector and cannot activate a stale hit',()=>{
  const {menu,step,aim,ray,actions}=fixture()
  step()
  aim(2)
  step()
  assert.equal(menu.hover,menu.slots[2])
  const origin=vec().setFromMatrixPosition(ray)
  for(const angle of [Math.PI/2,Math.PI]){
    ray.makeRotationY(angle).setPosition(origin)
    step(true)
    assert.equal(menu.pointer.visible,false)
    assert.equal(menu.hover,null)
    step()
  }
  assert.deepEqual(actions,[])
})

test('selector circle center stays in the plane defined by button centers at both edges',()=>{
  const {menu,head,step,ray}=fixture()
  head.setPosition(.45,.65,.8)
  step()
  const centers=menu.slots.slice(0,menu.count).map(s=>s.ball.getWorldPosition(vec()))
  const plane=new T.Plane().setFromCoplanarPoints(...centers)
  const origin=vec(.25,.25,1.2)
  for(const side of [-1,1]){
    const target=menu.ring.localToWorld(vec(side*menu.radius,0,0))
    ray.lookAt(origin,target,vec(0,1,0)).setPosition(origin)
    step()
    assert.ok(menu.pointer.visible)
    near(menu.pointer.getWorldPosition(vec()),target)
    assert.ok(Math.abs(plane.distanceToPoint(menu.pointer.getWorldPosition(vec())))<1e-7)
  }
})

test('generic root center action, noninteractive title and nested Back coexist',()=>{
  const {menu,step,click,actions,ray}=fixture()
  menu.setItems([{label:'More',children:[{label:'One',action:1}]}],{
    title:'Tools',titleColor:0x88ccff,center:{label:'Done',action:'done'}
  })
  step()
  assert.equal(menu.title.material.color.getHex(),0x88ccff)
  ray.setPosition(menu.ring.localToWorld(menu.title.position.clone()).add(vec(0,0,.3)))
  step();step(true)
  assert.equal(menu.hover,null)
  click(0)
  assert.equal(menu.slots[1].item,null)
  click(1)
  assert.equal(menu.slots[1].item.label,'Done')
  near(menu.slots[1].ball.position,vec())
  click(1)
  step(true)
  assert.deepEqual(actions,['done'])
  menu.setItems(testMenu)
  assert.equal(menu.title,null)
})

test('hover notifications use stable item identities and clear on replacement and dismissal',()=>{
  const events=[]
  const {menu,step,aim}=fixture({onHover:item=>events.push(item)})
  const items=[{label:'Same',action:'first'},{label:'Same',action:'second'}]
  menu.setItems(items)
  step()
  aim(0);step();step()
  aim(1);step()
  menu.setItems(items)
  assert.deepEqual(events,[items[0],items[1],null])
  step()
  assert.equal(events.at(-1),items[1])
  menu.dismiss()
  assert.equal(events.at(-1),null)
})

test('XR Group and Ungroup dismiss, guard held triggers and keep the group atomic',async t=>{
  const model=await load('Cube'),a=model.meshes[0],b=(await load('Cube')).meshes[0]
  b.node.position.x=3
  model.scene.add(b.node)
  model.meshes.push(b)
  workspace.add(model.scene)
  workspace.updateMatrixWorld(true)
  t.after(()=>workspace.remove(model.scene))
  const app={scene:new T.Scene(),model,selection:[a,b],history:new History(),reset(){},
    get mesh(){return this.selection.at(-1)},
    refreshMeshes(value){this.selection=[value].flat()},
    activate(i,toggle){
      const m=model.meshes[i]
      if(toggle && this.selection.includes(m)) this.selection=[]
      else this.selection=[m]
    },menu:{panel:{removePointer(){}},ui:{}}}
  const tick=controls(app,{addEventListener(){},getReferenceSpace(){}})
  const sources=['left','right'].map(handedness=>({handedness,gripSpace:mat(),targetRaySpace:mat(),
    gamepad:{axes:[],buttons:Array.from({length:6},()=>({pressed:false}))}}))
  const [l,r]=sources
  const pose=m=>({transform:{matrix:m.elements}})
  const frame={session:{inputSources:sources,visibilityState:'visible'},getPose:pose,
    getViewerPose:()=>pose(mat().setPosition(0,.238,.6))}
  function step(pressed=false){
    r.gamepad.buttons[0].pressed=pressed
    return tick(frame,.01)[1]
  }
  function click(i,n){
    const angle=2*Math.PI*i/n
    r.targetRaySpace.setPosition(.115*Math.sin(angle),.238+.115*Math.cos(angle),.2)
    step();step(true);step(true);step()
  }
  function action(i,n){
    l.gripSpace.identity()
    step()
    l.gripSpace.makeRotationZ(Math.PI/2)
    click(1,7)
    click(i,n)
    assert.ok(step().group.visible)
    assert.ok(!app.history.locked)
    l.gripSpace.identity()
    step()
  }
  action(2,3)
  const g=app.mesh
  assert.ok(g.isGroup)
  r.targetRaySpace.setPosition(.5,.5,.565)
  assert.ok(!step(true).grab)
  assert.equal(app.mesh,g)
  step()
  r.gamepad.buttons[4].pressed=true
  step(true)
  assert.equal(app.selection.length,0)
  r.gamepad.buttons[4].pressed=false
  step()
  r.targetRaySpace.setPosition(1.5,0,.065)
  step(true);step()
  assert.equal(app.mesh,g)
  action(2,3)
  assert.equal(app.mesh,b)
  assert.equal(app.selection[0],a)
  assert.equal(app.history.past.length,2)
})

test('ordinary menu exposes the complete hierarchy for all six selection contexts',()=>{
  const mesh={},group={isGroup:true}
  for(const selection of [[],[mesh],[group],[mesh,{}],[group,{isGroup:true}],[group,mesh]]){
    const app={selection,mesh:selection.at(-1)}
    const visible=items=>items.filter(item=>available(app,item))
    const labels=items=>visible(items).map(item=>item.label)
    const root=visible(radialItems)
    const sub=label=>root.find(item=>item.label===label).children
    const any=selection.length>0,multi=selection.length>1,single=any&&!multi&&!app.mesh.isGroup
    assert.deepEqual(labels(root),['Add',...any?['Object']:[],...single?['Mesh']:[],'Transform','Tools','Snap','View','Settings'])
    assert.deepEqual(labels(sub('Add')),['Cube','Sphere','Cone','Pyramid','Torus','Icosphere'])
    if(any) assert.deepEqual(labels(sub('Object')),['Duplicate','Delete',...multi?['Group']:single?[]:['Ungroup']])
    if(single){
      assert.deepEqual(labels(sub('Mesh')),['Symmetry','Symmetrize'])
      assert.deepEqual(labels(sub('Mesh')[0].children),['Off','X','Y','Z'])
    }
    const transform=sub('Transform')
    assert.deepEqual(labels(transform),['Constraint',...multi?['Align']:[],
      ...any&&!selection.includes(group)?['Apply Transforms']:[],...any?['Clear Transforms']:[]])
    assert.deepEqual(labels(transform[0].children),['Free','X','Y','Z','XY','XZ','YZ','Pin'])
    if(multi) assert.deepEqual(labels(transform[1].children),['X','Y','Z'])
    assert.deepEqual(labels(sub('View')),['Grid','Wireframe','Vertex Handles','Backface Culling','Reset Workspace'])
    assert.equal(root.find(item=>item.label==='Snap').toggle,'snap')
    assert.equal(root.at(-1).action,'settings')
  }
})

test('eight root buttons fit and all View indicators follow external changes',()=>{
  const values={grid:true,wire:false,markers:true,cull:false,snap:false}
  const {menu,click,step}=fixture({available:item=>available({mesh:{}},item),
    getToggle:id=>values[id],onToggle:(id,value)=>{values[id]=value}})
  menu.setItems(radialItems)
  step()
  assert.equal(menu.count,8)
  assert.equal(menu.radius,menu.config.ringRadius)
  for(let i=0;i<8;i++){
    const {position}=menu.slots[i].ball
    assert.ok(position.distanceTo(menu.slots[(i+1)%8].ball.position)>2*menu.config.sphereRadius)
  }
  click(6)
  for(const [index,id] of ['grid','wire','markers','cull'].entries()){
    const slot=menu.slots[index]
    assert.equal(slot.label.material,values[id]?slot.on:slot.off)
    values[id]=!values[id]
    step()
    assert.equal(slot.label.material,values[id]?slot.on:slot.off)
    click(index)
    assert.equal(slot.label.material,values[id]?slot.on:slot.off)
    assert.equal(menu.stack.length,2)
  }
  click(5)
  assert.equal(menu.count,8)
})
