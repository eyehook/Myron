import {brushes} from './sculpt.js'
import {MaskDisplay} from './mask.js'
import {displaySurfaces} from './materials.js'
import {select} from './selection.js'
import * as T from './three/three.module.min.js'
import {load} from './files.js'
import {History} from './edit.js'
import {menu} from './menu.js'
import {guides} from './guides.js'
import {controls} from './input.js'
import {workspace,rebuild,reset,markers,settings} from './view.js'

const renderer=new T.WebGLRenderer({antialias:true})
document.body.append(renderer.domElement)
renderer.xr.enabled=true
renderer.xr.setFoveation(0)
const scene=new T.Scene(), camera=new T.PerspectiveCamera(52,1,.005,200)
scene.background=new T.Color(0x101821)
camera.position.set(-.36,1.28,.36)
const light=new T.DirectionalLight(0xffffff,2)
light.position.set(2,4,3)
scene.add(workspace,new T.HemisphereLight(0xffffff,0x8998aa,1.8),light)
function resize(){
  renderer.setSize(innerWidth,innerHeight)
  camera.aspect=innerWidth/innerHeight
  camera.updateProjectionMatrix()
}
resize()
window.addEventListener('resize',resize)
rebuild()
const app={scene,selection:[],history:new History(),
  get mesh(){return this.selection.at(-1)},
  install(model,name){
    this.cancelBox?.()
    this.finishAlignment?.()
    if(this.model){
      workspace.remove(this.model.scene)
      this.history.dispose(this.model.scene)
    }
    this.model=model
    this.name=name
    this.history=new History()
    workspace.add(model.scene)
    this.reset()
    this.refreshMeshes()
  },
  refreshMeshes(active){
    const meshes=this.model.meshes
    this.names=meshes.map((m,i)=>(i+1)+' · '+(m.node.name||m.frame.name||'Mesh'))
    this.menu.update()
    const live=new Set(meshes)
    this.setSelection([active].flat().filter(m=>live.has(m)))
    this.display()
  },
  reset(){reset(this.model.scene,this.viewer)},
  activate(i,toggle=false){
    this.setSelection(select(this.selection,this.model.meshes[i],toggle))
  },
  setSelection(next,gesture){
    if(this.history.locked && !(gesture && gesture===this.history.box)) next=this.selection
    this.menu.ui.update('active',{value:this.model.meshes.indexOf(next.at(-1))},{silent:true})
    if(next.length===this.selection.length && next.every((m,i)=>m===this.selection[i])) return
    this.previewAxis=null
    this.mesh?.selectedVertices?.clear()
    this.selection=next
  },
  drawMarkers(hands){
    if(this.history.box && !this.history.box.mesh){
      this.dots?.hide()
      return
    }
    const mesh=this.selection.length===1 && !this.mesh.isGroup?this.mesh:null
    if(this.markerMesh!==mesh || this.markerVertices!==mesh?.vertices){
      this.markerVertices=mesh?.vertices
      this.dots?.dispose()
      this.markerMesh=mesh
      this.dots=mesh?markers(scene,mesh):null
    }
    this.dots?.draw(hands)
  },
  display(){
    displaySurfaces(this.model,settings)
  }
}
app.menu=menu(app)
app.install(await load('Cube'),'Cube')
app.menu.refresh()

// Keep the loaded version visible. Reloading automatically would lose edits.
const version=document.querySelector('#version').textContent
const notice=document.querySelector('#update')
async function checkVersion(){
  if(document.hidden) return
  try{
    const response=await fetch('./index.html',{cache:'no-store'})
    if(!response.ok) return
    const page=new DOMParser().parseFromString(await response.text(),'text/html')
    const latest=page.querySelector('#version')?.textContent
    if(!latest) return
    notice.hidden=latest===version
    notice.textContent=notice.hidden?'':`Server has ${latest}. Export any edits before reloading.`
  }catch{
    // The local server can be offline while the headset is disconnected.
  }
}
setInterval(checkVersion,30000)
document.addEventListener('visibilitychange',checkVersion)
renderer.xr.addEventListener('sessionend',checkVersion)

const mask=new MaskDisplay()
const precisionGuides=guides(workspace)
const input=controls(app,renderer.xr)
const vr=document.querySelector('#vr')
vr.textContent='WebXR unavailable'
if(await navigator.xr?.isSessionSupported('immersive-vr')){
  vr.disabled=false
  vr.textContent='Enter VR'
  vr.onclick=async()=>{
    try{
      const session=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']})
      await renderer.xr.setSession(session)
    }catch(e){vr.textContent=e.message}
  }
}
let last=0
renderer.setAnimationLoop((now,frame)=>{
  workspace.updateMatrixWorld()
  const hands=input(frame,Math.min(.05,(now-last)/1000))
  last=now
  workspace.updateMatrixWorld()
  const {box,alignment}=app.history
  const sculpt=brushes.includes(settings.tool)
  const target=(box && !box.mesh) || app.mesh?.isGroup || app.selection.length>1?app.selection:app.mesh
  const mode=sculpt && !app.history.grip && target===app.mesh?'Free':settings.constraint
  precisionGuides.update(target,mode,alignment,box,app.previewAxis,app.symmetrizePreview)
  if(sculpt) app.dots?.hide()
  else app.drawMarkers(hands)
  mask.prepare(sculpt && app.selection.length===1 && !app.mesh.isGroup?app.mesh:null)
  mask.attach()
  try{renderer.render(scene,camera)}finally{mask.detach()}
})

window.addEventListener('pagehide',event=>{
  if(event.persisted) return
  renderer.setAnimationLoop(null)
  app.dots?.dispose()
  app.panels.dispose()
  mask.dispose()
  precisionGuides.dispose()
  app.history.dispose(app.model.scene)
  renderer.dispose()
})
