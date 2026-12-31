import test from 'node:test'
import assert from 'node:assert/strict'
import {Quaternion,Vector3} from './public/three/three.module.min.js'
import {rotationGrid,snapTurn} from './public/edit.js'

const axes={X:new Vector3(1,0,0),Y:new Vector3(0,1,0),Z:new Vector3(0,0,1)}

// Frozen v0.7.14 reference. Keep its normalization, ordering and tie tolerance.

function exhaustiveGrid(increment){
  const n=Math.round(2*Math.PI/increment)
  const grid=new Float64Array(4*n*n*(n/2+1))
  const x=new Quaternion(),xy=new Quaternion(),xyz=new Quaternion()
  let offset=0
  for(let i=0;i<n;i++){
    x.setFromAxisAngle(axes.X,i*increment)
    for(let j=-n/4;j<=n/4;j++){
      xy.setFromAxisAngle(axes.Y,j*increment).premultiply(x)
      for(let k=0;k<n;k++){
        xyz.setFromAxisAngle(axes.Z,k*increment).premultiply(xy).normalize().toArray(grid,offset)
        offset+=4
      }
    }
  }
  return grid
}

function exhaustive(target,grid,start,startInverse){
  target.multiply(start)
  let best=-1,score=Math.abs(target.dot(start))
  const {x,y,z,w}=target
  for(let i=0;i<grid.length;i+=4){
    const d=Math.abs(x*grid[i]+y*grid[i+1]+z*grid[i+2]+w*grid[i+3])
    if(d>score+1e-12){
      score=d
      best=i
    }
  }
  return best<0?target.identity():target.fromArray(grid,best).multiply(startInverse)
}

function samples(count){
  let seed=713
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  function orientation(){
    const u=rand(),v=2*Math.PI*rand(),w=2*Math.PI*rand()
    return new Quaternion(Math.sqrt(1-u)*Math.sin(v),Math.sqrt(1-u)*Math.cos(v),
      Math.sqrt(u)*Math.sin(w),Math.sqrt(u)*Math.cos(w))
  }
  return Array.from({length:count},()=>{
    const start=orientation()
    return [orientation(),start,start.clone().invert()]
  })
}

const cases=samples(10000)
for(const degrees of [15,30,45]){
  const step=degrees*Math.PI/180,full=exhaustiveGrid(step),fast=rotationGrid(step)
  test('Free snap matches exhaustive search at '+degrees+'°',()=>{
    const identity=new Quaternion()
    function compare(turn,start=identity,inverse=identity){
      const expected=exhaustive(turn.clone(),full,start,inverse)
      const actual=snapTurn(turn.clone(),fast,start,inverse)
      assert.deepEqual(actual.toArray(),expected.toArray())
    }
    for(const args of cases) compare(...args)
    for(let i=0;i<full.length;i+=4) compare(new Quaternion().fromArray(full,i))
    for(const axis of Object.values(axes)){
      for(let j=-180/degrees;j<180/degrees;j++){
        // At this distance from a midpoint the dot scores differ by 1e-12.
        const boundary=2*Math.asin(1e-12/(2*Math.sin(step/4)))
        for(const epsilon of [-1e-9,-boundary,0,boundary,1e-9]){
          compare(new Quaternion().setFromAxisAngle(axis,(j+.5)*step+epsilon))
        }
      }
    }
    for(const [turn,start,inverse] of cases.slice(0,100)){
      compare(identity,start,inverse)
      compare(new Quaternion(-turn.x,-turn.y,-turn.z,-turn.w),start,inverse)
    }
  })

  if(process.env.SNAP_BENCH) test('benchmark '+degrees+'°',()=>{
    const scratch=new Quaternion()
    function time(fn,grid){
      const begin=performance.now()
      for(const [turn,start,inverse] of cases) fn(scratch.copy(turn),grid,start,inverse)
      return (performance.now()-begin)*1000/cases.length
    }
    function median(fn,grid){
      time(fn,grid)
      return Array.from({length:7},()=>time(fn,grid)).sort((a,b)=>a-b)[3]
    }
    const old=median(exhaustive,full),next=median(snapTurn,fast)
    console.log(degrees+'°',old.toFixed(3),'→',next.toFixed(3),'µs',(old/next).toFixed(2)+'x')
  })
}
