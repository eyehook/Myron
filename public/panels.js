import * as T from './three/three.module.min.js'
import {theme} from './tactile/core.js'

// Dimensions in physical metres. The face normal is local +Z.
export const panelDefaults={
  width:.26,titleHeight:.047,rowHeight:.048,gap:.006,font:.018,
  depth:.085,thickness:.006,back:.045,edge:.005,hysteresis:.008,
  side:.29,drop:.19,distance:.48,handClearance:.18,
  pixelsPerMetre:2500
}

const inside=(p,w,h)=>Math.abs(p.x)<=w/2 && Math.abs(p.y)<=h/2

export class FloatingPanel {
  constructor(spec){
    this.spec=spec
    this.id=spec.id
    const c=this.config={...panelDefaults,...spec.config}
    const {width,titleHeight,rowHeight,gap,pixelsPerMetre}=c
    const height=this.height=titleHeight+gap+spec.rows.length*(rowHeight+gap)
    this.titleY=(height-titleHeight)/2
    this.close={label:'×',x:(width-titleHeight)/2,y:this.titleY,w:titleHeight-gap,h:titleHeight-gap}
    this.controls=[this.close]
    spec.rows.forEach((row,i)=>{
      const w=(width-gap*(row.length+1))/row.length
      const y=height/2-titleHeight-gap-rowHeight/2-i*(rowHeight+gap)
      row.forEach((item,j)=>this.controls.push({...item,x:(j-(row.length-1)/2)*(w+gap),y,w,h:rowHeight}))
    })
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(width*pixelsPerMetre)
    canvas.height=Math.round(height*pixelsPerMetre)
    this.ctx=canvas.getContext('2d')
    this.ctx.setTransform(canvas.width/width,0,0,canvas.height/height,canvas.width/2,canvas.height/2)
    const map=new T.CanvasTexture(canvas)
    map.colorSpace=T.SRGBColorSpace
    this.object=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map,toneMapped:false}))
    const body=this.body=new T.Mesh(new T.BoxGeometry(width,height,c.thickness),
      new T.MeshBasicMaterial({color:0x475762,toneMapped:false}))
    body.position.z=-c.thickness/2-.0001
    this.object.add(body)
    this.object.name=spec.title
    this.inverse=new T.Matrix4()
    this.relative=new T.Matrix4()
    this.scratch=new T.Matrix4()
    this.local=new T.Vector3()
    this.localOrigin=new T.Vector3()
    this.mover=null
  }
  place(head,offHand){
    const {side,drop,distance,handClearance}=this.config
    const eye=new T.Vector3().setFromMatrixPosition(head)
    const forward=new T.Vector3(0,0,-1).transformDirection(head)
    forward.y=0
    if(forward.lengthSq()<1e-6) forward.set(0,0,-1)
    forward.normalize()
    const right=new T.Vector3(-forward.z,0,forward.x)
    const p=this.object.position.copy(eye).addScaledVector(forward,distance).addScaledVector(right,side)
    p.y-=drop
    if(offHand && p.distanceTo(new T.Vector3().setFromMatrixPosition(offHand))<handClearance){
      p.addScaledVector(right,-2*side)
    }
    eye.y=p.y
    this.object.lookAt(eye)
    this.sync()
  }
  sync(){
    this.object.updateMatrix()
    this.inverse.copy(this.object.matrix).invert()
  }
  distance(point,retained){
    const p=this.local.copy(point).applyMatrix4(this.inverse)
    const {width,depth,back,hysteresis}=this.config
    const pad=retained?hysteresis:0,margin=pad+this.config.edge
    return inside(p,width+2*margin,this.height+2*margin) && p.z>=-back-pad && p.z<=depth+pad?Math.abs(p.z):Infinity
  }
  hit(point,origin){
    const p=this.local.copy(point).applyMatrix4(this.inverse)
    if(!inside(p,this.config.width,this.height) || p.z>this.config.depth+this.config.hysteresis || p.z<0) return null
    if(origin && this.localOrigin.copy(origin).applyMatrix4(this.inverse).z<0) return null
    for(const control of this.controls){
      if(Math.abs(p.x-control.x)<=control.w/2 && Math.abs(p.y-control.y)<=control.h/2) return control
    }
    return p.y>=this.titleY-this.config.titleHeight/2?this:null
  }
  begin(hand){
    this.mover=hand
    this.relative.copy(hand.pose).invert().multiply(this.object.matrix)
  }
  move(hand){
    const matrix=this.scratch.multiplyMatrices(hand.pose,this.relative)
    this.object.position.setFromMatrixPosition(matrix)
    this.object.quaternion.setFromRotationMatrix(matrix).normalize()
    this.sync()
  }
  enabled(control){
    return !this.mover && (control===this.close || (this.spec.enabled?.(control)??true))
  }
  refresh(){
    let dirty=false
    const hoverTitle=this.hover || !!this.mover
    if(this.titleActive!==hoverTitle){this.titleActive=hoverTitle;dirty=true}
    for(const item of this.controls){
      if(item.slider && item.percent!==item.slider()){
        item.percent=item.slider()
        dirty=true
      }
      const selected=item!==this.close && !!this.spec.selected?.(item)
      const enabled=this.enabled(item),hot=enabled && !!item.hover
      if(item.selected!==selected || item.enabled!==enabled || item.hot!==hot){
        Object.assign(item,{selected,enabled,hot})
        dirty=true
      }
    }
    if(dirty) this.paint()
  }
  paint(){
    const ctx=this.ctx,{width,titleHeight,font,gap}=this.config
    const top=-this.height/2
    ctx.fillStyle=theme.panel
    ctx.fillRect(-width/2,top,width,this.height)
    ctx.fillStyle=this.titleActive?theme.hover:theme.border
    ctx.fillRect(-width/2,top,width,titleHeight)
    ctx.textBaseline='middle'
    ctx.textAlign='left'
    ctx.font='bold '+font*1000+'px sans-serif'
    // Text is drawn in millimetres to keep browser font sizes readable.
    function text(label,x,y,w,color){
      ctx.save()
      ctx.scale(.001,.001)
      ctx.fillStyle=color
      ctx.fillText(label,x*1000,y*1000,w*1000)
      ctx.restore()
    }
    text(this.spec.title,-width/2+2*gap,-this.titleY,width-titleHeight-3*gap,theme.text)
    ctx.textAlign='center'
    for(const item of this.controls){
      const {x,y,w,h,hot,selected,enabled}=item
      ctx.fillStyle=hot?theme.hover:!enabled?theme.disabled:item===this.close?'#803d48':theme.surface
      ctx.fillRect(x-w/2,-y-h/2,w,h)
      if(hot || selected){
        ctx.strokeStyle=hot?'#ffbb52':enabled?theme.accent:theme.border
        ctx.lineWidth=.002
        ctx.strokeRect(x-w/2,-y-h/2,w,h)
      }
      if(item.color && enabled){
        ctx.fillStyle=item.color
        ctx.fillRect(x-w/2+.003,-y-h/2+.003,.004,h-.006)
      }
      if(item.slider){
        text(item.label+'    '+item.percent+'%',x,-y-h*.21,w-.016,theme.text)
        ctx.fillStyle=theme.border
        ctx.fillRect(x-w/2+.012,-y+h*.21,w-.024,.003)
        ctx.fillStyle=enabled?theme.accent:theme.border
        ctx.fillRect(x-w/2+.007+(w-.024)*item.percent/100,-y+h*.09,.01,h*.32)
        continue
      }
      text((selected?'✓  ':'')+item.label,x,-y,w-.016,enabled?theme.text:'#91a0a6')
    }
    this.object.material.map.needsUpdate=true
  }
  dispose(){
    this.object.removeFromParent()
    this.body.geometry.dispose()
    this.body.material.dispose()
    this.object.geometry.dispose()
    this.object.material.map.dispose()
    this.object.material.dispose()
  }
}

