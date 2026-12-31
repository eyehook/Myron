import * as T from './three/three.module.min.js'
import {RadialMenu} from './radial.js'
import {primitives,addPrimitive} from './primitives.js'
import {operate} from './objects.js'
import {query,meshAt} from './edit.js'
import {workspace,settings,limits,manipulate} from './view.js'
import {setSymmetry,symmetryModes,constraints} from './precision.js'

const options=(group,values)=>values.map(value=>({label:value,group,value}))
export const radialItems=[
  {label:'Add',children:Object.keys(primitives).map(label=>({label,action:label}))},
  {label:'Snap',toggle:'snap'},
  {label:'Object',requiresMesh:true,children:[
    {label:'Duplicate',action:'duplicate'},
    {label:'Delete',action:'delete'},
    {label:'Apply Transforms',action:'apply'},
    {label:'Clear Transforms',action:'clear'}
  ]},
  {label:'Symmetry',single:true,requiresMesh:true,children:options('symmetry',symmetryModes)},
  {label:'Constraint',children:options('constraint',constraints)},
  {label:'Settings',action:'settings'}
]

function controller(scene,side){
  const group=new T.Group()
  const ball=new T.Mesh(new T.SphereGeometry(1,20,12),new T.MeshBasicMaterial({
    color:side==='left'?0x36dcef:0xffab62,transparent:true,opacity:.16,depthWrite:false}))
  const ring=new T.Mesh(new T.TorusGeometry(1,.012,4,48),new T.MeshBasicMaterial({color:ball.material.color}))
  ball.add(ring)
  const beam=new T.Mesh(new T.CylinderGeometry(.001,.001,1,5),new T.MeshBasicMaterial({color:ball.material.color}))
  beam.rotation.x=Math.PI/2
  const tip=new T.Mesh(new T.SphereGeometry(.003,8,6),beam.material)
  group.add(ball,beam,tip)
  scene.add(group)
  group.visible=false
  return {ray:new T.Matrix4(),anchor:new T.Matrix4(),side,group,ball,beam,pose:new T.Matrix4(),position:new T.Vector3(),point:group.position,inside:new Set(),mirrored:new Set(),direction:new T.Vector3(),radius:settings[side]}
}
function validPose(pose){
  return pose && !pose.emulatedPosition && pose.transform.matrix.every(Number.isFinite)
}

