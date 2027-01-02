import * as T from './three/three.module.min.js'
import {MeshData} from './mesh.js'

export const primitives={
  Cube:{size:1},
  Sphere:{radius:.5,columns:12,rows:8},
  Cone:{radius:.5,height:1,segments:12},
  Cylinder:{radius:.5,height:1,segments:12},
  Pyramid:{size:1,height:1},
  Torus:{radius:.35,tube:.15,columns:16,rows:8},
  Icosphere:{radius:.5,level:5}
}

// Logical points are defined once. Render slots may split at UVs and hard edges.
function geometry(type){
  const p=primitives[type],points=[],ids=[],positions=[],normals=[],uv=[],indices=[]
  function point(x,y,z){
    points.push(new T.Vector3(x,y,z))
    return points.length-1
  }
  function slot(id,u,v,n){
    positions.push(...points[id].toArray())
    normals.push(...n.toArray())
    uv.push(u,v)
    ids.push(id)
    return ids.length-1
  }
  function face(a,b,c,d){
    const n=new T.Triangle(points[a],points[b],points[c]).getNormal(new T.Vector3())
    const i=slot(a,0,0,n),j=slot(b,1,0,n),k=slot(c,d==null ? .5 : 1,1,n)
    indices.push(i,j,k)
    if(d!=null) indices.push(i,k,slot(d,0,1,n))
  }
  if(type==='Cube'||type==='Pyramid'){
    const r=p.size/2,h=(p.height??p.size)/2
    for(const y of type==='Cube'?[-h,h]:[-h]){
      point(-r,y,r);point(r,y,r);point(r,y,-r);point(-r,y,-r)
    }
    face(3,2,1,0)
    if(type==='Cube') face(4,5,6,7)
    else point(0,h,0)
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      if(type==='Cube') face(i,j,j+4,i+4)
      else face(i,j,4)
    }
  }else if(type==='Icosphere'){
    const phi=(1+Math.sqrt(5))/2
    for(const xyz of [[-1,phi,0],[1,phi,0],[-1,-phi,0],[1,-phi,0],
      [0,-1,phi],[0,1,phi],[0,-1,-phi],[0,1,-phi],
      [phi,0,-1],[phi,0,1],[-phi,0,-1],[-phi,0,1]])
      points.push(new T.Vector3(...xyz).setLength(p.radius))
    let faces=[[0,11,5],[0,5,1],[0,1,7],[0,7,10],[0,10,11],
      [1,5,9],[5,11,4],[11,10,2],[10,7,6],[7,1,8],
      [3,9,4],[3,4,2],[3,2,6],[3,6,8],[3,8,9],
      [4,9,5],[2,4,11],[6,2,10],[8,6,7],[9,8,1]]
    for(let level=0;level<p.level;level++){
      const edges=new Map(),next=[]
      function midpoint(a,b){
        const key=Math.min(a,b)+':'+Math.max(a,b)
        if(!edges.has(key)) edges.set(key,points.push(points[a].clone().add(points[b]).setLength(p.radius))-1)
        return edges.get(key)
      }
      for(const [a,b,c] of faces){
        const x=midpoint(a,b),y=midpoint(b,c),z=midpoint(c,a)
        next.push([a,x,z],[b,y,x],[c,z,y],[x,y,z])
      }
      faces=next
    }
    // The meridian follows subdivision edges. Split its slots and center
    // each polar triangle's tip between its two non-polar longitudes.
    const slots=new Map()
    for(const face of faces){
      const left=face.some(i=>points[i].x<0)
      const us=face.map(i=>{
        const {x,z}=points[i]
        return x===0 && z<0?(left?0:1):.5+Math.atan2(x,z)/(2*Math.PI)
      })
      face.forEach((id,k)=>{
        const n=points[id].clone().normalize()
        const u=n.x===0 && n.z===0?(us[(k+1)%3]+us[(k+2)%3])/2:us[k]
        const key=id+':'+u
        if(!slots.has(key)) slots.set(key,slot(id,u,.5+Math.asin(n.y)/Math.PI,n))
        indices.push(slots.get(key))
      })
    }
  }else if(type==='Cone'||type==='Cylinder'){
    const {segments:n,radius:r,height:h}=p
    const top=point(0,h/2,0),center=point(0,-h/2,0)
    const down=new T.Vector3(0,-1,0),base=slot(center,.5,.5,down),rim=[],corners=[]
    const cylinder=type==='Cylinder',upper=[],lid=[]
    const up=new T.Vector3(0,1,0),cap=cylinder?slot(top,.5,.5,up):null
    for(let i=0;i<n;i++){
      const angle=2*Math.PI*i/n,x=Math.sin(angle),z=Math.cos(angle)
      const id=point(r*x,-h/2,r*z)
      corners.push(id)
      rim.push(slot(id,(x+1)/2,(z+1)/2,down))
      if(cylinder){
        upper.push(point(r*x,h/2,r*z))
        lid.push(slot(upper[i],(x+1)/2,(1-z)/2,up))
      }
    }
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      if(cylinder){
        face(corners[i],corners[j],upper[j],upper[i])
        indices.push(cap,lid[i],lid[j])
      }else face(corners[i],corners[j],top)
      indices.push(base,rim[j],rim[i])
    }
  }else{
    const {columns,rows,radius}=p,torus=type==='Torus'
    const grid=[]
    for(let j=0;j<=rows;j++){
      const v=j/rows,angle=torus?v*2*Math.PI:(v-.5)*Math.PI
      const ring=torus?radius+p.tube*Math.cos(angle):radius*Math.cos(angle)
      const y=(torus?p.tube:radius)*Math.sin(angle)
      const row=[]
      const pole=!torus && (j===0||j===rows)
      if(pole){
        // Each cap triangle has its own UV midpoint at the same logical pole.
        const id=point(0,y,0),normal=points[id].clone().normalize()
        for(let i=0;i<columns;i++) row[i+(j===0?0:1)]=slot(id,(i+.5)/columns,v,normal)
      }else for(let i=0;i<=columns;i++){
        const u=i/columns,a=u*2*Math.PI,x=Math.sin(a),z=Math.cos(a)
        let id
        if(torus && j===rows) id=ids[grid[0][i]]
        else if(i===columns) id=ids[row[0]]
        else id=point(ring*x,y,ring*z)
        const normal=torus?new T.Vector3(x*Math.cos(angle),Math.sin(angle),z*Math.cos(angle)):points[id].clone().normalize()
        row.push(slot(id,u,v,normal))
      }
      grid.push(row)
      if(!j) continue
      const prev=grid[j-1]
      for(let i=0;i<columns;i++){
        if(torus||j>1) indices.push(prev[i],prev[i+1],row[i+1])
        if(torus||j<rows) indices.push(prev[i],row[i+1],row[i])
      }
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(indices)
  return {g,ids}
}

export function createPrimitive(type,model){
  const {g,ids}=geometry(type)
  const node=new T.Mesh(g,new T.MeshStandardMaterial({color:0xbac2cb,side:T.DoubleSide}))
  node.name=type
  for(let i=1;model.scene.getObjectByName(node.name);i++) node.name=type+'.'+String(i).padStart(3,'0')
  return new MeshData([node],node,ids)
}

// Undo runs after all later edits have been reversed. Keep the actual mesh
// detached for redo so its topology, material and vertex references survive.
export function addPrimitive(app,type){
  const {model}=app
  const previous=app.selection??app.mesh
  const created=createPrimitive(type,model)
  const {scene,meshes}=model
  function setPresent(present){
    if(present){
      scene.add(created.node)
      meshes.push(created)
      created.node.updateWorldMatrix(true,false)
    }else{
      scene.remove(created.node)
      meshes.splice(meshes.indexOf(created),1)
    }
    app.refreshMeshes(present?created:previous)
  }
  setPresent(true)
  app.history.record({created,replay:setPresent})
}
