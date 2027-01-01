import {Matrix3,Matrix4,Vector3} from './three/three.module.min.js'

export const brushes=['Soft Grab','Inflate / Deflate','Smooth']
export const rates={inflate:.12,smooth:14,step:1/60,catchUp:2}

export function eligible(mesh,v){
  const selected=mesh.selectedVertices
  return !selected.size || selected.has(v) || selected.has(mesh.vertices[mesh.pairs?.[v.id]])
}

const scratch=new WeakMap()
function buffers(vertices){
  if(!scratch.has(vertices)){
    const n=vertices.length
    scratch.set(vertices,{distance:new Float64Array(n),targets:new Uint32Array(n),
      weights:new Float64Array(n),moves:new Float64Array(n*3),mask:new Uint8Array(n)})
  }
  return scratch.get(vertices)
}

// One owner per editor. Dense scratch belongs to the current topology, while
// history only retains the sparse set actually moved during this stroke.
export class SculptStroke {
  constructor(mesh,hand,workspace,radius,brush,intensity){
    const {vertices,pairs}=mesh
    Object.assign(this,buffers(vertices),{mesh,vertices,pairs,hand,radius,brush,strength:intensity/100})
    this.axis=mesh.symmetry.toLowerCase()
    this.start=hand.point.clone()
    this.world=mesh.frame.matrixWorld.clone()
    const model=new Matrix4().copy(workspace.matrixWorld).invert().multiply(this.world)
    this.toLocal=new Matrix3().setFromMatrix4(model).invert()
    this.normal=this.toLocal.clone().transpose()
    this.fromWorld=new Matrix3().setFromMatrix4(this.world).invert()
    this.before=new Map()
    this.changed=new Set()
    this.delta=new Vector3()
    this.temp=new Vector3()
    this.next=new Vector3()
    for(const v of vertices) this.mask[v.id]=eligible(mesh,v)
    if(brush===brushes[0]) this.target()
  }
  target(){
    const {vertices,mask,distance,world,temp,hand,radius,pairs}=this
    for(let i=0;i<vertices.length;i++){
      distance[i]=mask[i]?temp.copy(vertices[i].p).applyMatrix4(world).distanceToSquared(hand.point):Infinity
    }
    this.count=0
    for(let i=0;i<vertices.length;i++){
      const d=distance[i],j=pairs?.[i]
      if(d>=radius*radius) continue
      if(j>=0 && (distance[j]<d || (distance[j]===d && vertices[j].logicalId<vertices[i].logicalId))) continue
      const t=Math.sqrt(d)/radius
      this.targets[this.count]=i
      this.weights[this.count++]=(1-t)*(1-t)*(1+2*t)*this.strength
    }
  }
  write(v,delta,grab){
    const original=this.before.get(v)
    const p=this.next.copy(grab && original?original:v.p).add(delta)
    if(p.equals(v.p) || !Number.isFinite(p.lengthSq())) return
    if(!original) this.before.set(v,v.p.clone())
    v.p.copy(p)
    this.changed.add(v)
  }
  step(dt,reverse,grab){
    const {vertices,pairs,axis,delta,temp,moves,targets,weights}=this
    if(grab) temp.subVectors(this.hand.point,this.start).applyMatrix3(this.fromWorld)
    else this.target()
    for(let k=0;k<this.count;k++){
      const v=vertices[targets[k]],weight=weights[k]
      if(grab) delta.copy(temp).multiplyScalar(weight)
      else if(this.brush===brushes[1]){
        delta.setScalar(0)
        for(const face of v.faces) delta.add(face.normal)
        if(delta.lengthSq()<1e-30) delta.setScalar(0)
        delta.applyMatrix3(this.normal).normalize().multiplyScalar((reverse?-1:1)*rates.inflate*weight*dt).applyMatrix3(this.toLocal)
      }else{
        delta.setScalar(0)
        for(const n of v.neighbors) delta.add(n.p)
        if(v.neighbors.size) delta.divideScalar(v.neighbors.size).sub(v.p).multiplyScalar(-Math.expm1(-rates.smooth*weight*dt))
      }
      if(pairs?.[v.id]===v.id) delta[axis]=0
      delta.toArray(moves,k*3)
    }
    for(let k=0;k<this.count;k++){
      const i=targets[k],j=pairs?.[i]
      delta.fromArray(moves,k*3)
      this.write(vertices[i],delta,grab)
      if(j>=0 && j!==i){
        delta[axis]*=-1
        this.write(vertices[j],delta,grab)
      }
    }
  }
  update(dt,reverse=false){
    if(!this.strength) return
    this.changed.clear()
    if(this.brush===brushes[0]) this.step(0,false,true)
    else for(let i=0;i<rates.catchUp && dt>0;i++,dt-=rates.step){
      if(i && this.brush===brushes[1]) this.mesh.updateFaces(this.changed)
      this.step(Math.min(dt,rates.step),reverse,false)
    }
    if(this.changed.size) this.mesh.sync(this.changed)
  }
  finish(history){
    if(this.mesh.vertices!==this.vertices) return
    const edits=[]
    for(const [v,before] of this.before) if(!before.equals(v.p))
      edits.push({id:v.id,before,after:v.p.clone()})
    if(edits.length) history.record({mesh:this.mesh,edits})
  }
}
