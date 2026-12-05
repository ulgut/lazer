import * as T from 'three/webgpu';
import { createTagger } from './tagger.js';
import { MAX_ACTORS as MAX, isActive, playerOffset } from './state.js';

export const TEAM = ['#5caaff', '#ff666f'];
const SIZES = [0x475463, 0x394350, 0x254e82, 0x80313a, 0x667082];
const box = new T.BoxGeometry();
// Bake face shading into the shared cube. No per-pixel lights or shadow maps.
const normals=box.getAttribute('normal'), faceColors=[];
for(let i=0;i<normals.count;i++) {
  const shade=normals.getY(i)>.5?1:normals.getY(i)<-.5?.48:Math.abs(normals.getX(i))>.5?.77:.63;
  faceColors.push(shade,shade,shade);
}
box.setAttribute('color',new T.Float32BufferAttribute(faceColors,3));
const pos = new T.Object3D();
function instances(count, brightness = 1) {
  const m = new T.InstancedMesh(box, new T.MeshBasicMaterial({ color: new T.Color().setScalar(brightness), vertexColors:true }), count);
  m.frustumCulled = false;
  // Allocate instance colors before the first render so WebGPU compiles the right shader.
  m.setColorAt(0,new T.Color(0xffffff));
  return m;
}
function matrix(mesh, i, x, y, z, w, h, d) {
  pos.position.set(x,y,z); pos.scale.set(w,h,d); pos.updateMatrix(); mesh.setMatrixAt(i,pos.matrix);
}
function edges(points, color) {
  const geometry = new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(points,3));
  return new T.LineSegments(geometry,new T.LineBasicMaterial({color}));
}
function label(text, x, z, color, y = 0.012) {
  const c=document.createElement('canvas'); c.width=512; c.height=128;
  const ctx=c.getContext('2d'); ctx.fillStyle='#111923'; ctx.fillRect(0,0,512,128);
  ctx.strokeStyle=color; ctx.lineWidth=5; ctx.strokeRect(3,3,506,122);
  ctx.fillStyle=color; ctx.font='bold 70px monospace'; ctx.textAlign='center'; ctx.fillText(text,256,89);
  const tex=new T.CanvasTexture(c); tex.colorSpace=T.SRGBColorSpace;
  const mesh=new T.Mesh(new T.PlaneGeometry(4.8,1.2),new T.MeshBasicMaterial({map:tex}));
  mesh.rotation.x=-Math.PI/2; mesh.position.set(x,y,z); return mesh;
}
function buildArena(geo, map, large) {
  const group=new T.Group(), statics=instances(geo.length/7), trim=[], grid=[];
  const [x0,,z0,x1,,z1]=geo.subarray(0,6);
  const color=new T.Color(); const shapes=[];
  for(let i=0;i<geo.length;i+=7) {
    const [a,b,c,d,e,f,s]=geo.subarray(i,i+7);
    matrix(statics,i/7,(a+d)/2,(b+e)/2,(c+f)/2,d-a,e-b,f-c);
    statics.setColorAt(i/7,color.setHex(SIZES[s])); shapes.push({a,b,c,d,e,f,s});
    if(s!==0 && s!==1) trim.push(a,e+.014,c,d,e+.014,c,d,e+.014,c,d,e+.014,f,d,e+.014,f,a,e+.014,f,a,e+.014,f,a,e+.014,c);
  }
  const gridStep=large?4:2;
  for(let x=x0;x<=x1;x+=gridStep) grid.push(x,.005,z0,x,.005,z1);
  for(let z=z0;z<=z1;z+=gridStep) grid.push(x0,.005,z,x1,.005,z);
  const spawn=large?76:21;
  const labels=large?[['GANTRY',-12,-27,2.565],['MID',0,8,0.012],['TUNNEL',0,28,0.012]]
    :[['UPPER',0,-9,2.565],['MID',0,2,0.012],['LOW',0,10,0.012]];
  group.add(statics,edges(grid,0x58677a),edges(trim,0xc6eaff),
    ...labels.map(([title,x,z,y])=>label(title,x,z,'#c6eaff',y)),label('BLUE',-spawn,0,TEAM[0]),label('RED',spawn,0,TEAM[1]));
  const strips=instances(28);
  for(let i=0;i<12;i++) {
    const team=+(i>=6), x=team?x1-.06:x0+.06, z=z0+(i%6+.5)*(z1-z0)/6;
    matrix(strips,i,x,2.8,z,.04,.12,(z1-z0)*.1125);strips.setColorAt(i,color.set(TEAM[team]));
  }
  for(let i=0;i<16;i++) {
    const x=x0+(i%8+.5)*(x1-x0)/8, z=i<8?z0+.04:z1-.04;
    matrix(strips,12+i,x,3.8,z,(x1-x0)*.097,.055,.035);
    strips.setColorAt(12+i,color.set(i%8<2?TEAM[0]:i%8>=6?TEAM[1]:'#829eb5'));
  }
  group.add(strips);
  const background=document.createElement('canvas');background.width=map.width;background.height=map.height;
  const ctx=background.getContext('2d'), scale=Math.min(326/(x1-x0),169/(z1-z0));
  const mx=x=>180+x*scale, mz=z=>120+z*scale;
  ctx.scale(background.width/360,background.height/218);
  ctx.fillStyle='#0d1929';ctx.fillRect(0,0,360,218);
  ctx.fillStyle='#233140';ctx.fillRect(mx(x0),mz(z0),(x1-x0)*scale,(z1-z0)*scale);
  for(const {a,b,c,d,e,f,s} of shapes) {
    if(!s)continue;
    ctx.fillStyle=s===2?'#254e82':s===3?'#80313a':b>0?'#435568':e<=.8?'#54647a':'#8293a6';
    ctx.fillRect(mx(a),mz(c),(d-a)*scale,(f-c)*scale);
  }
  ctx.font='bold 11px monospace';ctx.textAlign='center';ctx.fillStyle='#e0e9f2';
  for(const [title,,z] of labels)ctx.fillText(title,180,mz(z)+4);
  ctx.textAlign='left';ctx.fillText(large?'SWITCHYARD / TEAM RADAR':'DOJO / RADAR',13,21);
  const isLow=(x,z)=>large?Math.abs(x)<26&&z>=24&&z<=34:z>7;
  return {group,background,mx,mz,isLow};
}

