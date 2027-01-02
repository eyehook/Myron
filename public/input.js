import {SculptStroke,brushes} from './sculpt.js'
import {canEditTriangles,editTriangles} from './triangles.js'
import {canEditVertices,editVertices} from './vertices.js'
import {hasSurface,symmetrize} from './symmetrize.js'
import {PanelManager} from './panels.js'
import {SelectionBox} from './selection.js'
import * as T from './three/three.module.min.js'
import {Alignment} from './alignment.js'
import {guideStyle} from './guides.js'
import {RadialMenu} from './radial.js'
import {primitives,addPrimitive} from './primitives.js'
import {operate} from './objects.js'
import {query,meshAt} from './edit.js'
import {workspace,settings,tools,limits,manipulate} from './view.js'
import {includeVertex,setSymmetry,symmetryModes,constraints} from './precision.js'

const toolOptions=Object.values(tools)
const directions=['X','Y','Z'].flatMap(axis=>[1,-1].map(sign=>{
  const from=(sign>0?'+':'-')+axis,to=(sign>0?'-':'+')+axis
  return {label:from+' to '+to,action:'symmetrize'+from,axis,sign}
}))
const options=(group,values)=>values.map(value=>({label:value,group,value}))
export const radialItems=[
  {label:'Add',children:Object.keys(primitives).map(label=>({label,action:label}))},
  {label:'Object',requiresMesh:true,children:[
    {label:'Duplicate',action:'duplicate'},
    {label:'Delete',action:'delete'},
    {label:'Group',action:'group',multiple:true},
    {label:'Ungroup',action:'ungroup',groupOnly:true}
  ]},
  {label:'Mesh',single:true,children:[
    {label:'Symmetry',children:options('symmetry',symmetryModes)},
    {label:'Symmetrize',single:true,children:directions},
    {label:'Vertices',requiresVertices:true,children:[
      {label:'Merge',action:'mergeVertices'},
      {label:'Delete',action:'deleteVertices'}
    ]},
    {label:'Triangles',triangles:true,children:[
      {label:'Create',action:'createTriangle'},
      {label:'Delete',action:'deleteTriangles'},
      {label:'Flip Normals',action:'flipNormals'}
    ]}
  ]},
  {label:'Transform',children:[
    {label:'Constraint',children:[...options('constraint',constraints),{label:'Pin',action:'pinConstraint'}]},
    {label:'Align',multiple:true,children:['X','Y','Z'].map(axis=>({label:axis,action:'align'+axis,alignAxis:axis}))},
    {label:'Apply Transforms',action:'apply',meshesOnly:true},
    {label:'Clear Transforms',action:'clear',requiresMesh:true}
  ]},
  {label:'Tools',children:[...options('tool',toolOptions),
    {label:'Sculpt',children:[...options('tool',brushes),{label:'Pin',action:'pinSculpt'}]},{label:'Pin',action:'pinTools'}]},
  {label:'Snap',toggle:'snap'},
  {label:'View',children:[
    {label:'Grid',toggle:'grid'},
    {label:'Wireframe',toggle:'wire'},
    {label:'Vertex Handles',toggle:'markers'},
    {label:'Backface Culling',toggle:'cull'},
    {label:'Reset Workspace',action:'reset'}
  ]},
  {label:'Settings',action:'settings'}
]

export function available(app,item){
  if(item.triangles || item.action==='createTriangle' || item.action==='deleteTriangles' || item.action==='flipNormals')
    return canEditTriangles(app,item.action)
  if(item.requiresVertices || item.action==='deleteVertices') return canEditVertices(app,'deleteVertices')
  if(item.action==='mergeVertices') return canEditVertices(app,item.action)
  if(item.sign) return app.selection?.length===1 && !app.mesh.isGroup && hasSurface(app.mesh,item.axis,item.sign)
  if(item.action==='pinSculpt') return !app.panels?.opened.has('sculpt')
  if(item.action==='pinTools') return !app.panels?.opened.has('tools')
  if(item.action==='pinConstraint') return !app.panels?.opened.has('constraint')
  const multiple=app.selection?.length>1
  if(item.multiple) return multiple
  if(item.groupOnly) return !multiple && !!app.mesh?.isGroup
  if(item.meshesOnly) return !!app.mesh && !app.mesh.isGroup && !app.selection?.some(m=>m.isGroup)
  if(item.single) return !!app.mesh && !multiple && !app.mesh.isGroup
  return !item.requiresMesh || !!app.mesh
}

