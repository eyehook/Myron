import {FrontSide,DoubleSide} from './three/three.module.min.js'

// Keep the original material outside the display overrides. Cloning a standard
// material shares its textures. Only editable parts ever receive these copies.
const originals=new WeakMap()
export const authored=m=>originals.get(m)??m

export function displaySurfaces(model,{wire,cull}){
  const copies=new Map(),side=cull?FrontSide:DoubleSide
  function display(material){
    if(!originals.has(material)){
      if(!copies.has(material)){
        const copy=material.clone()
        if(material.transparent && material.side!==DoubleSide) copy.forceSinglePass=true
        originals.set(copy,material)
        copies.set(material,copy)
      }
      material=copies.get(material)
    }
    if(material.side!==side || material.wireframe!==wire){
      material.side=side
      material.wireframe=wire
      material.needsUpdate=true
    }
    return material
  }
  for(const mesh of model.meshes) for(const part of mesh.parts)
    part.material=Array.isArray(part.material)?part.material.map(display):display(part.material)
}
