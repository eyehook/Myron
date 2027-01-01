import * as T from './three/three.module.min.js'
export const steps=[.01,.025,.05,.1,.25,.5,1]
export const tools={transform:'Vertex Transform',select:'Vertex Select'}
export const settings={intensity:50,tool:tools.transform,constraint:'Free',angular:15,step:.1,extent:2,opacity:.35,major:5,grid:true,XY:false,XZ:true,YZ:false,snap:false,markers:true,size:4,wire:false,cull:false,left:35,right:35}
export const limits=[5,200]
export const workspace=new T.Group(),grid=new T.Group()
workspace.add(grid)
export function rebuild(){
  for(const line of [...grid.children]){
    line.geometry.dispose()
    line.material.dispose()
    grid.remove(line)
  }
  const {step,extent,opacity,major}=settings
  grid.visible=settings.grid
  const n=Math.floor(extent/step), d=n*step
  for(const plane of ['XZ','XY','YZ']) if(settings[plane]){
    const points=[],colors=[]
    for(let i=-n;i<=n;i++){
      const x=i*step, c=new T.Color(i===0?0x4ddded:i%major?0x506578:0xabc5da)
      points.push(-d,0,x,d,0,x,x,0,-d,x,0,d)
      for(let j=0;j<4;j++) colors.push(c.r,c.g,c.b)
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const line=new T.LineSegments(g,new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity,depthWrite:false}))
    if(plane==='XY') line.rotation.x=Math.PI/2
    if(plane==='YZ') line.rotation.z=Math.PI/2
    grid.add(line)
  }
}
export function reset(model,viewer){
  // Measure in model space even after a previous workspace gesture.
  workspace.position.setScalar(0)
  workspace.quaternion.identity()
  workspace.scale.setScalar(1)
  workspace.updateMatrixWorld(true)
  const box=new T.Box3().setFromObject(model)
  const size=box.getSize(new T.Vector3())
  const scale=T.MathUtils.clamp(.45/(Math.max(...size.toArray())||1),.000001,1e6)
  const target=new T.Vector3(0,1.28,-.58)
  if(viewer){
    target.set(0,0,-1).applyMatrix4(viewer)
    target.y-=.5
    // Face the viewer horizontally while keeping the modeling grid level.
    workspace.rotation.y=Math.atan2(viewer.elements[8],viewer.elements[10])
  }
  workspace.scale.setScalar(scale)
  box.getCenter(workspace.position).multiplyScalar(-scale).applyQuaternion(workspace.quaternion).add(target)
  workspace.updateMatrixWorld(true)
  baseline=null
}
let baseline=null
const x=new T.Vector3(),y=x.clone(),z=x.clone(),m=new T.Matrix4()
export function manipulate(a,b){
  if(!a){baseline=null;return}
  m.copy(a.pose)
  if(b){
    x.subVectors(b.point,a.point)
    const length=x.length()
    if(length<.025){baseline=null;return}
    x.normalize()
    y.set(0,1,0).transformDirection(a.pose).add(z.set(0,1,0).transformDirection(b.pose))
    z.crossVectors(x,y)
    if(z.lengthSq()<.001){baseline=null;return}
    z.normalize()
    y.crossVectors(z,x)
    m.makeBasis(x,y,z).multiplyScalar(length).setPosition(y.addVectors(a.point,b.point).multiplyScalar(.5))
    m.elements[15]=1
  }
  if(baseline?.a!==a || baseline.b!==b){
    workspace.updateMatrix()
    baseline={a,b,relative:m.clone().invert().multiply(workspace.matrix)}
    return
  }
  m.multiply(baseline.relative)
  const s=m.getMaxScaleOnAxis()
  if(s>=1e-6 && s<=1e6) m.decompose(workspace.position,workspace.quaternion,workspace.scale)
}
const matrix=new T.Matrix4(), color=new T.Color(), pos=new T.Vector3()
export function markers(scene,mesh){
  const dots=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshBasicMaterial(),mesh.vertices.length)
  dots.frustumCulled=false
  scene.add(dots)
  const last=new T.Matrix4().multiplyScalar(0)
  let size=0
  return {
    hide(){dots.visible=false},
    dispose(){scene.remove(dots);dots.dispose();dots.geometry.dispose();dots.material.dispose()},
    draw(hands){
      dots.visible=workspace.visible && settings.markers
      if(!dots.visible){size=0;return}
      const world=mesh.frame.matrixWorld
      const update=size!==settings.size||!last.equals(world)
      size=settings.size
      last.copy(world)
      const initialized=!!dots.instanceColor
      let colors=false,positions=false
      const r=size/1000
      matrix.makeScale(r,r,r)
      const left=hands[0].inside,right=hands[1].inside
      const collection=hands.some(h=>h.collection && h.inside.size)
      for(const v of mesh.vertices){
        const mirrorLeft=hands[0].mirrored?.has(v),mirrorRight=hands[1].mirrored?.has(v)
        const direct=(left.has(v)&&!mirrorLeft)||(right.has(v)&&!mirrorRight)
        const state=v.owner?(v.mirrored?0xd98aff:0xff526b):direct?0xffdc51:(mirrorLeft||mirrorRight)?0x8495ff:
          mesh.selectedVertices.has(v)?(collection?0xffab46:0x49ff88):0x68f6ff
        if(!initialized||state!==v.color){
          dots.setColorAt(v.id,color.setHex(state))
          colors=true
          v.color=state
        }
        if(update||v.lastX!==v.p.x||v.lastY!==v.p.y||v.lastZ!==v.p.z){
          dots.setMatrixAt(v.id,matrix.setPosition(pos.copy(v.p).applyMatrix4(world)))
          positions=true
          v.lastX=v.p.x;v.lastY=v.p.y;v.lastZ=v.p.z
        }
      }

      if(colors) dots.instanceColor.needsUpdate=true
      if(positions) dots.instanceMatrix.needsUpdate=true
    }
  }
}
