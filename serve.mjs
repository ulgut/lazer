import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';

const files=new Map(Object.entries({
  '/':'index.html;text/html', '/index.html':'index.html;text/html',
  '/main.js':'main.js;text/javascript', '/style.css':'style.css;text/css',
  '/chat.css':'chat.css;text/css', '/lazer_bg.wasm':'lazer_bg.wasm;application/wasm',
  '/three-LICENSE.txt':'three-LICENSE.txt;text/plain',
}));
const server=createServer((req,res)=>{
  const file=files.get(req.url?.split('?')[0]);
  if(!file||!['GET','HEAD'].includes(req.method)){res.writeHead(404).end();return;}
  const [name,type]=file.split(';');
  const stream=createReadStream(new URL(`./dist/${name}`,import.meta.url));
  stream.on('error',()=>res.writeHead(503,{'Content-Type':'text/plain'}).end('Run npm run build first.'));
  stream.on('open',()=>{
    res.writeHead(200,{'Content-Type':type,'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache'});
    if(req.method==='HEAD'){stream.destroy();res.end();}else stream.pipe(res);
  });
});

const wss=new WebSocketServer({noServer:true,maxPayload:64_000});
const origins=new Set((process.env.LAZER_ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean));
const rooms=new Map();
const joinBudgets=new Map();
function allowJoin(address,now=Date.now()){
  let budget=joinBudgets.get(address);
  if(!budget||budget.until<=now){
    if(!budget&&joinBudgets.size>=4096)return false;
    budget={until:now+60_000,attempts:0};joinBudgets.set(address,budget);
  }
  return ++budget.attempts<=60;
}
const newId=()=>randomBytes(12).toString('base64url');
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function newCode(){
  let code;
  do{code=Array.from(randomBytes(8),b=>alphabet[b&31]).join('');}while(rooms.has(code));
  return code;
}
const validName=value=>typeof value==='string'&&value.length<=24&&value.trim()&&!/[\u0000-\u001f\u007f]/.test(value);
const nameKey=name=>name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
function denyJoin(ws){fail(ws,'Invalid code');ws.close(1008,'Invalid code');}
function forgetGuest(room,id){
  const guest=room.guests.get(id);
  if(!guest)return false;
  room.names.delete(guest.nameKey);room.guests.delete(id);return true;
}
const send=(ws,message)=>{if(ws.readyState===WebSocket.OPEN&&ws.bufferedAmount<128_000)ws.send(JSON.stringify(message));};
const fail=(ws,text)=>send(ws,{type:'error',text});

server.on('upgrade',(req,socket,head)=>{
  const origin=req.headers.origin;
  const sameOrigin=origin===`http://${req.headers.host}`||origin===`https://${req.headers.host}`;
  if(req.url!=='/signal'||(!sameOrigin&&!origins.has(origin))||wss.clients.size>=256){
    socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');socket.destroy();return;
  }
  wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
});

wss.on('connection',(ws,req)=>{
  const address=req.socket.remoteAddress;
  ws.alive=true;ws.on('error',()=>ws.terminate());ws.on('pong',()=>{ws.alive=true;});
  let room, id, windowStarted=Date.now(), messages=0;
  const registerTimeout=setTimeout(()=>{if(!room)ws.close(1008,'Lobby required');},15_000);
  ws.on('message',(payload,binary)=>{
    if(Date.now()-windowStarted>5000){windowStarted=Date.now();messages=0;}
    if(binary||++messages>35){ws.close(1008,'Invalid signaling traffic');return;}
    let m;try{m=JSON.parse(payload);}catch{return;}
    if(!m||typeof m!=='object')return;
    if(!room) {
      if(m.type==='create'){
        if(!validName(m.name))return fail(ws,'Enter your name.');
        const code=newCode();room={code,host:ws,guests:new Map(),names:new Set([nameKey(m.name)]),locked:false};rooms.set(code,room);
        send(ws,{type:'created',code});clearTimeout(registerTimeout);
      }else if(m.type==='join'){
        if(!allowJoin(address))return denyJoin(ws);
        const found=typeof m.code==='string'?rooms.get(m.code):null;
        if(!found||found.locked||found.guests.size>=7)return denyJoin(ws);
        if(!validName(m.name))return fail(ws,'Enter your name.');
        const key=nameKey(m.name);
        if(found.names.has(key))return send(ws,{type:'error',text:'That name is already taken in this lobby.',field:'name'});
        room=found;id=newId();ws.nameKey=key;room.names.add(key);room.guests.set(id,ws);clearTimeout(registerTimeout);
        send(ws,{type:'joined'});send(room.host,{type:'peer',id,name:m.name.trim()});
      }
      return;
    }
    if(room.host===ws){
      if(m.type==='lock'){room.locked=true;send(ws,{type:'locked'});return;}
      const guest=room.guests.get(m.id);
      if(!guest)return;
      if(!room.locked&&m.type==='offer'&&typeof m.code==='string'&&m.code.length<60000)send(guest,{type:'offer',code:m.code});
      if(m.type==='reject'){
        forgetGuest(room,m.id);denyJoin(guest);
      }
    }else if(!room.locked&&m.type==='answer'&&typeof m.code==='string'&&m.code.length<60000){
      send(room.host,{type:'answer',id,code:m.code});
    }
  });
  ws.on('close',()=>{
    clearTimeout(registerTimeout);
    if(!room)return;
    if(room.host===ws){
      rooms.delete(room.code);
      for(const guest of room.guests.values()){fail(guest,'The host closed this lobby.');guest.close(1000);}
    }else if(forgetGuest(room,id))send(room.host,{type:'left',id});
  });
});
const heartbeat=setInterval(()=>{
  const now=Date.now();
  for(const [address,budget] of joinBudgets)if(budget.until<=now)joinBudgets.delete(address);
  for(const ws of wss.clients){if(!ws.alive)ws.terminate();else{ws.alive=false;ws.ping();}}
},30_000);
server.on('close',()=>clearInterval(heartbeat));
const host=process.env.HOST||'127.0.0.1', port=Number(process.env.PORT||8080);
server.listen(port,host,()=>console.log(`Lazer: http://${host}:${port}/ (invite links enabled)`));
