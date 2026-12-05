import * as T from 'three/webgpu';

// Cosmetic first-person model. The authoritative laser still starts at eye height.
export function createTagger(camera) {
  const model=new T.Group();
  camera.add(model);
  const cuboid=new T.BoxGeometry();
  const palette={ shell:0x253344, panel:0x5a7488, dark:0x151f2e, glove:0x526477, cuff:0x292f42, glow:0x50eaff };
  const mats=Object.fromEntries(Object.entries(palette).map(([name,color])=>[name,new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false})]));
  function part(x,y,z,w,h,d,mat,order=10) {
    const mesh=new T.Mesh(cuboid,mats[mat]);
    mesh.position.set(x,y,z);mesh.scale.set(w,h,d);mesh.renderOrder=order;mesh.frustumCulled=false;model.add(mesh);return mesh;
  }
  function ring(z,r,width,mat,order) {
    const mesh=new T.Mesh(new T.TorusGeometry(r,width,8,20),mats[mat]);
    mesh.position.set(0,.137,z);mesh.renderOrder=order;mesh.frustumCulled=false;model.add(mesh);
  }
  // Built like an arcade laser-tag toy, with a blocky gloved right hand.
  part(.072,-.115,.19,.111,.098,.25,'cuff',15).rotation.x=.12;
  part(.056,-.074,.078,.118,.105,.118,'glove',16);
  part(.018,-.043,.039,.104,.109,.105,'glove',16);
  part(0,-.063,.024,.075,.125,.081,'dark',14);
  part(0,0,-.085,.151,.092,.31,'shell',12);
  part(0,.051,-.099,.125,.018,.25,'panel',13);
  part(-.077,.006,-.097,.012,.049,.216,'panel',13);
  part(-.084,.014,-.109,.008,.018,.151,'glow',14);
  part(0,0,-.253,.116,.071,.075,'dark',11);
  part(0,0,-.294,.08,.043,.012,'glow',11);
  part(0,.074,-.068,.085,.049,.102,'dark',13);
  ring(-.113,.076,.018,'dark',13);
  ring(-.077,.076,.020,'shell',14);
  ring(-.055,.076,.013,'panel',15);
  ring(-.049,.066,.004,'glow',16);
  let blend=0;
  model.visible=false;
  return {
    update(scope,dt,tint,tick) {
      model.visible=true;
      blend+=(Number(scope)-blend)*Math.min(1,dt*19);
      const hip=1-blend;
      // At full zoom the optic's axis is exactly on the camera's sight line.
      model.position.set(.245*hip,-.137-.144*hip+Math.sin(tick*.065)*.0025*hip,-.46-.018*blend);
      model.rotation.set(0,.13*hip,-.11*hip);
      mats.glow.color.set(tint);
      return blend;
    },
  };
}
