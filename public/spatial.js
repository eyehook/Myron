import * as T from './three/three.module.min.js'
import {reset} from './view.js'

export const SPAWN_EYE_HEIGHT=.65
const SPAWN_DISTANCE=.75
export const PANEL_Z=SPAWN_DISTANCE-.50

function tracked(frame,space){
  const pose=frame.getViewerPose(space)
  const m=pose?.transform?.matrix
  return !pose?.emulatedPosition && m?.length===16 && m.every(Number.isFinite)?m:null
}

function spawn(frame,base){
  if(frame.session.visibilityState!=='visible') return
  const m=tracked(frame,base)
  // Local +Z is the viewer's back. Project it onto the floor to isolate yaw.
  if(!m || Math.hypot(m[8],m[10])<.01) return
  const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.atan2(m[8],m[10]))
  const eye=new T.Vector3(0,SPAWN_EYE_HEIGHT,SPAWN_DISTANCE)
  // WebXR takes the new origin in base coordinates. Map the virtual eye
  // through that origin to the physical eye, leaving tilt in the viewer pose.
  const origin=new T.Vector3().fromArray(m,12).sub(eye.clone().applyQuaternion(yaw))
  const space=base.getOffsetReferenceSpace(new XRRigidTransform(origin,yaw))
  const result=tracked(frame,space)
  if(result && eye.distanceTo(new T.Vector3().fromArray(result,12))<.001 &&
      result[10]>0 && Math.abs(Math.atan2(result[8],result[10]))<.001) return space
}

export function spatialSession(xr,app){
  let base,pending=false
  xr.addEventListener('sessionstart',()=>{
    base=xr.getReferenceSpace()
    pending=true
  })
  xr.addEventListener('sessionend',()=>{
    base=null
    pending=false
    xr.setReferenceSpace(null)
  })
  app.reset=()=>{
    if(!app.history.locked && !app.panels.active) pending=true
  }
  return function ready(frame){
    if(!pending) return true
    const space=spawn(frame,base)
    if(space){
      xr.setReferenceSpace(space)
      reset()
      app.panels.reset()
      pending=false
    }
    // Three has already sampled this frame's camera in the old space.
    // Resume input and rendering together on the next XR frame.
    return false
  }
}
