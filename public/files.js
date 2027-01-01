import {authored} from './materials.js'
import * as T from './three/three.module.min.js'
import {GLTFLoader} from './three/GLTFLoader.js'
import {GLTFExporter} from './three/GLTFExporter.js'
import {MeshData} from './mesh.js'

export const samples={
  Cube:()=>new T.BoxGeometry(),
  Plane:()=>new T.PlaneGeometry(1,1,16,16),
  Sphere:()=>new T.SphereGeometry(.5,32,20),
  Cylinder:()=>new T.CylinderGeometry(.4,.4,1,24,4)
}
async function api(path,options){
  const response=await fetch('/api/'+path,options)
  if(!response.ok) throw Error('Server error '+response.status)
  return response
}
export const list=async()=> (await api('imports')).json()
export async function load(name){
  if(name==='Empty') return {scene:new T.Group(),meshes:[]}
  if(Object.hasOwn(samples,name)){
    const scene=new T.Group()
    const mesh=new T.Mesh(samples[name](),new T.MeshStandardMaterial({color:0x7298ba,side:T.DoubleSide}))
    mesh.name=name
    scene.add(mesh)
    return prepare({scene})
  }
  const data=await (await api('imports/'+encodeURIComponent(name))).arrayBuffer()
  const manager=new T.LoadingManager()
  manager.setURLModifier(url=>{
    if(!/^(blob:|data:)/.test(url)) throw Error('Embed GLB resources')
    return url
  })
  return prepare(await new GLTFLoader(manager).parseAsync(data,''))
}
export function prepare({scene,parser,animations=[]}){
  if(animations.length) throw Error('Animation unsupported')
  scene.updateMatrixWorld(true)
  const groups=new Map()
  scene.traverse(o=>{
    if(o.isLine||o.isPoints||o.isSkinnedMesh||o.isInstancedMesh||o.morphTargetInfluences)
      throw Error('Static triangles only')
    if(!o.isMesh) return
    if(!o.matrixWorld.determinant() || !o.geometry.attributes.position?.count) throw Error('Invalid mesh')
    const id=parser?.associations.get(o)?.meshes
    const parent=o.parent
    const key=id!=null && parser.associations.get(parent)?.meshes===id ? parent:o
    if(!groups.has(key)) groups.set(key,[])
    groups.get(key).push(o)
  })
  if(!groups.size) throw Error('No triangle meshes')
  return {scene,meshes:Array.from(groups,([node,parts])=>new MeshData(parts,node))}
}
export function encode(scene){
  // Pass only the imported root. GLTFExporter uses local matrices.
  // r170 writes wireframe materials as LINES. Isolate display state on export.
  const root=scene.clone()
  const materials=new Map()
  function solid(m){
    m=authored(m)
    if(!m.wireframe) return m
    if(!materials.has(m)){
      const copy=m.clone()
      copy.wireframe=false
      materials.set(m,copy)
    }
    return materials.get(m)
  }
  root.traverse(o=>{
    // A discarded material primitive can still be a transform parent.
    if(o.isMesh && !o.geometry.index?.count && !o.geometry.attributes.position.count) o.isMesh=false
    if(o.isMesh) o.material=Array.isArray(o.material)?o.material.map(solid):solid(o.material)
  })
  return new GLTFExporter().parseAsync(root,{binary:true,onlyVisible:false})
}
export async function save(scene,name){
  const filename=(!name||name==='Empty'?'Myron':name).replace(/\.glb$/i,'')+'_edited.glb'
  return (await api('exports/'+encodeURIComponent(filename),{method:'POST',headers:{'Content-Type':'model/gltf-binary'},body:await encode(scene)})).text()
}
