import init, { Game, shot_cooldown_ticks } from '../pkg/lazer.js';
import { createView, TEAM } from './render.js';
import * as net from './net.js';
import { MAX_ACTORS, MAX_BOTS_PER_TEAM, isActive, playerOffset, rankedPlayers } from './state.js';
import { LINK_BUS, LINK_VERSION, makeLink, readLink, token } from './links.js';
import { createBindings, mouseInput, setupControls } from './bindings.js';

const $=id=>document.getElementById(id);
const show=(id,visible)=>{$(id).hidden=!visible;};
const status=text=>{$('status').textContent=text;};
const buttons=['practice','host','join','controls'];
const signalUrl=LAZER_SIGNAL_URL;
const params=new URLSearchParams(location.hash.slice(1));
const invite=params.get('room'), inviteLink=params.get('invite'), replyLink=params.get('reply');
const linkMode=!signalUrl||inviteLink!==null;
let roomSocket, lobbyCode='', activeName='', action, linkChannel, generatingInvite=false;
const issuedLinks=new Set();
const roomPeers=new Map();
const roomSend=message=>{if(roomSocket?.readyState===WebSocket.OPEN)roomSocket.send(JSON.stringify(message));};
const nameField=$('playerName');
try{nameField.value=localStorage.getItem('lazer.name')??'';}catch{/* Storage is optional. */}
const cleanName=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,24):'';
const nameKey=name=>name.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const normalizeCode=value=>value.trim().toUpperCase();
const validCode=value=>/^[0-9A-HJKMNP-TV-Z]{8}$/.test(value);
let names=[];
const nameOf=id=>names[id]||`Player ${id+1}`;
const bindings=createBindings(), pressedInputs=new Map();
const SHOOT=32,SCOPE=128;
let heldBits=0;
setupControls(bindings,()=>{
  const label=bindings.label;
  $('controlLegend').textContent=`DESKTOP · ${['forward','left','backward','right'].map(label).join('/')} move · ${label('jump')} jump · ${label('sprint')} sprint · ${label('shoot')} shoot · ${label('scope')} scope · / chat · Esc menu`;
});
const ownInput=new Float32Array(3);
const teamName=['Blue','Red'];
const DT=1000/60;
let view, game, snapshot, mode='lobby', role, ended=false, self=0, yaw=0, pitch=0, scope=false;
let guest, peers=[], lastScores='', lastSentTick=-1, carry=0, nextInput=0, previous=performance.now();
let hostTimer, lastSimAt=0;
let sound, oldScore=0, chatting=false, paused=false, lastChat=-Infinity;
let lastShot=-1, reloadTicks, reloadProgress=1, fireUntil=0;
const charge=$('chargeFill');
function appendChat(...parts) {
  const log=$('chatLog'),row=document.createElement('div');
  row.append(...parts);log.append(row);
  while(log.childElementCount>8)log.firstElementChild.remove();
  setTimeout(()=>row.classList.add('faded'),8500);
}
function knownPlayer(id) {
  return !!snapshot&&Number.isInteger(id)&&id>=0&&id<snapshot[4];
}
function chatName(id,text) {
  const name=document.createElement('b');
  name.className=snapshot[playerOffset(id)+5]===0?'blue':'red';
  name.textContent=text;return name;
}
function printChat(id,text) {
  if(!knownPlayer(id)||typeof text!=='string'||!text.trim()||text.length>180)return;
  appendChat(chatName(id,`${id===self?'You':nameOf(id)}: `),text);
}
function printTag(shooter,target) {
  if(!knownPlayer(shooter)||!knownPlayer(target)||shooter===target)return;
  const server=document.createElement('b');server.className='server-tag';server.textContent='[Server]';
  appendChat(server,' ',chatName(shooter,nameOf(shooter)),' [shot] <',chatName(target,nameOf(target)),'>');
}
function reportTags() {
  const events=game.take_tags();
  for(let i=0;i+1<events.length;i+=2){
    const shooter=events[i],target=events[i+1];
    printTag(shooter,target);
    if(role!=='host')continue;
    const event=JSON.stringify({type:'tag',shooter,target});
    for(const p of peers)if(p.control.readyState==='open')p.control.send(event);
  }
}
function relayChat(id,text) {
  printChat(id,text);
  const payload=JSON.stringify({type:'chat',id,text});
  for(const p of peers)if(p.control.readyState==='open'&&p.control.bufferedAmount<16384)p.control.send(payload);
}
function openChat(open) {
  chatting=open;clearInput();show('chatForm',open);$('chat').classList.toggle('open',open);
  if(open)$('chatInput').focus();else $('chatInput').blur();
}
$('chatForm').onsubmit=e=>{
  e.preventDefault();
  const text=$('chatInput').value.trim();$('chatInput').value='';openChat(false);
  const now=performance.now();if(!text||now-lastChat<450)return;lastChat=now;
  if(role==='guest'){
    if(guest.control.readyState==='open')guest.control.send(JSON.stringify({type:'chat',text}));
  }else relayChat(self,text);
};
function beep() {
  if(sound?.state!=='running') return;
  const oscillator=sound.createOscillator(), gain=sound.createGain(), t=sound.currentTime;
  oscillator.type='sine'; oscillator.frequency.setValueAtTime(520,t); oscillator.frequency.exponentialRampToValueAtTime(870,t+.11);
  gain.gain.setValueAtTime(.075,t);gain.gain.exponentialRampToValueAtTime(.001,t+.19);
  oscillator.connect(gain).connect(sound.destination); oscillator.start(t); oscillator.stop(t+.2);
}
function fireSound() {
  if(sound?.state!=='running')return;
  const t=sound.currentTime, source=sound.createOscillator(), gain=sound.createGain();
  source.type='triangle';
  source.frequency.setValueAtTime(1500,t);
  source.frequency.exponentialRampToValueAtTime(290,t+.075);
  gain.gain.setValueAtTime(.001,t);
  gain.gain.linearRampToValueAtTime(.095,t+.004);
  gain.gain.exponentialRampToValueAtTime(.001,t+.095);
  source.connect(gain).connect(sound.destination);
  source.start(t);source.stop(t+.10);
}
function weaponHud() {
  const shot=snapshot[playerOffset(self)+6], fired=shot>lastShot;
  if(fired){lastShot=shot;fireSound();}
  const progress=shot<0?1:Math.min(1,Math.max(0,(snapshot[0]-shot)/reloadTicks));
  if(progress!==reloadProgress||fired) {
    charge.style.transitionDuration=fired?'0s':role==='guest'?'45ms':'0s';
    charge.style.transform=`scaleX(${progress})`;
    reloadProgress=progress;
  }
}
function lock() {
  if(mode!=='playing'||ended||paused)return;
  try {
    sound??=new AudioContext(); sound.resume().catch(()=>{});
    const result=view.canvas.requestPointerLock();result?.catch?.(()=>{});
  }catch{/* The next click on the arena can retry pointer lock. */}
}
function showMenu() {
  paused=true;clearInput();show('overlay',true);
  $('exit').focus({preventScroll:true});
}
function toggleMenu() {
  if(paused){paused=false;show('overlay',false);$('exit').blur();if(!document.pointerLockElement)lock();}
  else showMenu();
}
function refreshScope() {scope=!!(heldBits&SCOPE);document.body.classList.toggle('scoped',scope);}
function clearInput() {pressedInputs.clear();heldBits=0;fireUntil=0;refreshScope();}
function pressInput(input) {
  const flag=bindings.flag(input);
  if(!flag)return false;
  if(pressedInputs.has(input))return true;
  pressedInputs.set(input,flag);heldBits|=flag;
  // Keep a fast tap alive across the next simulation tick or network input packet.
  if(flag===SHOOT)fireUntil=performance.now()+80;
  if(flag===SCOPE)refreshScope();
  return true;
}
function releaseInput(input) {
  if(!pressedInputs.delete(input))return;
  heldBits=0;
  for(const flag of pressedInputs.values())heldBits|=flag;
  refreshScope();
}
function bits() {return heldBits|(performance.now()<fireUntil?SHOOT:0);}
function begin(state, id, roster=[]) {
  names=Array.isArray(roster)?roster.slice(0,MAX_ACTORS).map(cleanName):[];
  self=id; snapshot=state; const p=playerOffset(id);yaw=state[p+3];pitch=state[p+4];
  mode='playing'; lastSimAt=previous=performance.now();carry=0;
  if(role==='host')hostTimer=setInterval(()=>advance(performance.now()),DT);
  view.setArena(role==='practice');
  show('lobby',false); show('hud',true);
  show('leaderboard',role!=='practice');
  const t=state[p+5];
  const botLabel=state[4]===2?'1 BOT':`${state[4]-1} BOTS`;
  $('hint').textContent=`${role==='practice'?`DOJO · ${botLabel}`:`${teamName[t].toUpperCase()} TEAM`} · ${bindings.label('sprint')} sprint · ${bindings.label('scope')} scope · / chat · Esc menu`;
  $('hint').style.color=TEAM[t];
  show('overlay',false);
}
function finish() {
  if(ended) return;
  ended=true;clearInterval(hostTimer);openChat(false);if(document.pointerLockElement) document.exitPointerLock();showMenu();
}
function updateRanks() {
  const rows=rankedPlayers(snapshot).map(({id,team,kills,deaths})=>{
    const row=document.createElement('tr');
    const name=row.insertCell();name.className=team===0?'blue':'red';
    name.textContent=nameOf(id);name.title=name.textContent;
    if(id===self)row.dataset.self='';
    row.insertCell().textContent=kills;row.insertCell().textContent=deaths;
    return row;
  });
  $('leaderboard').classList.toggle('compact',rows.length>10);
  $('ranks').replaceChildren(...rows);
}
function updateHud() {
  if(!snapshot) return;
  weaponHud();
  let roster=0;
  for(let id=0;id<snapshot[4];id++)if(isActive(snapshot,id))roster|=1<<id;
  const a=snapshot[1], b=snapshot[2], score=`${a}/${b}/${roster}`;
  if(score!==lastScores) {
    if(role!=='practice')updateRanks();
    $('bluePoints').textContent=a;
    $('redPoints').textContent=b;
    if(a+b>oldScore) beep(); oldScore=a+b;lastScores=score;
  }
  if(snapshot[3]>=0)finish();
}
function reset() {if(location.hash)history.replaceState(null,'',location.pathname+location.search);location.reload();}
$('exit').onclick=reset;$('reset').onclick=reset;
document.addEventListener('pointerlockchange',()=>{
  if(mode!=='playing'||ended)return;
  if(document.pointerLockElement!==view.canvas)clearInput();
});
document.addEventListener('keydown',e=>{
  if(mode!=='playing'||ended||e.isComposing)return;
  if(e.key==='Escape'){
    e.preventDefault();if(e.repeat)return;
    if(chatting)openChat(false);else toggleMenu();return;
  }
  if(paused||chatting)return;
  if(e.key==='/'&&!e.repeat){e.preventDefault();openChat(true);return;}
  if(document.pointerLockElement===view?.canvas&&bindings.flag(e.code)){
    e.preventDefault();if(!e.repeat)pressInput(e.code);
  }
});
document.addEventListener('keyup',e=>releaseInput(e.code));
addEventListener('blur',clearInput);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearInput();});
document.addEventListener('click',e=>{
  if(mode!=='playing'||e.target!==view.canvas||ended)return;
  if(paused&&document.pointerLockElement===view.canvas)reset();
  else if(!paused&&!document.pointerLockElement)lock();
});
document.addEventListener('mousemove',e=>{
  if(document.pointerLockElement!==view?.canvas||ended||chatting||paused) return;
  const scale=scope?.00105:.0021;
  yaw=(yaw+e.movementX*scale)%(2*Math.PI);pitch=Math.min(1.5,Math.max(-1.5,pitch-e.movementY*scale));
});
document.addEventListener('mousedown',e=>{
  if(document.pointerLockElement!==view?.canvas||ended||chatting||paused) return;
  if(pressInput(mouseInput(e.button)))e.preventDefault();
});
document.addEventListener('mouseup',e=>releaseInput(mouseInput(e.button)));
document.addEventListener('contextmenu',e=>{if(mode==='playing'&&e.target===view.canvas)e.preventDefault();});

