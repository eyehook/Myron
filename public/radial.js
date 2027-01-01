import * as T from './three/three.module.min.js'

// Physical metres, degrees from world up, and milliseconds.
export const radialDefaults={
  offHand:'left',mainHand:'right',palm:[1,0,0],openAngle:35,closeAngle:70,
  ringRadius:.115,clearance:.09,sphereRadius:.033,backRadius:.029,labelSize:.014,
  pointerRadius:.006,pointerDirection:[0,0,-1],
  normalColor:0x225b91,hoverColor:0xffae35,backColor:0x824ebd,
  activeColor:0x24d878,flashMs:320,pointerColor:0xffead0
}

const backItem=Object.freeze({label:'Back',back:true})
const overlay={transparent:true,depthTest:false,depthWrite:false}
function labelMaterial(text,toggle,radio){
  const canvas=document.createElement('canvas')
  canvas.width=512
  const lines=(toggle===undefined || radio) && text.length>12 && text.includes(' ')?text.split(/ (.*)/,2):[text]
  canvas.height=128*(lines.length+Number(toggle!==undefined))
  const ctx=canvas.getContext('2d')
  ctx.font='bold 82px sans-serif'
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.lineJoin='round'
  ctx.lineWidth=14
  ctx.strokeStyle='#101621'
  ctx.fillStyle='white'
  lines.forEach((line,i)=>{
    const y=lines.length===1?64:78+100*i
    ctx.strokeText(line,256,y,486)
    ctx.fillText(line,256,y,486)
  })
  if(radio){
    const y=canvas.height-69
    ctx.beginPath()
    ctx.arc(256,y,52,0,Math.PI*2)
    ctx.fillStyle='#111c2a'
    ctx.fill()
    ctx.strokeStyle='white'
    ctx.lineWidth=8
    ctx.stroke()
    if(toggle){
      ctx.beginPath()
      ctx.arc(256,y,30,0,Math.PI*2)
      ctx.fillStyle='white'
      ctx.fill()
    }
  }else if(toggle!==undefined){
    ctx.beginPath()
    ctx.roundRect(134,132,244,110,55)
    ctx.fillStyle=toggle?'#078454':'#384151'
    ctx.fill()
    ctx.strokeStyle='white'
    ctx.lineWidth=8
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(toggle?322:190,187,39,0,Math.PI*2)
    ctx.fillStyle='white'
    ctx.fill()
  }
  const map=new T.CanvasTexture(canvas)
  map.colorSpace=T.SRGBColorSpace
  return new T.MeshBasicMaterial({...overlay,map})
}