export async function createView(canvas, map, layouts, zones) {
  const forceWebGL=new URLSearchParams(location.search).has('webgl');
  let renderer=new T.WebGPURenderer({canvas, antialias:true, forceWebGL});
  try { await renderer.init(); }
  catch(error) {
    if(forceWebGL) throw error;
    renderer.dispose();
    // A canvas that acquired a GPU context cannot always be reused by another API.
    const replacement=canvas.cloneNode();canvas.replaceWith(replacement);canvas=replacement;
    renderer=new T.WebGPURenderer({canvas, antialias:true, forceWebGL:true});await renderer.init();
  }
  const backend=renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2';
  const scene=new T.Scene();scene.background=new T.Color(0x151f30);scene.fog=new T.Fog(0x151f30,42,105);
  const camera=new T.PerspectiveCamera(76,1,.055,150);camera.rotation.order='YXZ';scene.add(camera);
  const tagger=createTagger(camera), baseLens=Math.tan(76*Math.PI/360), color=new T.Color();
  const dojo=buildArena(layouts.dojo,map,false), yard=buildArena(layouts.yard,map,true);
  let arena=yard;
  scene.add(arena.group);
  function setArena(practice) {
    scene.remove(arena.group);arena=practice?dojo:yard;scene.add(arena.group);
    scene.fog.near=practice?26:42;scene.fog.far=practice?69:105;
  }
  const armor=instances(MAX*2), legs=instances(MAX*2), rims=instances(MAX*2), beams=instances(MAX*2);
  const impact=instances(MAX*2);
  for(const m of [armor,legs,rims,beams,impact]) m.count=0;
  const cubeEdges=new T.EdgesGeometry(box).getAttribute('position');
  const outlinePoints=new T.BufferAttribute(new Float32Array(MAX*2*cubeEdges.count*3),3).setUsage(T.DynamicDrawUsage);
  const outlineGeometry=new T.BufferGeometry().setAttribute('position',outlinePoints);
  outlineGeometry.setDrawRange(0,0);
  const outlines=new T.LineSegments(outlineGeometry,new T.LineBasicMaterial({color:0xffebc5}));
  outlines.frustumCulled=false;
  scene.add(armor,legs,rims,beams,impact,outlines);
  const ray=new T.Object3D(), from=new T.Vector3(), to=new T.Vector3(), delta=new T.Vector3(), up=new T.Vector3(0,1,0);
  const mp=map.getContext('2d');mp.scale(map.width/360,map.height/218);
  const smooth=Array.from({length:MAX},()=>({x:0,y:0,z:0,deaths:0,seen:false}));
  let lastFov=0;
  function resize() {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.35,Math.sqrt(2_100_000/(innerWidth*innerHeight))));
    renderer.setSize(innerWidth,innerHeight,false); camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
  }
  resize(); addEventListener('resize',resize);
  function draw(s, id, yaw, pitch, scope, dt, snap = false) {
    if(!s) {camera.position.set(-45,8,-6);camera.lookAt(-5,2,-6);renderer.render(scene,camera);return;}
    const j=playerOffset(id), n=s[4], team=s[j+5], aim=tagger.update(scope,dt,TEAM[team],s[0]);
    const fov=Math.atan(baseLens/(1+aim))*360/Math.PI;
    if(Math.abs(fov-lastFov)>.025) { lastFov=fov;camera.fov=fov;camera.updateProjectionMatrix(); }
    const k=1-Math.exp(-dt*28);
    let ac=0, lc=0;
    for(let i=0;i<n;i++) {
      const p=smooth[i];
      if(!isActive(s,i)){p.seen=false;continue;}
      const o=playerOffset(i), [x,y,z]=s.subarray(o,o+3);
      const deaths=s[o+8];
      const snapThis=snap||!p.seen||p.deaths!==deaths||(p.x-x)**2+(p.z-z)**2>20;
      p.deaths=deaths;
      if(snapThis) {p.x=x;p.y=y;p.z=z;p.seen=true;} else {p.x+=(x-p.x)*k;p.y+=(y-p.y)*k;p.z+=(z-p.z)*k;}
      if(i===id) { camera.position.set(p.x,p.y+1.5,p.z);continue; }
      const tint=TEAM[s[o+5]];
      for(let h=0;h<zones.length;h+=6) {
        const [a,b,c,d,e,f]=zones.subarray(h,h+6);
        matrix(armor,ac,p.x+(a+d)/2,p.y+(b+e)/2,p.z+(c+f)/2,d-a,e-b,f-c);
        armor.setColorAt(ac,color.set(tint).multiplyScalar(h===0?.56:1));
        // Trace the actual Rust tag-zone dimensions, not a loosely fitted model.
        for(let q=0;q<cubeEdges.count;q++) {
          outlinePoints.setXYZ(ac*cubeEdges.count+q,
            p.x+(a+d)/2+cubeEdges.getX(q)*(d-a+.003),
            p.y+(b+e)/2+cubeEdges.getY(q)*(e-b+.003),
            p.z+(c+f)/2+cubeEdges.getZ(q)*(f-c+.003));
        }
        // Thin high-contrast faceplate/vest stripe within the scoring bounds.
        matrix(rims,ac,p.x,p.y+e-.075,p.z,d-a+.002,.045,f-c+.002);
        rims.setColorAt(ac,color.set(h===0?0xc6e1e8:0x12212f)); ac++;
      }
      for(const side of [-1,1]) {
        matrix(legs,lc,p.x+side*.15,p.y+.385,p.z,.21,.77,.35);
        legs.setColorAt(lc++,color.set(0x354354));
      }
    }
    camera.rotation.set(pitch,-yaw,0,'YXZ');
    armor.count=rims.count=ac; legs.count=lc;
    outlineGeometry.setDrawRange(0,ac*cubeEdges.count);outlinePoints.needsUpdate=true;
    let bc=0;
    for(let b=playerOffset(n);b+7<s.length&&bc<MAX*2;b+=8) {
      from.set(s[b],s[b+1],s[b+2]); to.set(s[b+3],s[b+4],s[b+5]); delta.subVectors(to,from);
      if(delta.lengthSq()<.001) continue;
      if(from.distanceTo(camera.position)<.35) {
        if(delta.lengthSq()<.30) continue;
        from.addScaledVector(delta,Math.min(.48/delta.length(),.45));
        from.x+=Math.cos(yaw)*.20;from.z+=Math.sin(yaw)*.20;from.y-=.18;
      }
      delta.subVectors(to,from); ray.position.copy(from).lerp(to,.5);
      ray.scale.set(.032,delta.length(),.032); ray.quaternion.setFromUnitVectors(up,delta.normalize()); ray.updateMatrix();
      beams.setMatrixAt(bc,ray.matrix);beams.setColorAt(bc,color.set(TEAM[s[b+6]]));
      matrix(impact,bc,to.x,to.y,to.z,.08,.08,.08);impact.setColorAt(bc,color);bc++;
    }
    beams.count=impact.count=bc;
    for(const m of [armor,legs,rims,beams,impact]) {m.instanceMatrix.needsUpdate=true;if(m.instanceColor)m.instanceColor.needsUpdate=true;}
    const {background,mx,mz,isLow}=arena;
    mp.drawImage(background,0,0,360,218);
    for(let i=0;i<n;i++) {
      const o=playerOffset(i);
      if(!isActive(s,i)||s[o+5]!==team)continue;
      const p=smooth[i], x=mx(p.x), z=mz(p.z);
      mp.fillStyle=i===id?'#fff':TEAM[team];mp.beginPath();
      if(i===id) {mp.moveTo(x+Math.sin(yaw)*10,z-Math.cos(yaw)*10);mp.lineTo(x+Math.sin(yaw+2.5)*6,z-Math.cos(yaw+2.5)*6);mp.lineTo(x+Math.sin(yaw-2.5)*6,z-Math.cos(yaw-2.5)*6);mp.closePath();}
      else {mp.arc(x,z,4.5,0,Math.PI*2);}
      mp.fill();
      if(i!==id) {mp.font='bold 10px monospace'; const floor=p.y>1.8?'▲':isLow(p.x,p.z)?'LOW':'';mp.fillText(`P${i+1} ${floor}`,x+7,z+3);}
    }
    renderer.render(scene,camera);
  }
  return { backend, draw, setArena, get canvas(){return canvas;} };
}