export function controls(app,xr){
  const {panel,ui}=app.menu
  const radial=new RadialMenu(app.scene,radialItems,(id,tip)=>{
    if(id==='settings'){
      radial.dismiss()
      toggle()
    }else{
      try{
        if(Object.hasOwn(primitives,id)) addPrimitive(app,id,workspace,tip,settings.snap?settings.step:0)
        else operate(app,id)
        radial.dismiss()
      }catch(error){
        radial.dismiss()
        toggle()
        ui.setValue('tab','Files')
        app.menu.status(error.message)
      }
    }
  },{
    available:item=>!item.requiresMesh || (!!app.mesh && (!item.single || !(app.selection?.length>1))),
    getOption:group=>group==='symmetry'?app.mesh.symmetry:settings.constraint,
    onOption:(group,value)=>{
      if(group==='symmetry') setSymmetry(app.mesh,value)
      else settings.constraint=value
    },
    getToggle:id=>settings[id],
    onToggle:(id,value)=>ui.setValue(id,value)
  })
  const hands=['left','right'].map(side=>controller(app.scene,side))
  const [left,right]=hands
  const bySide={left,right}
  const viewer=new T.Matrix4()
  let open=false
  function clear(h){
    app.history.end(h)
    h.inside.clear()
    h.mirrored.clear()
    h.group.visible=false
    h.ready=h.grip=false
    panel.removePointer(h.side)
    manipulate()
  }
  function toggle(){
    app.history.endGrip()
    hands.forEach(clear)
    panel.object.visible=open=!open
    ui.update?.('close',{visible:open})
    workspace.visible=!open
    if(open){
      const head=xr.getCamera()
      head.getWorldPosition(panel.object.position)
      head.getWorldQuaternion(panel.object.quaternion)
      panel.object.translateZ(-.72)
    }
  }
  app.menu.close=()=>{if(open) toggle()}
  xr.addEventListener('sessionend',()=>{
    radial.close()
    app.viewer=null
    app.history.endGrip()
    hands.forEach(clear)
    ui.update?.('close',{visible:false})
    panel.object.visible=open=false
    workspace.visible=true
  })
  return function frame(frame,dt){
    if(!frame) return hands
    const ref=xr.getReferenceSpace()
    const sources=frame.session.inputSources
    if(open) panel.tick(dt)
    const tracking=frame.getViewerPose(ref)
    const head=tracking?.transform && validPose(tracking) && frame.session.visibilityState==='visible'
    if(head){
      const firstPose=!app.viewer
      app.viewer=viewer.fromArray(tracking.transform.matrix)
      if(firstPose) app.reset()
    }
    for(const h of hands){
      h.rayPose=h.gripPose=null
      let source
      for(const s of sources) if(s.handedness===h.side && s.gamepad && !s.hand) source=s
      const pose=source && tracking && frame.getPose(source.targetRaySpace,ref)
      if(source!==h.source){
        if(h.group.visible) clear(h)
        h.source=source
        // Treat a controller replacement as a tracking gap, even on a hot swap.
        if(radial.open) continue
      }
      if(!validPose(pose) || frame.session.visibilityState!=='visible'){
        if(h.group.visible) clear(h)
        continue
      }
      h.rayPose=h.ray.fromArray(pose.transform.matrix)
      h.pressed=!!source.gamepad.buttons[0]?.pressed
      if(h.side===radial.config.offHand && source.gripSpace){
        const anchor=frame.getPose(source.gripSpace,ref)
        if(validPose(anchor)) h.gripPose=h.anchor.fromArray(anchor.transform.matrix)
      }
    }
    // Resolve the modal state before either hand can issue an editor command.
    const wasOpen=radial.open
    const modal=radial.update(head?viewer:null,bySide,!open&&!app.busy&&!app.history.locked)
    if(modal || wasOpen){
      for(const h of hands){
        h.group.visible=false
        h.inside.clear()
        h.mirrored.clear()
        h.ready=h.grip=false
        h.waitAxis=true
      }
      if(modal) return hands
    }
    const modifier=right.ready && !!right.source?.gamepad.buttons[4]?.pressed
    for(const h of hands){
      if(!h.rayPose) continue
      const {buttons,axes}=h.source.gamepad
      const trigger=!!buttons[0]?.pressed,grip=!!buttons[1]?.pressed
      const low=!!buttons[4]?.pressed,high=h===left && !!buttons[5]?.pressed
      h.pose.copy(h.rayPose)
      h.direction.set(0,0,-1).transformDirection(h.pose)
      h.position.setFromMatrixPosition(h.pose)
      h.point.copy(h.position).addScaledVector(h.direction,.065)
      h.pose.setPosition(h.point)
      h.group.quaternion.setFromRotationMatrix(h.pose)
      h.group.visible=true
      h.ball.visible=!open
      h.beam.visible=open
      if(!h.ready){
        h.ball.scale.setScalar(settings[h.side]/1000)
        h.radius=settings[h.side]
        h.ready=!(trigger||grip||low||high)
        h.trigger=h.high=h.low=false
        h.grip=false
        if(!h.ready) continue
      }
      if(open){
        const hit=panel.updatePointer(h.side,h.point,h.direction,trigger).intersection
        if(!open) return hands
        h.beam.scale.y=hit?.distance||.9
        h.beam.position.z=-h.beam.scale.y/2
        h.radius=settings[h.side]
      }else if(!app.busy){
        if(h===left){
          if(low&&!h.low) app.history.apply()
          if(high&&!h.high) app.history.apply(true)
        }
        const axis=axes[3]??axes[1]??0
        if(Math.abs(axis)<=.2) h.waitAxis=false
        if(!h.waitAxis && Math.abs(axis)>.2){
          h.radius=T.MathUtils.clamp(h.radius-axis*90*dt,...limits)
          ui.setValue(h.side,Math.round(h.radius))
        }
        const radius=settings[h.side]/1000
        h.ball.scale.setScalar(radius)
        if(!modifier && !(app.selection?.length>1) && app.mesh && !h.grab && !app.history.grip) query(app.mesh,h.point,radius,h.inside,undefined,h.mirrored)
        else{
          h.inside.clear()
          h.mirrored.clear()
        }
        if(trigger&&!h.trigger&&!app.history.grip){
          if(h.inside.size){
            app.history.begin(app.mesh,h,settings.constraint)
            h.inside.clear()
          }else if(!app.history.active){
            const index=meshAt(app.model.meshes,h.point)
            app.activate(index,modifier)
          }
        }
        if(h.grab){
          app.history.move(h,workspace,settings.snap?settings.step:0)
          if(!trigger) app.history.end(h)
        }
        h.grip=grip
      }
      h.trigger=trigger;h.low=low;h.high=high
    }
    const history=app.history
    const a=left.grip?left:right.grip?right:null
    const b=left.grip && right.grip?right:null
    if(!a || open || history.active || app.busy){
      history.endGrip()
      manipulate()
    }else{
      if(!history.grip) history.beginGrip(app.selection?.length>1?app.selection:app.mesh,settings.constraint,settings.snap?settings.step:0,settings.angular)
      if(history.grip.workspace) manipulate(a,b||undefined)
      else history.grip.move(a,b,workspace,right.ready && right.low)
    }
    return hands
  }
}