function controller(scene,side){
  const group=new T.Group()
  const ball=new T.Mesh(new T.SphereGeometry(1,20,12),new T.MeshBasicMaterial({
    color:side==='left'?0x36dcef:0xffab62,transparent:true,opacity:.16,depthWrite:false}))
  const ring=new T.Mesh(new T.TorusGeometry(1,.012,4,48),new T.MeshBasicMaterial({color:ball.material.color}))
  const brush=new T.Mesh(new T.TorusGeometry(1,.025,5,48),new T.MeshBasicMaterial({color:0x65ff95}))
  brush.rotation.y=Math.PI/2
  brush.visible=false
  ball.add(ring,brush)
  const beam=new T.Mesh(new T.CylinderGeometry(.001,.001,1,5),new T.MeshBasicMaterial({color:ball.material.color}))
  beam.rotation.x=Math.PI/2
  const tip=new T.Mesh(new T.SphereGeometry(.003,8,6),beam.material)
  // The cone apex and selection sphere center share the same physical tip.
  const cone=new T.Mesh(new T.ConeGeometry(.006,.038,16),beam.material)
  cone.rotation.x=-Math.PI/2
  cone.position.z=.019
  cone.visible=false
  group.add(ball,beam,tip,cone)
  scene.add(group)
  group.visible=false
  return {ray:new T.Matrix4(),anchor:new T.Matrix4(),side,group,ball,brush,beam,cone,pose:new T.Matrix4(),position:new T.Vector3(),point:group.position,inside:new Set(),mirrored:new Set(),direction:new T.Vector3(),radius:settings[side]}
}
function validPose(pose){
  return pose && !pose.emulatedPosition && pose.transform.matrix.every(Number.isFinite)
}

