import * as T from './three/three.module.min.js'
import {query,meshAt} from './edit.js'
import {workspace,settings,limits,manipulate} from './view.js'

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
  return {side,group,ball,beam,pose:new T.Matrix4(),point:group.position,inside:new Set(),direction:new T.Vector3(),radius:settings[side]}
}
export function controls(app,xr){
  const {panel,ui}=app.menu
  const hands=['left','right'].map(side=>controller(app.scene,side))
  const [left,right]=hands
  let open=false
  function clear(h){
    app.history.end(h)
    h.inside.clear()
    h.group.visible=false
    h.ready=h.grip=false
    panel.removePointer(h.side)
    manipulate()
  }
  function toggle(){
    hands.forEach(clear)
    panel.object.visible=open=!open
    workspace.visible=!open
    if(open){
      const head=xr.getCamera()
      head.getWorldPosition(panel.object.position)
      head.getWorldQuaternion(panel.object.quaternion)
      panel.object.translateZ(-.72)
    }
  }
  xr.addEventListener('sessionend',()=>{
    hands.forEach(clear)
    panel.object.visible=open=false
    workspace.visible=true
  })
  return function frame(frame,dt){
    if(!frame) return hands
    const ref=xr.getReferenceSpace()
    const sources=frame.session.inputSources
    if(open) panel.tick(dt)
    const tracking=frame.getViewerPose(ref)
    for(const h of hands){
      let source
      for(const s of sources) if(s.handedness===h.side && s.gamepad && !s.hand) source=s
      const pose=source && tracking && frame.getPose(source.targetRaySpace,ref)
      if(source!==h.source){
        if(h.group.visible) clear(h)
        h.source=source
      }
      if(!pose || pose.emulatedPosition || !pose.transform.matrix.every(Number.isFinite) || frame.session.visibilityState!=='visible'){
        if(h.group.visible) clear(h)
        continue
      }
      const {buttons,axes}=source.gamepad
      const trigger=!!buttons[0]?.pressed,grip=!!buttons[1]?.pressed
      const low=!!buttons[4]?.pressed,high=!!buttons[5]?.pressed
      h.pose.fromArray(pose.transform.matrix)
      h.direction.set(0,0,-1).transformDirection(h.pose)
      h.point.setFromMatrixPosition(h.pose).addScaledVector(h.direction,.065)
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
      if(h===right && high&&!h.high){toggle();return hands}
      if(open){
        const hit=panel.updatePointer(h.side,h.point,h.direction,trigger).intersection
        h.beam.scale.y=hit?.distance||.9
        h.beam.position.z=-h.beam.scale.y/2
        h.radius=settings[h.side]
      }else if(!app.busy){
        if(h===left){
          if(low&&!h.low) app.history.apply()
          if(high&&!h.high) app.history.apply(true)
        }else if(low&&!h.low) ui.setValue('snap',!settings.snap)
        const axis=axes[3]??axes[1]??0
        if(Math.abs(axis)>.2){
          h.radius=T.MathUtils.clamp(h.radius-axis*90*dt,...limits)
          ui.setValue(h.side,Math.round(h.radius))
        }
        const radius=settings[h.side]/1000
        h.ball.scale.setScalar(radius)
        if(!h.grab) query(app.mesh,h.point,radius,h.inside)
        if(trigger&&!h.trigger){
          if(h.inside.size){
            app.history.begin(app.mesh,h)
            h.inside.clear()
          }else if(!app.history.active){
            const index=meshAt(app.model.meshes,h.point)
            if(index>=0) app.activate(index)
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
    if(open||app.history.active||app.busy) manipulate()
    else if(left.grip) manipulate(left,right.grip?right:undefined)
    else manipulate(right.grip?right:undefined)
    return hands
  }
}
