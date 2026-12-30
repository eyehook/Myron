import * as T from './three/three.module.min.js'
import {load} from './files.js'
import {History} from './edit.js'
import {menu} from './menu.js'
import {controls} from './input.js'
import {workspace,rebuild,reset,markers,settings} from './view.js'

const renderer=new T.WebGLRenderer({antialias:true})
document.body.append(renderer.domElement)
renderer.xr.enabled=true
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
const app={scene,history:new History(),
  install(model,name){
    if(this.model){
      workspace.remove(this.model.scene)
      this.model.scene.traverse(o=>{
        o.geometry?.dispose()
        for(const m of [o.material].flat()) if(m){
          for(const t of Object.values(m)) if(t?.isTexture) t.dispose()
          m.dispose()
        }
      })
    }
    this.model=model
    this.name=name
    this.names=model.meshes.map((m,i)=>(i+1)+' · '+(m.frame.name||'Mesh'))
    this.history=new History()
    workspace.add(model.scene)
    this.reset()
    this.activate(0)
    this.display()
    this.menu.update()
  },
  reset(){reset(this.model.scene)},
  activate(i){
    if(this.history.active) i=this.model.meshes.indexOf(this.mesh)
    this.menu.ui.update('active',{value:i},{silent:true})
    if(this.mesh===this.model.meshes[i]) return
    this.dots?.dispose()
    this.mesh=this.model.meshes[i]
    this.dots=markers(scene,this.mesh)
  },
  display(){
    for(const mesh of this.model.meshes) for(const part of mesh.parts)
      for(const m of [part.material].flat()) m.wireframe=settings.wire
  }
}
app.menu=menu(app)
app.install(await load('Cube'),'Cube')
app.menu.refresh()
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
  app.dots.draw(hands)
  renderer.render(scene,camera)
})
