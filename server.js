import http from 'node:http'
import {mkdir, readdir, readFile, open, realpath} from 'node:fs/promises'
import {constants} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export async function create(root) {
  for (const dir of ['imports','exports','public']) {
    const path = join(root,dir)
    if (dir !== 'public') await mkdir(path,{recursive:true})
    if (await realpath(path) !== path) throw Error('Unexpected directory link')
  }
  return http.createServer(async (req,res)=>{
    function send(code,data='',type='text/plain') {
      res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
      res.end(data)
    }
    try {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host) ||
          (req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)) return send(403)
      const path = decodeURIComponent(req.url.split('?')[0])
      const get = req.method==='GET'
      const valid = name=>/^[^./\\\x00-\x1f][^/\\\x00-\x1f]*\.glb$/i.test(name)
      if (get && path==='/api/imports') {
        const files = await readdir(join(root,'imports'),{withFileTypes:true})
        return send(200,JSON.stringify(files.filter(f=>f.isFile()&&valid(f.name)).map(f=>f.name).sort()),'application/json')
      }
      const name = path.split('/')[3]
      if (valid(name) && get && path==='/api/imports/'+name) {
        return send(200,await readFile(join(root,'imports',name),{flag:constants.O_RDONLY|constants.O_NOFOLLOW}),'model/gltf-binary')
      }
      if (valid(name) && req.method==='POST' && path==='/api/exports/'+name) {
        if (req.headers['content-type']!=='model/gltf-binary') return send(415)
        let size=0
        const chunks=[]
        for await (const chunk of req) {
          if ((size+=chunk.length)>256*1024**2) return send(413)
          chunks.push(chunk)
        }
        const data=Buffer.concat(chunks)
        if(size<20 || data.toString('ascii',0,4)!=='glTF' || data.readUInt32LE(8)!==size) return send(400)
        for(let i=0;;i++) {
          const file=i ? name.slice(0,-4)+'_'+i+'.glb' : name
          let handle
          try { handle=await open(join(root,'exports',file),'wx') }
          catch(e) { if(e.code==='EEXIST') continue
            throw e }
          try { await handle.writeFile(data) } finally { await handle.close() }
          return send(201,file)
        }
      }
      const file=path==='/'?'index.html':path.slice(1)
      if(get && /^(?:(?:three|tactile)\/)?[\w.-]+\.(js|html)$/.test(file))
        return send(200,await readFile(join(root,'public',file)),file.endsWith('.js')?'text/javascript':'text/html')
      send(404)
    } catch(e) { send(e.code==='ENOENT'?404:e instanceof URIError?400:500) }
  })
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||8080)
  const server=await create(fileURLToPath(new URL('.',import.meta.url)).slice(0,-1))
  server.listen(port,'127.0.0.1',()=>console.log('Myron • http://localhost:'+port+'/'))
}