export function controls(app,xr){
  const {panel,ui}=app.menu
  const panels=app.panels=new PanelManager(app.scene)
  function getOption(group){
    if(group==='tool') return settings.tool
    return group==='symmetry'?app.mesh.symmetry:settings.constraint
  }
  function onOption(group,value){
    if(group==='tool'){
      if(app.history.locked || app.busy) return
      settings.tool=value
      panels.refresh()
      for(const h of hands){
        h.inside.clear()
        h.mirrored.clear()
        h.collection=false
        if(!h.panelInput && (h.pressed || h.squeezed)) h.ready=false
      }
    }else if(group==='symmetry') setSymmetry(app.mesh,value)
    else settings.constraint=value
  }
  const choices=constraints.map(value=>({label:value,value,
    color:guideStyle.colors[value]?'#'+guideStyle.colors[value].toString(16).padStart(6,'0'):null}))
  const constraintPanel={
    id:'constraint',title:'Constraint',
    rows:[choices.slice(0,1),choices.slice(1,4),choices.slice(4)],
    enabled:()=>!app.history.alignment && !app.history.box && !app.busy,
    selected:item=>getOption('constraint')===item.value,
    activate:item=>onOption('constraint',item.value)
  }
  const toolsPanel={
    id:'tools',title:'Tools',config:{side:-.29},
    rows:toolOptions.map(value=>[{label:value,value}]),
    enabled:()=>!app.history.locked && !app.busy,
    selected:item=>settings.tool===item.value,
    activate:item=>onOption('tool',item.value)
  }
  const sculptPanel={
    ...toolsPanel,id:'sculpt',title:'Sculpt',config:{side:0,drop:.35},
    rows:[...brushes.map(value=>[{label:value,value}]),[{label:'Intensity',slider:()=>settings.intensity,
      adjust:value=>{settings.intensity=value}}]]
  }
  const panelSpecs=[constraintPanel,toolsPanel,sculptPanel]
  function pin(spec){
    panels.open(spec,viewer,left.gripPose??left.rayPose)
  }
  let direction=null,hoveredAxis=null,previewSelection=null
  const radial=new RadialMenu(app.scene,radialItems,(id,tip)=>{
    if(app.history.alignment){
      if(id==='exit') finishAlignment(false)
      else app.history.alignment.all(id)
    }else if(id==='settings'){
      radial.dismiss()
      toggle()
    }else{
      try{
        if(id==='pinTools') pin(toolsPanel)
        else if(id==='pinSculpt') pin(sculptPanel)
        else if(id==='pinConstraint') pin(constraintPanel)
        else if(id==='mergeVertices' || id==='deleteVertices') editVertices(app,id)
        else if(id==='createTriangle' || id==='deleteTriangles' || id==='flipNormals') editTriangles(app,id)
        else if(id==='reset') app.reset()
        else if(id.startsWith('symmetrize')){
          const item=directions.find(d=>d.action===id)
          if(app.selection===previewSelection && app.selection.length===1 && app.mesh?.node.parent)
            symmetrize(app.history,app.mesh,item.axis,item.sign)
        }else if(id.startsWith('align')){
          const axis=id.at(-1)
          app.history.alignment=new Alignment(app.selection,axis,workspace)
          radial.setItems(['Min','Center','Max'].map((label,action)=>({label,action})),{
            title:'Align '+axis,titleColor:guideStyle.colors[axis],center:{label:'Exit',action:'exit'}
          })
        }else if(Object.hasOwn(primitives,id)) addPrimitive(app,id,workspace,tip,settings.snap?settings.step:0)
        else operate(app,id)
        radial.dismiss()
      }catch(error){
        radial.dismiss()
        toggle()
        app.menu.status(error.message)
      }
    }
  },{
    onHover:item=>{
      direction=item?.sign?item:null
      app.symmetrizePreview=null
      hoveredAxis=item?.alignAxis??null
      previewSelection=hoveredAxis||direction?app.selection:null
      if(!hoveredAxis) app.previewAxis=null
    },
    available:item=>available(app,item),
    getOption,onOption,
    getToggle:id=>settings[id],
    onToggle:(id,value)=>ui.setValue(id,value)
  })
  const hands=['left','right'].map(side=>controller(app.scene,side))
  const [left,right]=hands
  const bySide={left,right}
  const viewer=new T.Matrix4()
  let open=false,viewing=false,session
  // An obscured session may stop delivering frames entirely.
  function visibilityChanged(){
    if(session?.visibilityState!=='visible' && app.history.stroke?.brush)
      clear(app.history.stroke.hand)
  }
  function finishAlignment(deselect){
    const history=app.history
    if(!history.alignment) return
    viewing=false
    manipulate()
    history.alignment.finish(history)
    history.alignment=null
    radial.dismiss()
    radial.setItems(radialItems)
    for(const h of hands){
      if(panels.owners.has(h)) continue
      h.ready=h.grip=false
      h.waitAxis=true
    }
    if(deselect) app.activate(-1)
  }
  app.finishAlignment=()=>finishAlignment(false)
  function endBox(cancel){
    const {history}=app,box=history.box
    if(!box) return
    history.box=null
    if(box.mesh){
      const selected=box.mesh.selectedVertices
      if(cancel || (!box.dragging && !box.additive)) selected.clear()
      if(cancel && app.mesh===box.mesh && app.selection.length===1 && box.vertices===box.mesh.vertices)
        for(const v of box.original) selected.add(v)
    }else if(cancel){
      const live=new Set(app.model.meshes)
      app.setSelection(box.original.filter(mesh=>live.has(mesh)))
    }else if(!box.dragging && !box.additive) app.activate(-1)
    for(const h of hands){
      if(panels.owners.has(h)) continue
      h.inside.clear()
      h.mirrored.clear()
      h.waitAxis=true
      h.grip=false
      if(cancel || h.source?.gamepad.buttons[1]?.pressed) h.ready=false
    }
    radial.dismiss()
  }
  app.cancelBox=()=>{
    endBox(true)
    if(app.history.stroke) clear(app.history.stroke.hand)
  }
  function clear(h){
    panels.release(h)
    if(app.history.stroke?.hand===h){
      app.history.stroke.finish?.(app.history)
      app.history.stroke=null
    }
    if(app.history.box?.hand===h) endBox(true)
    if(app.history.alignment?.grab?.hand===h) app.history.alignment.grab=null
    app.history.end(h)
    h.inside.clear()
    h.mirrored.clear()
    h.group.visible=false
    h.panelInput=h.cone.visible=false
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
    if(!open) app.menu.status?.('')
    if(open){
      const head=xr.getCamera()
      head.getWorldPosition(panel.object.position)
      head.getWorldQuaternion(panel.object.quaternion)
      panel.object.translateZ(-.72)
    }
  }
  app.menu.close=()=>{if(open) toggle()}
  xr.addEventListener('sessionend',()=>{
    session?.removeEventListener?.('visibilitychange',visibilityChanged)
    session=null
    panels.endSession()
    finishAlignment(false)
    radial.close()
    app.viewer=null
    app.history.endGrip()
    for(const hand of hands){
      clear(hand)
      hand.source=hand.rayPose=hand.gripPose=null
    }
    app.previewAxis=null
    app.menu.status?.('')
    ui.update?.('close',{visible:false})
    panel.object.visible=open=false
    workspace.visible=true
  })
  return function frame(frame,dt){
    if(!frame) return hands
    if(frame.session!==session){
      session=frame.session
      session.addEventListener?.('visibilitychange',visibilityChanged)
    }
    const ref=xr.getReferenceSpace()
    const sources=frame.session.inputSources
    if(open) panel.tick(dt)
    const tracking=frame.getViewerPose(ref)
    const head=tracking?.transform && validPose(tracking) && frame.session.visibilityState==='visible'
    if(head){
      const firstPose=!app.viewer
      app.viewer=viewer.fromArray(tracking.transform.matrix)
      if(firstPose){
        app.reset()
        panels.restore(panelSpecs,viewer)
      }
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
      if((tracking?.transform && !head) || !validPose(pose) || frame.session.visibilityState!=='visible'){
        if(h.group.visible) clear(h)
        continue
      }
      h.rayPose=h.ray.fromArray(pose.transform.matrix)
      h.pressed=!!source.gamepad.buttons[0]?.pressed
      h.squeezed=!!source.gamepad.buttons[1]?.pressed
      h.pose.copy(h.rayPose)
      h.direction.set(0,0,-1).transformDirection(h.pose)
      h.position.setFromMatrixPosition(h.pose)
      h.point.copy(h.position).addScaledVector(h.direction,.065)
      h.pose.setPosition(h.point)
      if(h.side===radial.config.offHand && source.gripSpace){
        const anchor=frame.getPose(source.gripSpace,ref)
        if(validPose(anchor)) h.gripPose=h.anchor.fromArray(anchor.transform.matrix)
      }
    }
    // Resolve the modal state before either hand can issue an editor command.
    const wasOpen=radial.open
    const history=app.history
    const gesture=history.stroke || history.box
    if(gesture?.mesh && (gesture.mesh!==app.mesh || app.selection.length!==1 ||
        gesture.mesh.vertices!==gesture.vertices || !gesture.mesh.node.parent)){
      app.cancelBox()
      gesture.mesh.selectedVertices.clear()
    }
    const allowed=history.alignment?!viewing && !history.alignment.grab:!history.locked
    const modal=radial.update(head?viewer:null,bySide,!open&&!app.busy&&allowed&&!panels.active)
    // The menu remains usable with a frozen palm pose, but spatial
    // feedback requires live tracking and the original reference.
    app.symmetrizePreview=direction && modal && left.gripPose && right.rayPose &&
      app.selection===previewSelection && app.selection.length===1 && app.mesh?.node.parent &&
      !app.mesh.isGroup ? direction:null
    if(hoveredAxis){
      app.previewAxis=modal && left.gripPose && right.rayPose && !history.alignment &&
        app.selection===previewSelection && app.selection.length>1 && app.mesh?.node.parent
        ?hoveredAxis:null
    }
    const alignment=history.alignment
    if(modal || wasOpen){
      panels.suspend()
      for(const h of hands){
        h.panelInput=h.cone.visible=false
        h.group.visible=false
        h.inside.clear()
        h.mirrored.clear()
        h.ready=h.grip=false
        h.waitAxis=true
      }
      if(modal) return hands
    }
    const locked=!allowed
    let deselect=false,pressedGrip=null
    // Resolve both controllers before sampling the global A modifier.
    for(const h of hands){
      h.panelInput=false
      h.collection=false
      h.cone.visible=false
      h.worldGesture=!!(h.grab || h.grip || history.stroke?.hand===h || history.box?.hand===h || alignment?.grab?.hand===h)
    }
    if(panels.opened.size && !open && !app.busy) panels.update(hands)
    const modifier=right.ready && !right.panelInput && !!right.source?.gamepad.buttons[4]?.pressed
    for(const h of hands){
      if(!h.rayPose) continue
      const {buttons,axes}=h.source.gamepad
      const trigger=h.pressed,grip=h.squeezed
      const low=!!buttons[4]?.pressed,high=!!buttons[5]?.pressed
      h.group.quaternion.setFromRotationMatrix(h.pose)
      h.group.visible=true
      const sculpt=brushes.includes(settings.tool)
      const drawing=history.stroke?.brush && history.stroke.hand===h
      h.brush.visible=sculpt || settings.tool===tools.select
      h.brush.material.color.setHex(!sculpt?0x65ff95:settings.tool===brushes[1] && modifier?0xff5870:0xc08aff)
      h.ball.material.opacity=drawing ? .32 : .16
      h.ball.visible=!open && !h.panelInput
      h.beam.visible=open
      h.cone.visible=h.panelInput && h.ready
      if(h.panelInput){
        h.inside.clear()
        h.mirrored.clear()
        h.waitAxis=true
        h.grip=false
        h.trigger=trigger;h.low=low;h.high=high
        continue
      }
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
        if(history.box || (history.stroke && history.stroke.hand!==h)){
          h.inside.clear()
          h.mirrored.clear()
          if(history.stroke?.brush) h.waitAxis=true
          if(grip) h.ready=false
          h.trigger=trigger;h.low=low;h.high=high
          continue
        }
        if(h===right && high && !h.high && !locked && app.mesh) deselect=true
        if(alignment){
          h.ball.scale.setScalar(settings[h.side]/1000)
          if(grip && !h.grip) pressedGrip=h
          if(!locked && trigger && !h.trigger && !modifier && meshAt(app.model.meshes,h.point)<0) deselect=true
          h.grip=grip
          h.trigger=trigger;h.low=low;h.high=high
          continue
        }
        if(h===left && !history.stroke){
          if(low&&!h.low) app.history.apply()
          if(high&&!h.high) app.history.apply(true)
        }
        const axis=axes[3]??axes[1]??0
        if(Math.abs(axis)<=.2) h.waitAxis=false
        if(history.stroke?.brush) h.waitAxis=true
        if(!h.waitAxis && Math.abs(axis)>.2){
          h.radius=T.MathUtils.clamp(h.radius-axis*90*dt,...limits)
          ui.setValue(h.side,Math.round(h.radius))
        }
        const radius=settings[h.side]/1000
        h.ball.scale.setScalar(radius)
        const mesh=app.mesh && !app.mesh.isGroup && !(app.selection?.length>1)?app.mesh:null
        const selecting=mesh && settings.tool===tools.select
        if(mesh && !sculpt && (selecting || !modifier) && !h.grab && !history.grip){
          h.collection=query(mesh,h.point,radius,h.inside,undefined,h.mirrored,selecting)
        }else{
          h.inside.clear()
          h.mirrored.clear()
        }
        if(trigger && !h.trigger && !history.grip && !history.stroke){
          if(mesh && sculpt){
            if(!history.locked && !panels.active && !hands.some(other=>other.squeezed && other.rayPose))
              history.stroke=new SculptStroke(mesh,h,workspace,radius,settings.tool,settings.intensity)
          }else if(selecting && !history.active){
            if(h.inside.size){
              if(!modifier) mesh.selectedVertices.clear()
              history.stroke={hand:h,mesh,vertices:mesh.vertices}
            }else history.box=new SelectionBox(h,app.selection,modifier,workspace,mesh)
          }else if(h.inside.size){
            history.begin(mesh,h,settings.constraint,h.collection?mesh.selectedVertices:h.inside)
            h.inside.clear()
            h.collection=false
          }else if(!history.active){
            const index=meshAt(app.model.meshes,h.point)
            if(index>=0) app.activate(index,modifier)
            else history.box=new SelectionBox(h,app.selection,modifier,workspace)
          }
        }
        if(!history.stroke?.brush && history.stroke?.hand===h && trigger)
          for(const v of h.inside) includeVertex(history.stroke.mesh,v)
        if(h.grab){
          app.history.move(h,workspace,settings.snap?settings.step:0)
          if(!trigger) app.history.end(h)
        }
        h.grip=!history.stroke && !history.box && grip
      }
      h.trigger=trigger;h.low=low;h.high=high
    }
    if(history.stroke){
      const {hand}=history.stroke
      if(hand.trigger || history.stroke.brush===brushes[0]) history.stroke.update?.(dt,modifier)
      if(!hand.trigger){
        history.stroke.finish?.(history)
        history.stroke=null
        if(hand.squeezed) hand.ready=false
        radial.dismiss()
      }
      return hands
    }
    if(history.box){
      const box=history.box
      if(box.mesh) for(const h of hands){
        h.inside.clear()
        h.mirrored.clear()
      }
      if(box.mesh || box.hand.trigger || box.dragging) box.update(app,workspace)
      if(!box.hand.trigger) endBox(false)
      return hands
    }
    const a=left.grip?left:right.grip?right:null
    const b=left.grip && right.grip?right:null
    if(alignment){
      // Resolve both hands before moving anything. Once the view owns a
      // gesture, dropping to one hand only rebases the workspace.
      if(b || !alignment.grab?.hand.grip) alignment.grab=null
      if(b) viewing=true
      if(!viewing && pressedGrip){
        const index=meshAt(app.model.meshes,pressedGrip.point)
        if(index<0) viewing=true
        else alignment.begin(pressedGrip,app.model.meshes[index])
      }
      if(viewing){
        manipulate(a,b||undefined)
        if(!a) viewing=false
      }else if(alignment.grab) alignment.move(alignment.grab.hand)
      else if(deselect) finishAlignment(true)
      return hands
    }
    if(deselect && !a && !history.locked){
      if(app.mesh?.selectedVertices?.size) app.mesh.selectedVertices.clear()
      else app.activate(-1)
    }
    if(!a || open || history.active || app.busy){
      history.endGrip()
      manipulate()
    }else{
      if(!history.grip) history.beginGrip(app.selection?.length>1?app.selection:app.mesh,settings.constraint,settings.snap?settings.step:0,settings.angular)
      if(history.grip.workspace) manipulate(a,b||undefined)
      else history.grip.move(a,b,workspace,modifier)
    }
    return hands
  }
}
