import * as T from './three/three.module.min.js'
import {UIModel,HTMLRenderer,XRRenderer} from './tactile/index.js'
import {steps,settings,limits,rebuild,grid} from './view.js'
import {samples,list,load,save} from './files.js'

export function menu(app){
  const tabs=['Files','Mesh','Tools','Grid','Workspace']
  const button=(id,label,onActivate)=>({id,label,type:'button',onActivate})
  const label=(id,label)=>({id,label,type:'label'})
  const section=(id,...children)=>({id,type:'stack',alignX:'stretch',padding:0,visible:id==='Files',children})
  function setting(id,label,range){
    return {id,label,type:range?'slider':'checkbox',value:settings[id],...range,onChange:value=>{
      settings[id]=value
      if(id==='wire'||id==='cull') app.display()
      if(id==='grid') grid.visible=value
      else if(ui.get('Grid').visible) rebuild()
    }}
  }
  const mm={min:limits[0],max:limits[1],step:1}
  const builtin=['Empty',...Object.keys(samples)]
  const short=s=>s.length>39?s.slice(0,18)+'…'+s.slice(-18):s
  let busy=false
  function status(message){
    ui.update('status',{label:short(message)})
    document.querySelector('#hint').textContent=message
  }
  async function run(action){
    if(busy||app.history.locked) return
    busy=app.busy=true
    status('Working…')
    try {status(await action())}
    catch(e){console.error(e);status(e.message)}
    finally {busy=app.busy=false}
  }
  const refresh=()=>run(async()=>{
    const files=await list()
    const values=builtin.concat(files)
    const previous=ui.get('source').value
    ui.update('source',{values,value:values.includes(previous)?previous:values[0]})
    return files.length+' GLB files · 4 samples'
  })
  const ui=new UIModel({id:'root',type:'panel',width:520,label:'MYRON '+document.querySelector('#version').textContent,alignX:'stretch',children:[
    {id:'tab',type:'radio',direction:'horizontal',options:tabs.map(value=>({value,label:value==='Workspace'?'Space':value})),value:'Files',
      onChange:tab=>tabs.forEach(id=>ui.update(id,{visible:id===tab}))},
    section('Files',
      {id:'source',type:'slider',label:'Model',values:builtin,value:'Cube',format:short},
      button('refresh','Refresh imports',refresh),
      button('load','Import selected',()=>run(async()=>{
        const name=ui.get('source').value
        app.install(await load(name),name)
        return 'Loaded '+name
      })),
      button('export','Export GLB',()=>run(async()=> 'Saved '+await save(app.model.scene,app.name))),
      label('status','Cube ready')),
    section('Mesh',
      {id:'active',type:'slider',label:'Active',values:[-1,0],value:-1,format:i=>i<0?'None':short(app.names?.[i]||'Cube'),onChange:i=>app.activate(i)},
      setting('wire','Wireframe (off for solid)'),setting('cull','Backface Culling'),setting('markers','Show vertices'),setting('size','Marker radius · mm',{min:1,max:12,step:1})),
    section('Tools',setting('left','Left radius · mm',mm),setting('right','Right radius · mm',mm)),
    section('Grid',setting('grid','Show grid'),setting('step','Spacing',{values:steps}),
      setting('extent','Half extent',{values:[.25,.5,1,2,5,10,20]}),
      setting('opacity','Opacity',{min:0,max:1,step:.05}),setting('major','Major interval',{min:2,max:20,step:1}),
      ...['XY','XZ','YZ'].map(id=>setting(id,id+' plane')),setting('snap','Snap'),
      setting('angular','Angular Snap',{values:[0,15,30,45],format:v=>v+'°'})),
    section('Workspace',button('reset','Reset workspace',()=>{if(!app.history.locked) app.reset()})),
    label('current','Cube'),{...button('close','Close Settings',()=>app.menu.close()),visible:false}
  ]})
  new HTMLRenderer(ui,document.querySelector('#menu'))
  const panel=new XRRenderer(ui,T)
  panel.object.visible=false
  app.scene.add(panel.object)
  return {ui,panel,refresh,status,update(){
    ui.update('active',{enabled:app.names.length>0,values:[-1,...app.names.map((_,i)=>i)],value:-1},{silent:true})
    ui.update('current',{label:short(app.name+' · '+app.names.length+' object(s)')})
  }}
}
