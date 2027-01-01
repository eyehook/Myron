import {planeTolerance} from './symmetrize.js'
import {localBounds,modelBounds} from './bounds.js'
import * as T from './three/three.module.min.js'

export const guideStyle={
  colors:{X:0xff5361,Y:0x4be485,Z:0x509bff},fill:0xc6d9ef,
  boxFaceColor:0x429eff,boxFaceOpacity:.065,boxEdgeColor:0x57bcff,boxEdgeOpacity:.88,
  alignmentOpacity:.085,alignmentPadding:1.12,
  symmetryOpacity:.13,outlineOpacity:.55,planeOpacity:.095,lineOpacity:.85,
  padding:1.18,arrowLength:.075,arrowRadius:.032
}
const axes=['X','Y','Z']
const unit={X:new T.Vector3(1,0,0),Y:new T.Vector3(0,1,0),Z:new T.Vector3(0,0,1)}

export function guides(workspace){
  const style=guideStyle
  const root=new T.Group(),local=new T.Group(),movement=new T.Group()
  workspace.add(root)
  root.add(local,movement)
  local.matrixAutoUpdate=false
  const planeGeometry=new T.PlaneGeometry()
  const lineGeometry=new T.BufferGeometry().setFromPoints([new T.Vector3(0,-1,0),unit.Y])
  const cone=new T.ConeGeometry(1,1,10)
  const overlay={transparent:true,depthWrite:false}
  function plane(parent,opacity,order){
    const material=new T.MeshBasicMaterial({...overlay,opacity,side:T.DoubleSide})
    material.forceSinglePass=true
    const mesh=new T.Mesh(planeGeometry,material)
    mesh.renderOrder=order
    parent.add(mesh)
    return mesh
  }
  const symmetry=plane(local,style.symmetryOpacity,1)
  symmetry.material.depthTest=false
  const outline=new T.LineLoop(new T.BufferGeometry().setFromPoints([
    new T.Vector3(-.5,-.5,0),new T.Vector3(.5,-.5,0),
    new T.Vector3(.5,.5,0),new T.Vector3(-.5,.5,0)
  ]),new T.LineBasicMaterial({...overlay,depthTest:false,opacity:style.outlineOpacity}))
  outline.renderOrder=2
  symmetry.add(outline)
  // Borrow render buffers under the editor guide, outside the GLB scene.
  const highlight=new T.ShaderMaterial({...overlay,side:T.DoubleSide,
    polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
    uniforms:{direction:{value:new T.Vector3()},tint:{value:new T.Color()},epsilon:{value:planeTolerance}},
    vertexShader:`uniform vec3 direction;
      uniform float epsilon;
      varying float distanceToPlane;
      void main(){
        float d=dot(position,direction);
        distanceToPlane=abs(d)<=epsilon?0.0:d;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
      }`,
    fragmentShader:`uniform vec3 tint;
      varying float distanceToPlane;
      void main(){
        if(distanceToPlane<0.0) discard;
        gl_FragColor=vec4(tint,0.62);
        #include <colorspace_fragment>
      }`})
  highlight.forceSinglePass=true
  const surfaces=new T.Group()
  let shown=null
  function showSource(mesh,option){
    if(shown===option && (!option || mesh===lastMesh && mesh.revision===lastVersion)) return
    shown=option
    surfaces.clear()
    surfaces.removeFromParent()
    if(!option) return
    highlight.uniforms.direction.value.copy(unit[option.axis]).multiplyScalar(option.sign)
    highlight.uniforms.tint.value.setHex(style.colors[option.axis])
    for(const part of mesh.parts) if(part.geometry.index.count)
      surfaces.add(new T.Mesh(part.geometry,highlight))
    local.add(surfaces)
  }
  const fill=plane(movement,style.planeOpacity,2)
  fill.material.color.setHex(style.fill)
  const arrows=axes.map(axis=>{
    const group=new T.Group()
    group.quaternion.setFromUnitVectors(unit.Y,unit[axis])
    movement.add(group)
    const options={...overlay,color:style.colors[axis],opacity:style.lineOpacity,depthTest:false}
    const line=new T.Line(lineGeometry,new T.LineBasicMaterial(options))
    const material=new T.MeshBasicMaterial(options)
    const top=new T.Mesh(cone,material),bottom=new T.Mesh(cone,material)
    bottom.rotation.x=Math.PI
    line.renderOrder=top.renderOrder=bottom.renderOrder=3
    group.add(line,top,bottom)
    return {axis,group,line,top,bottom}
  })
  const bounds=new T.Box3(),size=new T.Vector3(),matrix=new T.Matrix4()
  let lastMesh,lastVersion,lastSymmetry,lastMode
  function fitPlane(plane,axis,extent){
    plane.quaternion.setFromUnitVectors(unit.Z,unit[axis])
    const x=axis==='X'?extent.z:extent.x
    const y=axis==='Y'?extent.z:extent.y
    const min=Math.max(extent.x,extent.y,extent.z,1e-6)*.12
    plane.scale.set(Math.max(min,x)*2,Math.max(min,y)*2,1)
  }
  const pool=[],box=new T.Box3(),center=new T.Vector3()
  const cube=new T.BoxGeometry(),edges=new T.EdgesGeometry(cube)
  const volume=new T.Mesh(cube,new T.MeshBasicMaterial({...overlay,side:T.DoubleSide,
    color:style.boxFaceColor,opacity:style.boxFaceOpacity}))
  volume.material.forceSinglePass=true
  const border=new T.LineSegments(edges,new T.LineBasicMaterial({...overlay,depthTest:false,
    color:style.boxEdgeColor,opacity:style.boxEdgeOpacity}))
  border.renderOrder=3
  volume.add(border)
  volume.visible=false
  const lines=[0xffffff,0xffff00].map(color=>new T.LineBasicMaterial({...overlay,color,depthTest:false}))
  let count=0,lastPreview=null
  function boxes(list,mode,preview=null){
    const n=list?.length??0
    let dirty=n!==count || mode!==lastMode || preview!==lastPreview
    lastPreview=preview
    for(let i=n;i<count;i++){
      pool[i].line.visible=false
      pool[i].mesh=null
    }
    count=n
    if(!n) return
    for(let i=0;i<n;i++){
      if(!pool[i]){
        const line=new T.LineSegments(edges,lines[0])
        line.matrixAutoUpdate=false
        root.add(line)
        pool.push({line,frame:new T.Matrix4(),bounds:new T.Box3()})
      }
      const entry=pool[i],mesh=list[i],{line,frame}=entry
      line.visible=true
      line.material=lines[+(i===n-1)]
      line.renderOrder=i===n-1?5:4
      matrix.identity()
      for(let node=mesh.frame;node && node!==workspace;node=node.parent) matrix.premultiply(node.matrix)
      if(entry.mesh===mesh && entry.version===mesh.revision && frame.equals(matrix)) continue
      dirty=true
      entry.mesh=mesh
      entry.version=mesh.revision
      frame.copy(matrix)
      localBounds(mesh,box)
      box.getCenter(center)
      box.getSize(size)
      line.matrix.makeTranslation(center).scale(size).premultiply(frame)
      line.matrixWorldNeedsUpdate=true
      if(mesh.isGroup) modelBounds(mesh,frame,entry.bounds)
      else entry.bounds.copy(box).applyMatrix4(frame)
    }
    if(!dirty) return
    lastMesh=null
    lastMode=mode
    root.visible=true
    local.visible=false
    bounds.makeEmpty()
    for(let i=0;i<n;i++) bounds.union(pool[i].bounds)
    if(preview){
      movement.visible=false
      const key=preview.toLowerCase()
      showPlane(0,preview,bounds,pool[n-1].bounds.getCenter(center)[key])
    }else guide(mode)
  }
  const planes=[]
  let session
  function showPlane(index,axis,extent,coordinate){
    const sheet=planes[index]??=plane(root,style.alignmentOpacity,1)
    const key=axis.toLowerCase()
    extent.getSize(size).multiplyScalar(style.alignmentPadding/2)
    size[key]=0
    sheet.visible=true
    sheet.material.color.setHex(style.colors[axis])
    extent.getCenter(sheet.position)[key]=coordinate
    fitPlane(sheet,axis,size)
  }
  function alignmentPlanes(next){
    if(next===session) return
    session=next
    for(const sheet of planes) if(sheet) sheet.visible=false
    if(!next) return
    const {axis,coordinates,bounds}=next
    for(let i=0;i<3;i++){
      if(i && coordinates[i]===coordinates[i-1]) continue
      showPlane(i,axis,bounds,coordinates[i])
    }
  }
  let lastSelection
  function update(mesh,mode,alignment=null,gesture=null,preview=null,source=null){
    if(!mesh || Array.isArray(mesh) || alignment || gesture) source=null
    showSource(mesh,source)
    if(source) mode='Free'
    const axis=source?.axis??mesh?.symmetry
    volume.visible=!!gesture?.dragging
    if(volume.visible){
      if(!volume.parent) workspace.add(volume)
      gesture.bounds.getCenter(volume.position)
      gesture.bounds.getSize(volume.scale)
    }
    if(gesture?.mesh) gesture=null
    if(gesture && lastSelection===mesh) return
    lastSelection=gesture?mesh:null
    if(alignment || gesture || !Array.isArray(mesh) || mesh.length<2) preview=null
    if(lastPreview && !preview) planes[0].visible=false
    alignmentPlanes(alignment)
    if(gesture){
      if(!mesh.length) mesh=null
      mode='Free'
    }
    if(alignment) mode='Free'
    if(Array.isArray(mesh)) return boxes(mesh,mode,preview)
    if(count) boxes(null,mode)
    root.visible=!!mesh && (axis!=='Off'||mode!=='Free')
    if(!root.visible){lastMesh=null;return}
    // Compose local matrices instead of decomposing matrixWorld. This keeps
    // parent shear intact and excludes presentation-only workspace motion.
    matrix.identity()
    for(let node=mesh.frame;node && node!==workspace;node=node.parent) matrix.premultiply(node.matrix)
    if(mesh===lastMesh && mesh.revision===lastVersion && lastSymmetry===axis &&
       lastMode===mode && matrix.equals(local.matrix)) return
    lastMesh=mesh
    lastVersion=mesh.revision
    lastSymmetry=axis
    lastMode=mode
    local.matrix.copy(matrix)
    local.matrixWorldNeedsUpdate=true
    localBounds(mesh,bounds)
    local.visible=axis!=='Off'
    if(local.visible){
      const {min,max}=bounds
      size.set(Math.max(-min.x,max.x),Math.max(-min.y,max.y),Math.max(-min.z,max.z)).multiplyScalar(style.padding)
      fitPlane(symmetry,axis,size)
      symmetry.material.color.setHex(style.colors[axis])
      outline.material.color.copy(symmetry.material.color)
    }
    bounds.applyMatrix4(matrix)
    guide(mode)
  }
  function guide(mode){
    movement.visible=mode!=='Free'
    if(!movement.visible) return
    bounds.getCenter(movement.position)
    bounds.getSize(size).multiplyScalar(style.padding/2)
    const span=Math.max(size.x,size.y,size.z,1e-6)
    fill.visible=mode.length===2
    if(fill.visible) fitPlane(fill,mode==='XY'?'Z':mode==='XZ'?'Y':'X',size)
    for(const {axis,group,line,top,bottom} of arrows){
      group.visible=mode.includes(axis)
      if(!group.visible) continue
      const extent=Math.max(size[axis.toLowerCase()],span*.25)
      const length=span*style.arrowLength,radius=span*style.arrowRadius
      line.scale.y=extent
      top.scale.set(radius,length,radius)
      bottom.scale.copy(top.scale)
      top.position.y=extent+length/2
      bottom.position.y=-top.position.y
    }
  }
  function dispose(){
    lastMesh=null
    highlight.dispose()
    root.removeFromParent()
    for(const sheet of planes) sheet?.material.dispose()
    volume.removeFromParent()
    volume.material.dispose()
    border.material.dispose()
    cube.dispose()
    edges.dispose()
    for(const material of lines) material.dispose()
    pool.length=0
    planeGeometry.dispose()
    lineGeometry.dispose()
    cone.dispose()
    symmetry.material.dispose()
    outline.geometry.dispose()
    outline.material.dispose()
    fill.material.dispose()
    for(const {line,top} of arrows){
      line.material.dispose()
      top.material.dispose()
    }
  }
  return {update,dispose}
}
