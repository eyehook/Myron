import http from 'node:http'
import {readFile,realpath} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

export async function create(root) {
  const publicRoot=join(root,'public')
  if(await realpath(publicRoot)!==publicRoot) throw Error('Unexpected public directory link')
  return http.createServer(async (req,res)=>{
    function send(code,data='',type='text/plain') {
      res.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'})
      res.end(data)
    }
    try {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host) ||
          (req.headers.origin && req.headers.origin !== 'http://'+req.headers.host)) return send(403)
      const path = decodeURIComponent(req.url.split('?')[0])
      const file=join(publicRoot,path==='/'?'index.html':path.slice(1))
      if(req.method==='GET' && /^(?:(?:three|tactile)\/)?[\w.-]+\.(js|html)$/.test(path.slice(1)||'index.html') &&
         await realpath(file)===file)
        return send(200,await readFile(file),file.endsWith('.js')?'text/javascript':'text/html')
      send(404)
    } catch(e) { send(e.code==='ENOENT'?404:e instanceof URIError?400:500) }
  })
}
if(resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const port=Number(process.env.PORT||8080)
  const server=await create(fileURLToPath(new URL('.',import.meta.url)).slice(0,-1))
  server.listen(port,'127.0.0.1',()=>console.log('Myron • http://localhost:'+port+'/'))
}