export const panelLayoutKey='myron.panelLayout.v2'

// One level frame for the whole layout. Looking at a panel while closing
// or moving it must not rotate it relative to the other panels.
function entryFrame(head){
  const back=new T.Vector3().setFromMatrixColumn(head,2)
  back.y=0
  if(back.lengthSq()<1e-6){
    const right=new T.Vector3().setFromMatrixColumn(head,0)
    back.set(-right.z,0,right.x)
  }
  return new T.Matrix4().makeRotationY(Math.atan2(back.x,back.z))
    .setPosition(new T.Vector3().setFromMatrixPosition(head))
}

function validPose(entry){
  const finite=(values,n)=>Array.isArray(values) && values.length===n && values.every(Number.isFinite)
  return typeof entry?.open==='boolean' && finite(entry.position,3) &&
    entry.position.every(x=>Number.isFinite(Math.fround(x))) &&
    finite(entry.orientation,4) && Math.abs(Math.hypot(...entry.orientation)-1)<1e-5
}

export class PanelManager {
  constructor(scene){
    this.scene=scene
    this.cache=new Map()
    this.opened=new Map()
    this.owners=new Map()
    this.layout=new Map()
    this.toLayout=new T.Matrix4()
  }
  // Called on the first tracked pose of each XR session. Keep the in-memory
  // layout between sessions even if the browser denies storage access.
  restore(specs,head=new T.Matrix4()){
    const frame=entryFrame(head)
    this.toLayout.copy(frame).invert()
    if(!this.loaded){
      this.loaded=true
      let saved,legacy
      try{
        const raw=globalThis.localStorage?.getItem(panelLayoutKey)
        legacy=raw==null
        saved=JSON.parse(legacy?globalThis.localStorage?.getItem('myron.panelLayout.v1')??'null':raw)
      }catch{return}
      if(!Array.isArray(saved)) return
      const known=new Set(specs.map(spec=>spec.id))
      for(const entry of saved) if(known.has(entry?.id) && validPose(entry)){
        const {id,open,position,orientation}=entry
        // v1 had no headset reference. Keep visibility and use default placement.
        this.layout.set(id,legacy?{id,open}:{id,open,position,orientation})
      }
    }
    let migrated=false
    for(const spec of specs){
      const entry=this.layout.get(spec.id)
      if(!entry) continue
      const panel=this.cache.get(spec.id)??new FloatingPanel(spec)
      this.cache.set(spec.id,panel)
      if(entry.position){
        panel.object.position.fromArray(entry.position).applyMatrix4(frame)
        panel.object.quaternion.fromArray(entry.orientation).normalize()
          .premultiply(new T.Quaternion().setFromRotationMatrix(frame))
        panel.sync()
      }else panel.place(frame)
      if(entry.open) this.attach(panel)
      if(!entry.position){
        this.capture(panel)
        migrated=true
      }
    }
    if(migrated) this.persist()
  }
  capture(panel){
    const {id,object}=panel
    const position=object.position.clone().applyMatrix4(this.toLayout)
    const orientation=new T.Quaternion().setFromRotationMatrix(this.toLayout).multiply(object.quaternion)
    const entry={id,open:this.opened.has(id),position:position.toArray(),orientation:orientation.toArray()}
    if(!validPose(entry)) return
    this.layout.set(id,entry)
  }
  save(panel){
    this.capture(panel)
    this.persist()
  }
  persist(){
    try{globalThis.localStorage?.setItem(panelLayoutKey,JSON.stringify([...this.layout.values()]))}
    catch{ /* Private browsing or a full quota still allows in-memory placement. */ }
  }
  attach(panel){
    this.opened.set(panel.id,panel)
    this.scene.add(panel.object)
    panel.refresh()
  }
  open(spec,head,offHand){
    let panel=this.cache.get(spec.id)
    if(!panel){
      panel=new FloatingPanel(spec)
      panel.place(head,offHand)
      // Hand clearance can put two newly pinned palettes on the same side.
      if(offHand) for(const other of this.opened.values()){
        if(other.object.position.distanceTo(panel.object.position)>.24) continue
        panel.object.position.y=other.object.position.y+(panel.height+other.height)/2+.025
        panel.sync()
      }
      this.cache.set(spec.id,panel)
    }
    if(!this.opened.has(spec.id)){
      this.attach(panel)
      this.save(panel)
    }
    return panel
  }
  close(panel){
    panel.mover=null
    for(const [hand,state] of this.owners) if(state.panel===panel){
      hand.ready=false
      this.release(hand)
    }
    this.opened.delete(panel.id)
    panel.object.removeFromParent()
    this.clearHover(panel)
    this.save(panel)
  }
  finishMove(panel){
    panel.mover=null
    this.save(panel)
  }
  release(hand){
    const state=this.owners.get(hand)
    if(!state) return
    if(state.panel.mover===hand) this.finishMove(state.panel)
    this.owners.delete(hand)
  }
  clearHover(panel){
    panel.hover=false
    for(const item of panel.controls) item.hover=false
  }
  get active(){
    for(const state of this.owners.values()) if(state.held) return true
    return false
  }
  suspend(){
    for(const hand of this.owners.keys()) this.release(hand)
    for(const panel of this.opened.values()){
      this.clearHover(panel)
      panel.refresh()
    }
  }
  nearest(point,previous){
    if(previous && previous.distance(point,true)<Infinity) return previous
    let best=null,distance=Infinity
    for(const panel of this.opened.values()){
      const d=panel.distance(point,false)
      if(d<distance){best=panel;distance=d}
    }
    return best
  }
  // Resolve placement before hits so both hands see the same panel pose.
  update(hands){
    for(const panel of this.opened.values()){
      this.clearHover(panel)
      const hand=panel.mover
      if(hand){
        if(hand.squeezed) panel.move(hand)
        else this.finishMove(panel)
      }
    }
    for(const hand of hands){
      hand.panelInput=false
      if(!hand.rayPose || !hand.ready || hand.worldGesture){
        this.release(hand)
        continue
      }
      let state=this.owners.get(hand)
      const held=hand.pressed || hand.squeezed
      const panel=state?.held && held?state.panel:this.nearest(hand.point,state?.panel)
      if(!panel){
        if(state && (hand.low || hand.high)) hand.ready=false
        this.release(hand)
        continue
      }
      hand.panelInput=true
      if(state?.panel!==panel){
        state={panel,held:false}
        this.owners.set(hand,state)
      }
      state.hit=panel.hit(hand.point,hand.position)
      state.click=!hand.squeezed && !state.held && hand.pressed && !hand.trigger
      if(!panel.mover && !state.gripped && hand.squeezed && !hand.grip && panel.distance(hand.point,true)<Infinity)
        panel.begin(hand)
      state.gripped=hand.squeezed
      state.held=held
    }
    for(const hand of hands){
      const state=this.owners.get(hand)
      if(!state) continue
      const {panel,hit,click}=state
      if(!hand.pressed || hand.squeezed || panel.mover) state.slider=null
      if(click && hit?.slider && panel.enabled(hit)) state.slider=hit
      if(state.slider){
        const slider=state.slider
        if(panel.enabled(slider)){
          const x=panel.local.copy(hand.point).applyMatrix4(panel.inverse).x
          slider.adjust(5*Math.round(20*T.MathUtils.clamp(.5+(x-slider.x)/(slider.w-.024),0,1)))
          slider.hover=true
        }
        continue
      }
      if(!hit || panel.mover) continue
      hit.hover=true
      if(!click || hit===panel || !panel.enabled(hit)) continue
      if(hit===panel.close) this.close(panel)
      else if(!panel.spec.selected?.(hit)) panel.spec.activate(hit,hand)
    }
    this.refresh()
  }
  refresh(){
    for(const panel of this.opened.values()) panel.refresh()
  }
  endSession(){
    // Detaching the XR scene is not a user request to close the panels.
    this.suspend()
    for(const panel of this.opened.values()) panel.object.removeFromParent()
    this.opened.clear()
  }
  dispose(){
    this.endSession()
    for(const panel of this.cache.values()) panel.dispose()
    this.cache.clear()
  }
}
