const config={iceServers:[{urls:'stun:stun.l.google.com:19302'}]};

async function completeIce(pc) {
  if(pc.iceGatheringState==='complete') return;
  await new Promise((resolve,reject)=>{
    const tid=setTimeout(()=>finish(new Error('ICE gathering timed out. Try again or try a different network.')),18000);
    const changed=()=>{if(pc.iceGatheringState==='complete') finish();};
    function finish(error){clearTimeout(tid);pc.removeEventListener('icegatheringstatechange',changed);error?reject(error):resolve();}
    pc.addEventListener('icegatheringstatechange',changed); changed();
  });
}
function code(description) { return `SY4.${btoa(JSON.stringify(description.toJSON()))}`; }
export function parse(text,type) {
  const token=text.trim();
  if(/^SY[1-3]\./.test(token)) throw new Error('This invite is from an older build. Both players should refresh and create a new invite.');
  if(!token.startsWith('SY4.')||token.length>60000) throw new Error('That is not a Switchyard code.');
  try {
    const result=JSON.parse(atob(token.slice(4)));
    if(result.type!==type||typeof result.sdp!=='string') throw new Error();
    return result;
  } catch {throw new Error(`Paste a valid ${type==='offer'?'invite':'answer'} code.`);}
}
function peer() {
  const pc=new RTCPeerConnection(config);
  return {pc,control:null,fast:null,input:null,lastInput:0};
}
export async function offer(p) {
  await p.pc.setLocalDescription(await p.pc.createOffer());
  await completeIce(p.pc);
  return code(p.pc.localDescription);
}
export function makeHostPeer() {
  const p=peer();
  p.control=p.pc.createDataChannel('control');
  p.fast=p.pc.createDataChannel('play',{ordered:false,maxRetransmits:0});
  p.fast.binaryType='arraybuffer';
  return p;
}
export function makeGuestPeer(onChannel) {
  const p=peer();
  p.pc.ondatachannel=({channel})=>{
    if(channel.label==='control') p.control=channel;
    else if(channel.label==='play') {p.fast=channel;channel.binaryType='arraybuffer';}
    else {channel.close();return;}
    onChannel(p,channel);
  };
  return p;
}
export async function answer(p, description) {
  await p.pc.setRemoteDescription(description);
  await p.pc.setLocalDescription(await p.pc.createAnswer());
  await completeIce(p.pc);
  return code(p.pc.localDescription);
}
export function ready(p) {return p.control?.readyState==='open'&&p.fast?.readyState==='open';}
export function send(p,data) { if(p.fast?.readyState==='open'&&p.fast.bufferedAmount<16384) p.fast.send(data); }