export class RadialMenu {
  stack=[]
  slots=[]
  labels=new Map()
  ring=new T.Group()
  tip=new T.Vector3()
  localTip=new T.Vector3()
  direction=new T.Vector3()
  inverse=new T.Quaternion()
  labelPlane=new T.PlaneGeometry(1,1)
  circle=new T.CircleGeometry(1,48)
  constructor(scene,items,onAction,options={}){
    const c=this.config={...radialDefaults,...options}
    this.onAction=onAction
    this.onHover=options.onHover
    this.hover=null
    this.getToggle=options.getToggle
    this.onToggle=options.onToggle
    this.getOption=options.getOption
    this.onOption=options.onOption
    this.available=options.available
    this.palm=new T.Vector3(...c.palm).normalize()
    this.forward=new T.Vector3(...c.pointerDirection).normalize()
    this.openDot=Math.cos(T.MathUtils.degToRad(c.openAngle))
    this.closeDot=Math.cos(T.MathUtils.degToRad(c.closeAngle))
    const material=color=>new T.MeshBasicMaterial({...overlay,color})
    this.colors={
      normal:material(c.normalColor),back:material(c.backColor),
      hover:material(c.hoverColor),active:material(c.activeColor)
    }
    this.pointer=new T.Mesh(this.circle,material(c.pointerColor))
    this.pointer.scale.setScalar(c.pointerRadius)
    this.pointer.renderOrder=14
    this.ring.add(this.pointer)
    scene.add(this.ring)
    this.setItems(items)
  }
  get open(){return this.ring.visible}
  dismiss(){
    this.close()
    this.suppressed=true
  }
  close(){
    for(const slot of this.slots) slot.until=0
    this.ring.visible=this.pointer.visible=false
    this.stack.length=0
    this.setHover(null)
    this.held=false
  }
  setItems(items,context=this.config){
    this.context=context
    if(this.title){
      this.ring.remove(this.title)
      this.title.material.dispose()
    }
    this.title=null
    this.close()
    for(const material of this.labels.values()){
      material.map.dispose()
      material.dispose()
    }
    this.labels.clear()
    for(const slot of this.slots) this.ring.remove(slot.ball,slot.label)
    this.slots.length=0
    this.items=items
  }
  dispose(){
    this.setItems([])
    this.ring.removeFromParent()
    this.pointer.removeFromParent()
    this.pointer.material.dispose()
    this.circle.dispose()
    this.labelPlane.dispose()
    for(const material of Object.values(this.colors)) material.dispose()
  }
  material(text,value,radio){
    const key=JSON.stringify([text,value,radio])
    if(!this.labels.has(key)) this.labels.set(key,labelMaterial(text,value,radio))
    return this.labels.get(key)
  }
  layout(){
    const c=this.config,level=this.stack.at(-1)
    const items=this.available?level.filter(this.available):level
    const n=items.length
    const center=this.stack.length===1?this.context.center:null
    const back=this.stack.length>1 || !!center
    // A chord must fit two circles plus a small gap.
    const radius=Math.max(c.ringRadius,n>1?(c.sphereRadius+.005)/Math.sin(Math.PI/n):0,
      back?c.sphereRadius+c.backRadius+.01:0)
    const {title,titleColor}=this.context
    if(title){
      if(!this.title){
        const material=this.material(title,undefined,false).clone()
        material.color.set(titleColor??0xffffff)
        this.title=new T.Mesh(this.labelPlane,material)
        this.title.renderOrder=13
        this.ring.add(this.title)
      }
      this.title.scale.set(c.labelSize*7,c.labelSize*1.75,1)
      this.title.position.y=radius+c.sphereRadius+c.labelSize*1.5
    }
    this.radius=radius
    this.count=n+Number(back)
    this.setHover(null)
    for(let i=0;i<Math.max(this.count,this.slots.length);i++){
      let slot=this.slots[i]
      if(i>=this.count){
        slot.ball.visible=slot.label.visible=false
        continue
      }
      const item=i<n?items[i]:center
      const text=item?item.label:'Back'
      const radio=item?.group!==undefined
      const indicator=radio || item?.toggle!==undefined
      const material=this.material(text,indicator?false:undefined,radio)
      if(!slot){
        const ball=new T.Mesh(this.circle,this.colors.normal)
        const label=new T.Mesh(this.labelPlane,material)
        ball.renderOrder=10
        label.renderOrder=13
        this.ring.add(ball,label)
        slot=this.slots[i]={ball,label}
      }
      const {ball,label}=slot
      slot.off=material
      slot.on=indicator?this.material(text,true,radio):null
      slot.item=item
      slot.until=0
      slot.radius=i<n?c.sphereRadius:c.backRadius
      ball.visible=label.visible=true
      ball.material=item?this.colors.normal:this.colors.back
      ball.scale.setScalar(slot.radius)
      if(i<n){
        const angle=2*Math.PI*i/n
        ball.position.set(radius*Math.sin(angle),radius*Math.cos(angle),0)
      }else ball.position.setScalar(0)
      label.material=material
      label.position.copy(ball.position)
      label.scale.set(c.labelSize*4,c.labelSize*material.map.image.height/128,1)
    }
  }
  placeRing(head,anchor){
    const {ring,direction,config:c}=this
    ring.position.setFromMatrixPosition(anchor)
    ring.position.y+=c.sphereRadius+c.clearance
    direction.setFromMatrixPosition(head).sub(ring.position)
    const horizontal=Math.hypot(direction.x,direction.z)
    const yaw=horizontal>1e-5?Math.atan2(direction.x,direction.z):ring.rotation.y
    // The bottom-to-head vector has one radius along ring-up. The remainder
    // points along the face normal, so aim from the center, not the pivot.
    const distance=direction.length()
    const elevation=Math.atan2(direction.y,horizontal)
    const pitch=distance>this.radius
      ?Math.min(Math.PI/2,Math.asin(this.radius/distance)-elevation)
      :0
    ring.rotation.set(pitch,yaw,0,'YXZ')
    ring.position.add(direction.set(0,this.radius,0).applyQuaternion(ring.quaternion))
  }
  place(head,anchor,ray){
    // Occlusion freezes only the ring. Continue using the live pointer pose.
    if(anchor) this.placeRing(head,anchor)
    const {ring,pointer,localTip,direction}=this
    // In ring space the menu plane is z=0. Only accept forward intersections.
    this.inverse.copy(ring.quaternion).invert()
    localTip.setFromMatrixPosition(ray).sub(ring.position).applyQuaternion(this.inverse)
    direction.copy(this.forward).transformDirection(ray).applyQuaternion(this.inverse)
    pointer.visible=Math.abs(direction.z)>1e-6 && localTip.z*direction.z<=0
    if(!pointer.visible) return
    localTip.addScaledVector(direction,-localTip.z/direction.z)
    localTip.z=0
    this.tip.copy(this.localTip).applyQuaternion(ring.quaternion).add(ring.position)
    pointer.position.copy(localTip)
  }
  setHover(slot){
    if(this.hover===slot) return
    this.hover=slot
    this.onHover?.(slot?(slot.item??backItem):null)
  }
  hit(){
    if(!this.pointer.visible) return null
    let best=null,distance=Infinity
    for(let i=0;i<this.count;i++){
      const slot=this.slots[i],d=this.localTip.distanceToSquared(slot.ball.position)
      if(d<=slot.radius**2 && d<distance){
        best=slot
        distance=d
      }
    }
    return best
  }
  update(head,hands,allowed=true,now=performance.now()){
    const c=this.config,off=hands[c.offHand],main=hands[c.mainHand]
    const anchor=off?.gripPose,ray=main?.rayPose
    const up=anchor?this.direction.copy(this.palm).transformDirection(anchor).y:null
    if(this.suppressed && up!==null && up<this.openDot) this.suppressed=false
    if(this.suppressed || !allowed){
      if(this.open) this.close()
      return false
    }
    if(!anchor && !this.open) return false
    if(!head || !ray){
      // Preserve the last complete pose and level, but never hit-test stale input.
      if(this.open && this.pointer.visible){
        this.pointer.visible=false
        this.setHover(null)
        this.held=true
        for(let i=0;i<this.count;i++){
          const slot=this.slots[i]
          slot.until=0
          slot.ball.material=slot.item?this.colors.normal:this.colors.back
        }
      }
      return this.open
    }
    if(anchor && up<(this.open?this.closeDot:this.openDot)){
      if(this.open) this.close()
      return false
    }
    if(!this.open){
      this.stack.push(this.items)
      this.layout()
      this.ring.visible=true
      this.held=main.pressed
    }
    this.place(head,anchor,ray)
    const slot=this.hit()
    this.setHover(slot)
    const press=main.pressed&&!this.held
    this.held=main.pressed
    if(press && slot){
      if(!slot.item || slot.item.children){
        if(slot.item) this.stack.push(slot.item.children)
        else this.stack.pop()
        this.layout()
        this.place(head,anchor,ray)
        this.setHover(this.hit())
      }else if(slot.item.group!==undefined){
        const {group,value}=slot.item
        if(this.getOption(group)!==value) this.onOption(group,value)
      }else if(slot.on){
        const id=slot.item.toggle
        this.onToggle(id,!this.getToggle(id))
      }else{
        slot.until=now+c.flashMs
        this.onAction(slot.item.action,this.tip)
      }
    }
    if(!this.open) return false
    const colors=this.colors
    for(let i=0;i<this.count;i++){
      const item=this.slots[i]
      if(item.on){
        const {group,value,toggle}=item.item
        const selected=group!==undefined?this.getOption(group)===value:this.getToggle(toggle)
        const material=selected?item.on:item.off
        if(item.label.material!==material) item.label.material=material
      }
      item.ball.material=now<item.until?colors.active:item===this.hover?colors.hover:item.item?colors.normal:colors.back
    }
    return true
  }
}
