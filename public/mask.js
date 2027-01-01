import {BufferAttribute} from './three/three.module.min.js'
import {eligible} from './sculpt.js'

// Borrow the color input only during rendering. The editor, topology commands
// and exporter always see the original attributes and display materials.
export class MaskDisplay {
  rows=[]
  prepare(mesh){
    if(!mesh?.selectedVertices.size) mesh=null
    if(this.mesh===mesh && (!mesh || (this.vertices===mesh.vertices &&
      this.size===mesh.selectedVertices.size && this.pairs===mesh.pairs &&
      this.rows.every(row=>row.source===row.part.material &&
        row.wire===row.sample.wireframe && row.side===row.sample.side)))) return
    this.dispose()
    if(!mesh) return
    this.mesh=mesh
    this.vertices=mesh.vertices
    this.size=mesh.selectedVertices.size
    this.pairs=mesh.pairs
    const colors=new Map()
    for(const part of mesh.parts){
      const g=part.geometry,original=g.attributes.color,source=part.material
      const sample=Array.isArray(source)?source[0]:source
      const color=new BufferAttribute(new Float32Array(g.attributes.position.count*4).fill(1),4)
      colors.set(g,color)
      const tint=m=>{
        const copy=m.clone()
        copy.vertexColors=true
        return copy
      }
      const material=Array.isArray(source)?source.map(tint):tint(source)
      this.rows.push({part,g,source,sample,side:sample.side,wire:sample.wireframe,material,color,original})
    }
    for(const v of mesh.vertices){
      const f=eligible(mesh,v)?1:.53
      for(const {g,i} of v.slots){
        const a=g.attributes.color
        colors.get(g).setXYZW(i,f*(a?.getX(i)??1),f*(a?.getY(i)??1),f*(a?.getZ(i)??1),a?.itemSize===4?a.getW(i):1)
      }
    }
  }
  attach(){
    for(const row of this.rows){
      row.part.material=row.material
      row.g.setAttribute('color',row.color)
    }
  }
  detach(){
    for(const row of this.rows){
      row.part.material=row.source
      if(row.original) row.g.setAttribute('color',row.original)
      else row.g.deleteAttribute('color')
    }
  }
  dispose(){
    for(const row of this.rows) for(const m of [row.material].flat()) m.dispose()
    this.mesh=null
    this.rows.length=0
  }
}