function refreshHost() {
  const connecting=[...roomPeers.values()].filter(p=>!peers.includes(p)).length;
  const ready=peers.filter(net.ready);
  $('roster').textContent=[activeName,...ready.map(p=>p.name)].join(', ')+(connecting?` · ${connecting} connecting…`:'');
  $('start').disabled=linkMode?!activeName:!lobbyCode||roomSocket?.readyState!==WebSocket.OPEN;
  $('newInvite').disabled=generatingInvite||roomPeers.size>=7;
}
function choose(type, linkCode=null) {
  action=type;
  show('menu',false);show('roomForm',true);show('reset',true);
  const code=$('joinCode');
  code.disabled=type==='host';code.value=linkCode??'';
  code.maxLength=linkMode?25_000:8;
  $('joinCodeTitle').textContent=linkMode?'Invite link':'Game code';
  code.placeholder=linkMode?'Paste an invite link':'8-character code';
  show('joinCodeLabel',type==='guest'&&linkCode===null);
  $('roomSubmit').textContent=type==='host'?'Create Lobby':'Join Lobby';
  status(type==='guest'&&linkCode!==null?'Enter or confirm your name to join.':'');
  (cleanName(nameField.value)&&linkCode===null&&type==='guest'?code:nameField).focus();
}
$('roomForm').onsubmit=e=>{
  e.preventDefault();
  const name=cleanName(nameField.value), input=$('joinCode').value.trim();
  const code=linkMode?input:normalizeCode(input);
  if(!name){status('Enter your name.');nameField.focus();return;}
  if(action==='guest'&&!linkMode&&!validCode(code)){status('Invalid code');show('joinCodeLabel',true);$('joinCode').focus();return;}
  activeName=name;
  try{localStorage.setItem('lazer.name',name);}catch{/* Storage is optional. */}
  if(linkMode)openLinkRoom(action,code);else openRoom(action,code);
};
function showShare(url,kind,code='') {
  $('outgoing').value=url;$('linkTitle').textContent=`${kind} link`;$('roomCode').textContent=code;
  $('copy').textContent=`${navigator.share?'Share':'Copy'} ${kind} Link`;
  show('inviteLabel',true);show('copy',true);
}
$('copy').onclick=async()=>{
  const url=$('outgoing').value,title=`Lazer ${$('linkTitle').textContent}`;
  try {
    if(navigator.share&&(!navigator.canShare||navigator.canShare({url}))) {
      await navigator.share({title,url});return;
    }
    await navigator.clipboard.writeText(url);status('Link copied. Send it in chat.');
  } catch(e){
    if(e.name==='AbortError')return;
    $('outgoing').focus();$('outgoing').select();status('Copy the selected link with Ctrl+C or ⌘C.');
  }
};
$('host').onclick=()=>choose('host');$('join').onclick=()=>choose('guest');
$('practice').onclick=()=>{
  show('menu',false);show('dojoForm',true);show('reset',true);status('');$('dojoBots').select();
};
function botCount(id) {
  const value=$(id).valueAsNumber;
  return Number.isFinite(value)?Math.max(0,Math.min(MAX_BOTS_PER_TEAM,Math.trunc(value))):0;
}
$('dojoForm').onsubmit=e=>{
  e.preventDefault();
  role='practice';
  const count=botCount('dojoBots');
  game=new Game(count,crypto.getRandomValues(new Uint32Array(1))[0],true);
  const roster=[cleanName(nameField.value)||'You',...Array.from({length:count},(_,i)=>`Bot ${i+1}`)];
  begin(game.snapshot(),0,roster);lock();
};
function hostPeerReady(p) {
  if(mode!=='lobby'||roomPeers.get(p.roomId)!==p||!net.ready(p)||peers.includes(p))return;
  clearTimeout(p.timer);peers.push(p);refreshHost();
}
function dropped(p) {
  clearTimeout(p.disconnectTimer);clearTimeout(p.timer);
  if(role==='host') {
    if(roomPeers.get(p.roomId)!==p)return;
    roomPeers.delete(p.roomId);peers=peers.filter(other=>other!==p);p.pc.close();
    if(mode==='playing'){
      if(ended||!p.playerId)return;
      const humans=game.remove_player(p.playerId);
      if(humans<=1){snapshot=game.snapshot();updateHud();finish();}
    }else {roomSend({type:'reject',id:p.roomId});refreshHost();}
  }else if(p===guest) {
    guest=null;p.pc.close();
    if(mode==='playing'){finish();return;}
    if($('status').textContent!=='Invalid code')status('Direct connection lost.');
  }
}
function watch(p) {
  p.pc.onconnectionstatechange=()=>{
    clearTimeout(p.disconnectTimer);
    const state=p.pc.connectionState;
    if(state==='failed'||state==='closed')dropped(p);
    else if(state==='disconnected')p.disconnectTimer=setTimeout(()=>{
      if(p.pc.connectionState==='disconnected')dropped(p);
    },6000);
  };
}
addEventListener('pagehide',()=>{
  for(const p of role==='host'?roomPeers.values():guest?[guest]:[]){
    try{if(p.control?.readyState==='open')p.control.send(JSON.stringify({type:'leave'}));}catch{/* Socket may already be gone. */}
    p.pc.close();
  }
});
function newHostPeer(roomId,name) {
    const p=net.makeHostPeer();p.roomId=roomId;p.name=name;watch(p);
    for(const c of [p.control,p.fast]) {c.onopen=()=>hostPeerReady(p);c.onclose=()=>dropped(p);}
    p.control.onmessage=({data})=>{
      if(mode!=='playing'||ended||typeof data!=='string'||data.length>1500)return;
      try {
        const m=JSON.parse(data);
        if(m.type==='leave'){dropped(p);return;}
        const now=performance.now();if(now-(p.lastChat??-Infinity)<450)return;
        const id=roomPeers.get(p.roomId)===p?p.playerId:0;
        if(m.type==='chat'&&id>0&&typeof m.text==='string'&&m.text.trim()&&m.text.length<=180){p.lastChat=now;relayChat(id,m.text.trim());}
      }catch{/* Ignore malformed messages. */}
    };
    p.fast.onmessage=({data})=>{
      if(!(data instanceof ArrayBuffer)||data.byteLength!==12||mode!=='playing'||ended)return;
      const input=new Float32Array(data);
      if(!input.every(Number.isFinite))return;
      p.input=input;p.lastInput=performance.now();
      // Incoming packets wake a background host even when its timers are throttled.
      advance(p.lastInput);
    };
    return p;
}
function readState(s,id) {
  const n=s[4];
  return Number.isInteger(n)&&n>=2&&n<=MAX_ACTORS&&Number.isInteger(id)&&id>=0&&id<n&&s.length>=playerOffset(n)&&s.length<=playerOffset(n)+n*8&&(s.length-playerOffset(n))%8===0&&s.every(Number.isFinite);
}
async function connectGuest(code,linkId=null){
  if(guest)return;
  let p;
  try {
    const description=linkId?{type:'offer',sdp:code}:net.parse(code,'offer');
    status(linkId?'Preparing your reply link…':'Establishing a direct connection…');
    guest=net.makeGuestPeer((p,c)=>{
      c.onopen=()=>{if(net.ready(p)){
        show('inviteLabel',false);show('copy',false);status('Joined. Waiting for the host to start.');
      }};
      c.onclose=()=>dropped(p);
      c.onmessage=({data})=>{
        if(c===p.control && typeof data==='string'&&data.length<10000){
          try {
            const m=JSON.parse(data);
            if(m.type==='leave'){dropped(p);return;}
            if(m.type==='chat'&&mode==='playing'){printChat(m.id,m.text);return;}
            if(m.type==='tag'&&mode==='playing'){printTag(m.shooter,m.target);return;}
            const s=Float32Array.from(m.state);
            if(m.type==='start'&&mode==='lobby'&&readState(s,m.id))begin(s,m.id,m.names);
            if(m.type==='finish'&&mode==='playing'&&readState(s,self))snapshot=s;
          }catch{/* Ignore malformed messages. */}
        } else if(c===p.fast&&mode==='playing'&&!ended&&data instanceof ArrayBuffer&&data.byteLength%4===0) {
          const s=new Float32Array(data);
          if(s[0]>snapshot[0]&&readState(s,self))snapshot=s;
        }
      };
    });
    p=guest;watch(p);
    const reply=await net.answer(p,description);
    if(guest!==p)return;
    if(linkId){
      const sdp=net.parse(reply,'answer').sdp;
      const url=await makeLink('reply',{v:LINK_VERSION,id:linkId,sdp,name:activeName});
      if(guest!==p)return;
      showShare(url,'Reply');status('Send your reply link to the host and keep this tab open.');
    }else roomSend({type:'answer',code:reply});
  } catch(e) {
    if(p&&guest!==p)return;
    guest=null;p?.pc.close();status(e.message);
  }
}
async function newInvite() {
  if(role!=='host'||mode!=='lobby'||generatingInvite||roomPeers.size>=7)return;
  generatingInvite=true;refreshHost();status('Preparing an invite link…');
  let p;
  const id=token();issuedLinks.add(id);
  if(issuedLinks.size>128)issuedLinks.delete(issuedLinks.values().next().value);
  try{
    p=newHostPeer(id,'');roomPeers.set(id,p);refreshHost();
    const sdp=net.parse(await net.offer(p),'offer').sdp;
    const url=await makeLink('invite',{v:LINK_VERSION,id,sdp});
    if(mode!=='lobby'||roomPeers.get(id)!==p)return;
    p.timer=setTimeout(()=>dropped(p),15*60_000);
    showShare(url,'Invite');status('Send this invite to one friend. Keep this lobby tab open.');
  }catch(e){if(p)dropped(p);status(e.message);}
  finally{generatingInvite=false;refreshHost();}
}
$('newInvite').onclick=newInvite;
async function handleReply({data:m}) {
  if(!m||m.kind!=='redeem'||typeof m.request!=='string'||!m.payload||!issuedLinks.has(m.payload.id))return;
  const respond=text=>linkChannel.postMessage({kind:'result',request:m.request,text});
  const {id,sdp,name}=m.payload, p=roomPeers.get(id), guestName=cleanName(name);
  if(mode!=='lobby'||!p||p.accepted||typeof sdp!=='string'||!guestName){respond('Invalid code');return;}
  const key=nameKey(guestName);
  if(nameKey(activeName)===key||[...roomPeers.values()].some(other=>other!==p&&other.accepted&&nameKey(other.name)===key)){
    respond('That name is already taken. Ask your friend to reopen the invite with a different name.');return;
  }
  p.name=guestName;p.accepted=true;
  try {
    await p.pc.setRemoteDescription({type:'answer',sdp});
    if(mode!=='lobby'||roomPeers.get(id)!==p){respond('Invalid code');return;}
    clearTimeout(p.timer);
    if(!net.ready(p))p.timer=setTimeout(()=>{dropped(p);status('Couldn’t connect directly. Try a fresh invite or a different network.');},35_000);
    status(net.ready(p)?`${guestName} joined.`:`Connecting to ${guestName}…`);
    respond('Reply delivered. Return to your original lobby tab.');
  }catch{p.accepted=false;respond('Invalid code');}
}
async function openLinkRoom(type,value) {
  role=type;
  if(type==='host'){
    try{linkChannel=new BroadcastChannel(LINK_BUS);linkChannel.onmessage=handleReply;}
    catch{status('This browser can’t connect the reply tab to the lobby.');return;}
    show('roomForm',false);show('room',true);show('newInvite',true);show('start',true);show('botsLabel',true);
    refreshHost();newInvite();return;
  }
  $('roomSubmit').disabled=true;
  try {
    let url;
    try{url=new URL(value);}catch{throw new Error('Invalid code');}
    if(url.origin!==location.origin||url.pathname!==location.pathname)throw new Error('Invalid code');
    const data=await readLink(new URLSearchParams(url.hash.slice(1)).get('invite'),'invite');
    show('roomForm',false);show('room',true);$('roster').textContent=activeName;
    await connectGuest(data.sdp,data.id);
  }catch(e){status(e.message);show('joinCodeLabel',true);}
  finally{$('roomSubmit').disabled=false;}
}
async function deliverReply() {
  show('menu',false);show('reset',true);status('Sending the reply to your lobby tab…');
  try{
    const payload=await readLink(replyLink,'reply');
    const channel=new BroadcastChannel(LINK_BUS), request=token();
    await new Promise(resolve=>{
      const timeout=setTimeout(()=>{status('Invalid code');resolve();},3500);
      channel.onmessage=({data:m})=>{
        if(m?.kind!=='result'||m.request!==request)return;
        clearTimeout(timeout);status(m.text);resolve();
      };
      channel.postMessage({kind:'redeem',request,payload});
    });
    channel.close();
  }catch(e){status(e.message);}
}

