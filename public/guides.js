import * as T from './three/three.module.min.js'

export const guideStyle={
  colors:{X:0xff5361,Y:0x4be485,Z:0x509bff},fill:0xc6d9ef,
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
  function update(mesh,mode){
    root.visible=!!mesh && (mesh.symmetry!=='Off'||mode!=='Free')
    if(!root.visible){lastMesh=null;return}
    // Compose local matrices instead of decomposing matrixWorld. This keeps
    // parent shear intact and excludes presentation-only workspace motion.
    matrix.identity()
    for(let node=mesh.frame;node && node!==workspace;node=node.parent) matrix.premultiply(node.matrix)
    if(mesh===lastMesh && mesh.revision===lastVersion && lastSymmetry===mesh.symmetry &&
       lastMode===mode && matrix.equals(local.matrix)) return
    lastMesh=mesh
    lastVersion=mesh.revision
    lastSymmetry=mesh.symmetry
    lastMode=mode
    local.matrix.copy(matrix)
    local.matrixWorldNeedsUpdate=true
    bounds.makeEmpty()
    for(const part of mesh.parts) bounds.union(part.geometry.boundingBox)
    local.visible=mesh.symmetry!=='Off'
    if(local.visible){
      const {min,max}=bounds
      size.set(Math.max(-min.x,max.x),Math.max(-min.y,max.y),Math.max(-min.z,max.z)).multiplyScalar(style.padding)
      fitPlane(symmetry,mesh.symmetry,size)
      symmetry.material.color.setHex(style.colors[mesh.symmetry])
      outline.material.color.copy(symmetry.material.color)
    }
    movement.visible=mode!=='Free'
    if(!movement.visible) return
    bounds.applyMatrix4(matrix).getCenter(movement.position)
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
    root.removeFromParent()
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
