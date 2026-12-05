const MAX_LINK = 24_000;
const MAX_PAYLOAD = 64_000;
export const LINK_VERSION = 2;
export const LINK_BUS = 'lazer-invite-replies-v2';

export function token() {
  return [...crypto.getRandomValues(new Uint8Array(16))].map(n=>n.toString(16).padStart(2,'0')).join('');
}

export async function makeLink(kind, payload) {
  const input=new TextEncoder().encode(JSON.stringify(payload));
  if(input.length>MAX_PAYLOAD)throw new Error('Connection details are too large.');
  const stream=new Blob([input]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes=new Uint8Array(await new Response(stream).arrayBuffer());
  let binary='';
  for(let i=0;i<bytes.length;i+=4096)binary+=String.fromCharCode(...bytes.subarray(i,i+4096));
  const packed=btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  if(packed.length>MAX_LINK)throw new Error('Connection details are too large.');
  const url=new URL(location.href);url.hash=new URLSearchParams({[kind]:packed});
  return url.href;
}

export async function readLink(value, kind) {
  try {
    if(!value||value.length>MAX_LINK||!/^[\w-]+$/.test(value))throw new Error();
    const bytes=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
    const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder=new TextDecoder('utf-8',{fatal:true});
    let size=0,text='';
    while(true){
      const {done,value:chunk}=await reader.read();if(done)break;
      size+=chunk.length;if(size>MAX_PAYLOAD){await reader.cancel();throw new Error();}
      text+=decoder.decode(chunk,{stream:true});
    }
    const data=JSON.parse(text+decoder.decode());
    if(!data||data.v!==LINK_VERSION||typeof data.id!=='string'||!/^[a-f0-9]{32}$/.test(data.id)||typeof data.sdp!=='string'||!data.sdp.startsWith('v=0'))throw new Error();
    if(kind==='reply'&&(typeof data.name!=='string'||!data.name.trim()||data.name.length>24))throw new Error();
    return data;
  }catch{throw new Error('Invalid code');}
}