function openRoom(type,code) {
  role=type;
  status(type==='host'?'Creating lobby…':'Joining lobby…');
  let socket, rejected=false;
  try{socket=new WebSocket(signalUrl);}catch{status('The lobby service address is invalid.');return;}
  roomSocket=socket;$('roomSubmit').disabled=true;
  function recover(text,field) {
    status(text);show('room',false);show('roomForm',true);
    show('joinCodeLabel',type==='guest'&&(invite===null||text==='Invalid code'));
    $('roomSubmit').disabled=false;
    if(field==='name')nameField.select();
  }
  const connectTimeout=setTimeout(()=>socket.close(),10000);
  socket.onopen=()=>{clearTimeout(connectTimeout);roomSend({type:type==='host'?'create':'join',name:activeName,code});};
  socket.onclose=()=>{
    clearTimeout(connectTimeout);
    if(roomSocket!==socket||mode!=='lobby'||rejected)return;
    lobbyCode='';
    recover('Lobby service unavailable.');refreshHost();
  };
  socket.onmessage=async({data})=>{
    if(roomSocket!==socket)return;
    let m;try{m=JSON.parse(data);}catch{return;}
    if(!m||typeof m!=='object')return;
    if(m.type==='error'){
      rejected=true;lobbyCode='';
      const p=guest;guest=null;p?.pc.close();
      recover(m.text,m.field);socket.close();return;
    }
    if(m.type==='created'&&type==='host'){
      lobbyCode=m.code;
      const link=new URL(location.href);link.hash=new URLSearchParams({room:lobbyCode});
      showShare(link.href,'Invite',lobbyCode);
      show('roomForm',false);show('room',true);show('start',true);show('botsLabel',true);
      refreshHost();status('Share the link or the 8-character code.');return;
    }
    if(m.type==='joined'&&type==='guest'){
      show('roomForm',false);show('room',true);$('roster').textContent=activeName;
      status('Connecting to the host…');return;
    }
    if(m.type==='offer'&&type==='guest'){await connectGuest(m.code);return;}
    if(type!=='host')return;
    if(m.type==='peer'){
      if(mode!=='lobby'){roomSend({type:'reject',id:m.id});return;}
      if(roomPeers.has(m.id)||roomPeers.size>=7)return;
      let p;
      try{
        p=newHostPeer(m.id,cleanName(m.name));roomPeers.set(m.id,p);refreshHost();
        p.timer=setTimeout(()=>dropped(p),35000);
        const offer=await net.offer(p);
        if(roomPeers.get(m.id)===p)roomSend({type:'offer',id:m.id,code:offer});
      }catch{if(p)dropped(p);else roomSend({type:'reject',id:m.id});}
    }
    const p=roomPeers.get(m.id);
    if(!p)return;
    if(m.type==='left'&&mode==='lobby')dropped(p);
    if(m.type==='answer'&&mode==='lobby'&&!p.accepted){
      p.accepted=true;
      try{await p.pc.setRemoteDescription(net.parse(m.code,'answer'));}catch{dropped(p);}
    }
  };
}
$('start').onclick=()=>{
  if(mode!=='lobby'||$('start').disabled)return;
  roomSend({type:'lock'});
  peers=peers.filter(net.ready);
  for(const p of roomPeers.values())if(!peers.includes(p))dropped(p);
  game=new Game(peers.length+1,crypto.getRandomValues(new Uint32Array(1))[0],false);
  const bots=botCount('botsPerTeam');
  game.add_bots(bots);
  const s=game.snapshot(), roster=[activeName,...peers.map(p=>p.name)];
  const used=new Set(roster.map(nameKey));
  for(const team of teamName)for(let i=0,n=1;i<bots;i++){
    let name;do{name=`${team} Bot ${n++}`;}while(used.has(nameKey(name)));
    used.add(nameKey(name));roster.push(name);
  }
  for(const [i,p] of peers.entries()){
    p.playerId=i+1;
    p.control.send(JSON.stringify({type:'start',id:p.playerId,names:roster,state:Array.from(s)}));
  }
  begin(s,0,roster);lock();
};
function advance(now) {
  if(!game||ended||snapshot[3]>=0||now<=lastSimAt)return;
  // The host clock is independent of rendering. Cap catch-up after sleep.
  carry+=Math.min(now-lastSimAt,DT*5);
  lastSimAt=now;
  let ticked=false;
  while(carry>=DT){
    carry-=DT;
    game.input(0,bits(),yaw,pitch);
    for(const p of peers)if(p.input)game.input(p.playerId,now-p.lastInput<300?p.input[0]:0,p.input[1],p.input[2]);
    game.step();ticked=true;
  }
  if(!ticked)return;
  const previousTags=snapshot[1]+snapshot[2];
  snapshot=game.snapshot();
  if(snapshot[1]+snapshot[2]>previousTags)reportTags();
  if(role==='host'&&(snapshot[0]-lastSentTick>=3||snapshot[3]>=0)){
    lastSentTick=snapshot[0];
    if(snapshot[3]>=0)clearInterval(hostTimer);
    for(const p of peers){
      net.send(p,snapshot);
      if(snapshot[3]>=0&&net.ready(p))p.control.send(JSON.stringify({type:'finish',state:Array.from(snapshot)}));
    }
  }
}
function frame(now) {
  if(mode==='playing') {
    if(!ended){
      if(role==='practice')advance(now);
      else if(role==='guest'&&now>=nextInput){nextInput=now+1000/45;ownInput[0]=bits();ownInput[1]=yaw;ownInput[2]=pitch;net.send(guest,ownInput);}
      updateHud();
    }
    view.draw(snapshot,self,yaw,pitch,scope,Math.min(.055,(now-previous)/1000));
  }
  previous=now;requestAnimationFrame(frame);
}
for(const id of buttons)$(id).disabled=true;
if(replyLink!==null)await deliverReply();
else try {
  await init({module_or_path:new URL('./lazer_bg.wasm',location.href)});
  reloadTicks=shot_cooldown_ticks();
  const dojoData=new Game(0,1,true), yardData=new Game(2,1,false);
  const layouts={dojo:dojoData.geometry(),yard:yardData.geometry()}, zones=dojoData.hitboxes();
  dojoData.free();yardData.free();
  view=await createView($('view'),$('map'),layouts,zones);
  $('backend').textContent=view.backend;
  view.draw(null);
  for(const id of buttons)$(id).disabled=false;
  status(`${view.backend} ready`);
  if(inviteLink!==null)choose('guest',location.href);
  else if(invite!==null&&signalUrl){
    const code=normalizeCode(invite);
    if(validCode(code)){
      choose('guest',code);
      status('Enter or confirm your name to join.');
      nameField.select();
    }else{choose('guest');status('Invalid code');}
  }
  requestAnimationFrame(frame);
} catch(error) {console.error(error);status(`Could not start the game: ${error.message}`);}
