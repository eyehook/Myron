import {brushes} from './sculpt.js'
import {MaskDisplay} from './mask.js'
import {displaySurfaces} from './materials.js'
import {select} from './selection.js'
import * as T from './three/three.module.min.js'
import {decode,encode} from './files.js'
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
    this.dots?.dispose()
    this.dots=this.markerMesh=this.markerVertices=null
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
app.install({scene:new T.Group(),meshes:[]},'Untitled')

const mask=new MaskDisplay()
const precisionGuides=guides(workspace)
const input=controls(app,renderer.xr)
const vr=document.querySelector('#vr')
const loadButton=document.querySelector('#load')
const filePicker=document.querySelector('#file')
const saveButton=document.querySelector('#save')
const current=document.querySelector('#current')
const dirty=document.querySelector('#dirty')
const status=document.querySelector('#status')
let sourceName, savedRevision, xrSupported=false, entering=false
const revision=()=>app.history.past.at(-1)
function updatePage(){
  const unavailable=app.busy || entering || renderer.xr.isPresenting
  loadButton.disabled=saveButton.disabled=!!unavailable
  vr.disabled=!!unavailable || !xrSupported
  current.textContent=app.name
  dirty.hidden=revision()===savedRevision
}
async function fileOperation(message,action){
  if(app.busy || entering || renderer.xr.isPresenting) return
  app.busy=true
  status.textContent=message
  updatePage()
  try{status.textContent=await action()}
  catch(error){status.textContent=error.name==='AbortError'?'File selection canceled.':error.message}
  finally{app.busy=false;updatePage()}
}
const glbTypes=[{description:'Binary glTF model',accept:{'model/gltf-binary':['.glb']}}]

async function installFile(file){
  if(revision()!==savedRevision && !window.confirm('Replace the current scene? Unsaved changes will be lost.'))
    return 'Load canceled.'
  const model=await decode(await file.arrayBuffer())
  app.install(model,file.name)
  sourceName=file.name
  savedRevision=undefined
  return 'Loaded '+file.name
}
loadButton.onclick=()=>{
  if(!window.showOpenFilePicker) return filePicker.click()
  return fileOperation('Choose a GLB…',async()=>{
    const [handle]=await window.showOpenFilePicker({id:'myron-glb',types:glbTypes})
    return installFile(await handle.getFile())
  })
}
filePicker.onchange=()=>{
  const file=filePicker.files[0]
  filePicker.value=''
  if(file) return fileOperation('Loading GLB…',()=>installFile(file))
}
saveButton.onclick=()=>fileOperation('Choose where to save…',async()=>{
  const suggestedName=sourceName?sourceName.replace(/\.glb$/i,'')+'_edited.glb':'untitled.glb'
  let handle,directory,name
  if(window.showSaveFilePicker){
    handle=await window.showSaveFilePicker({id:'myron-glb',suggestedName,types:glbTypes})
  }else if(window.showDirectoryPicker){
    directory=await window.showDirectoryPicker({id:'myron-glb',mode:'readwrite'})
    name=window.prompt('File name in '+directory.name,suggestedName)?.trim()
    if(!name) return 'Save canceled.'
    if(/[\\/]/.test(name) || name==='.' || name==='..') throw Error('Enter a file name without a folder path.')
    if(!/\.glb$/i.test(name)) name+='.glb'
  }else{
    throw Error('This browser cannot save to a chosen folder. A browser with a native save or folder picker is required.')
  }
  status.textContent='Saving GLB…'
  const binary=await encode(app.model.scene)
  if(directory){
    try{
      await directory.getFileHandle(name)
      throw Error('A file with that name already exists. Choose a different name.')
    }catch(error){
      if(error.name!=='NotFoundError') throw error
    }
    handle=await directory.getFileHandle(name,{create:true})
  }
  try{
    const stream=await handle.createWritable()
    await new Blob([binary]).stream().pipeTo(stream)
  }catch(error){
    if(directory) await directory.removeEntry(name).catch(()=>{})
    throw error
  }
  savedRevision=revision()
  return 'Saved '+handle.name
})
window.addEventListener('beforeunload',event=>{
  const {active,stroke,grip,alignment}=app.history
  if(revision()===savedRevision && !active && !stroke?.brush && !grip?.rows && !alignment) return
  event.preventDefault()
  event.returnValue=true
})
renderer.xr.addEventListener('sessionend',()=>{
  last=0
  status.textContent='Ready'
  updatePage()
})
vr.onclick=async()=>{
  entering=true
  updatePage()
  let session
  try{
    session=await navigator.xr.requestSession('immersive-vr',{requiredFeatures:['local-floor']})
    await renderer.xr.setSession(session)
  }catch(error){
    if(session) await session.end().catch(()=>{})
    status.textContent='Could not enter VR. '+error.message
  }finally{entering=false;updatePage()}
}
updatePage()
navigator.xr?.isSessionSupported('immersive-vr').then(supported=>{
  xrSupported=supported
}).catch(()=>{}).finally(()=>{
  vr.textContent=xrSupported?'Enter VR':'WebXR unavailable'
  updatePage()
})
if(!navigator.xr) vr.textContent='WebXR unavailable'

let last=0
renderer.setAnimationLoop((now,frame)=>{
  if(!frame) return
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
