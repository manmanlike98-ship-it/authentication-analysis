'use strict';
// Offline build tool for the single-mesh Hunyuan SW07 source. No runtime GLB, network or npm dependencies.
// The source's axes, proportions and bind pose are part of the rig contract. Recheck weights
// and colliders in createDistrictBoss before substituting a differently proportioned sculpt.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');

function simplify(){
  const bytes=fs.readFileSync(path.join(__dirname,'../art/models/lobby-mech/HY3D-mech.glb')),start=28+bytes.readUInt32LE(12),glb=JSON.parse(bytes.toString('utf8',20,start-8));
  assert.equal(glb.meshes.length,1);
  assert.equal(glb.meshes[0].primitives[0].attributes.POSITION,0);
  assert.equal(glb.meshes[0].primitives[0].indices,1);
  const N=glb.accessors[0].count,idxCount=glb.accessors[1].count;
  const pos=new Float32Array(bytes.buffer,bytes.byteOffset+start,N*3),idx=new Uint32Array(bytes.buffer,bytes.byteOffset+start+pos.byteLength,idxCount);

  assert.equal(glb.accessors[0].componentType,5126);
  assert.equal(glb.accessors[1].componentType,5125);
  assert.equal(glb.bufferViews[1].byteOffset,pos.byteLength);
  // Weld coincident endpoints in the source before collecting plane quadrics.
  const aliases=new Map();
  for(let k=0;k<idxCount;k++){
    const a=idx[k],b=idx[k%3===2?k-2:k+1];
    if(a!==b&&pos[3*a]===pos[3*b]&&pos[3*a+1]===pos[3*b+1]&&pos[3*a+2]===pos[3*b+2])
      aliases.set(Math.max(a,b),Math.min(a,b));
  }
  for(let k=0;k<idxCount;k++)while(aliases.has(idx[k]))idx[k]=aliases.get(idx[k]);
  let initial=0;
  for(let k=0;k<idxCount;k+=3){
   const a=idx[k],b=idx[k+1],c=idx[k+2];
   if(a===b||b===c||a===c)continue;
   idx[initial++]=a;idx[initial++]=b;idx[initial++]=c;
  }
  console.log('Welded',aliases.size,'edges;', (idxCount-initial)/3,'removed faces');
  const q=new Float64Array(N*10), extrema=new Set();
  for(let axis=0;axis<3;axis++){
   let lo=0,hi=0;
   for(let i=0;i<N;i++){
     let v=pos[i*3+axis];
     if(v<pos[lo*3+axis])lo=i;
     if(v>pos[hi*3+axis])hi=i;
   }
   extrema.add(lo);extrema.add(hi);
  }
  // Each face contributes a plane-distance error. A weak point constraint
  // regularizes flat plates and keeps the new vertex near its original patch.
  function add(id,a,b,c,d,w){
   const j=id*10,k=id*3,x=pos[k],y=pos[k+1],z=pos[k+2];
   const side=Math.abs(x);
   if(y>.883||side>.27&&y>.76)w*=2.3;
   else if(y>.42&&y<.56&&side>.175||y<.135||y>.76&&side<.096)w*=1.45;
   const e=.0007;
   q[j]+=w*(a*a+e);q[j+1]+=w*a*b;q[j+2]+=w*a*c;q[j+3]+=w*(a*d-e*x);
   q[j+4]+=w*(b*b+e);q[j+5]+=w*b*c;q[j+6]+=w*(b*d-e*y);
   q[j+7]+=w*(c*c+e);q[j+8]+=w*(c*d-e*z);
   q[j+9]+=w*(d*d+e*(x*x+y*y+z*z));
  }
  for(let i=0;i<initial;i+=3){
   const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
   const x=pos[b]-pos[a],y=pos[b+1]-pos[a+1],z=pos[b+2]-pos[a+2];
   const u=pos[c]-pos[a],v=pos[c+1]-pos[a+1],w=pos[c+2]-pos[a+2];
   let l=y*w-z*v,m=z*u-x*w,n=x*v-y*u;
   const area=Math.sqrt(l*l+m*m+n*n);
   if(!area)continue;
   l/=area;m/=area;n/=area;
   let d=-l*pos[a]-m*pos[a+1]-n*pos[a+2];
   add(idx[i],l,m,n,d,area);add(idx[i+1],l,m,n,d,area);add(idx[i+2],l,m,n,d,area);
  }
  const next=new Int32Array(idxCount),first=new Int32Array(N),best=new Float64Array(N),
   partner=new Int32Array(N),xyz=new Float32Array(N*3),parent=new Int32Array(N),
   touched=new Uint8Array(N),pinned=new Uint8Array(N),link=new Int32Array(N);
  for(let i of extrema)pinned[i]=1;
  for(let i=0;i<N;i++)parent[i]=i;
  let size=initial,ids=Int32Array.from({length:N},(_,i)=>i),count=N,attempt=0;
  function candidate(i,j){
   if(i>j||pinned[i]&&pinned[j])return;
   const a=i*10,b=j*10;
   const A=q[a]+q[b],B=q[a+1]+q[b+1],C=q[a+2]+q[b+2],D=q[a+3]+q[b+3],
         E=q[a+4]+q[b+4],F=q[a+5]+q[b+5],G=q[a+6]+q[b+6],
         H=q[a+7]+q[b+7],I=q[a+8]+q[b+8],J=q[a+9]+q[b+9];
   const s=i*3,t=j*3,ax=pos[s],ay=pos[s+1],az=pos[s+2],bx=pos[t],by=pos[t+1],bz=pos[t+2];
   const mx=(ax+bx)/2,my=(ay+by)/2,mz=(az+bz)/2;
   let x,y,z;
   if(pinned[i]||pinned[j]){
    const p=pinned[i]?s:t;x=pos[p];y=pos[p+1];z=pos[p+2];
   }else{
    const a0=E*H-F*F,a1=C*F-B*H,a2=B*F-C*E,det=A*a0+B*a1+C*a2;
    x=-(a0*D+a1*G+a2*I)/det;
    y=-(a1*D+(A*H-C*C)*G+(B*C-A*F)*I)/det;
    z=-(a2*D+(B*C-A*F)*G+(A*E-B*B)*I)/det;
    if(!det||(x-mx)**2+(y-my)**2+(z-mz)**2>.8*((ax-bx)**2+(ay-by)**2+(az-bz)**2)||y<0){
      x=mx;y=my;z=mz;
    }
   }
   const lo=glb.accessors[0].min,hi=glb.accessors[0].max;
   x=Math.max(lo[0],Math.min(x,hi[0]));y=Math.max(lo[1],Math.min(y,hi[1]));z=Math.max(lo[2],Math.min(z,hi[2]));
   const cost=x*(A*x+2*(B*y+C*z+D))+y*(E*y+2*(F*z+G))+z*(H*z+2*I)+J;
   if(cost<best[i]){best[i]=cost;partner[i]=j;xyz[s]=x;xyz[s+1]=y;xyz[s+2]=z}
   if(cost<best[j]){best[j]=cost;partner[j]=i;xyz[t]=x;xyz[t+1]=y;xyz[t+2]=z}
  }
  // Verify the link condition and reject flips, degeneracies and severe folds.
  function inspect(i,j,x,y,z,mark){
   const a=i*3,ax=pos[a],ay=pos[a+1],az=pos[a+2];
   let edges=0,common=0;
   for(let k=first[i];k>=0;k=next[k]){
     const u=parent[idx[k%3===2?k-2:k+1]],v=parent[idx[k%3===0?k+2:k-1]];
     if(u===v)continue;
     if(mark)link[u]=attempt;
     else if(link[u]===attempt)common++;
     if(u===j||v===j){edges++;continue}
     const s=u*3,t=v*3,X=pos[s],Y=pos[s+1],Z=pos[s+2];
     const dx=pos[t]-X,dy=pos[t+1]-Y,dz=pos[t+2]-Z;
     const l=dy*(az-Z)-dz*(ay-Y),m=dz*(ax-X)-dx*(az-Z),n=dx*(ay-Y)-dy*(ax-X);
     const p=dy*(z-Z)-dz*(y-Y),q=dz*(x-X)-dx*(z-Z),r=dx*(y-Y)-dy*(x-X);
     const dot=l*p+m*q+n*r;
     if(dot<=0||dot*dot<.15*(l*l+m*m+n*n)*(p*p+q*q+r*r))return false;
   }
   return edges===2&&(mark||common===2);
  }
  function reduce(goal){
   let rounds=0;
   while(size>3*goal){
     for(let k=0;k<count;k++){const i=ids[k];first[i]=-1;best[i]=Infinity;touched[i]=0}
     for(let k=0;k<size;k++){const i=idx[k];next[k]=first[i];first[i]=k}
     for(let k=0;k<size;k+=3){
       let i=idx[k],j=idx[k+1],l=idx[k+2];
       candidate(i,j);candidate(j,l);candidate(l,i);
     }
     const sample=[];for(let k=0;k<count;k+=Math.max(1,count>>10))sample.push(best[ids[k]]);
     sample.sort((a,b)=>a-b);
     const cutoff=sample[Math.floor(.65*sample.length)];
     let remain=(size/3-goal)/2;
     for(let k=0;k<count&&remain>0;k++){
       const i=ids[k],j=partner[i];
       if(touched[i]||touched[j]||best[i]>cutoff||best[i]===Infinity)continue;
       const a=i*3,x=xyz[a],y=xyz[a+1],z=xyz[a+2];
       attempt++;
       if(!inspect(i,j,x,y,z,true)||!inspect(j,i,x,y,z,false))continue;
       touched[i]=touched[j]=1;
       pos[a]=x;pos[a+1]=y;pos[a+2]=z;
       parent[j]=i;pinned[i]|=pinned[j];
       for(let n=0;n<10;n++)q[i*10+n]+=q[j*10+n];
       remain--;
     }
     let w=0;
     for(let k=0;k<size;k+=3){
       const i=parent[idx[k]],j=parent[idx[k+1]],l=parent[idx[k+2]];
       if(i===j||i===l||j===l)continue;
       idx[w++]=i;idx[w++]=j;idx[w++]=l;
     }
     if(w===size)throw Error('No safe collapses at '+size/3);
     size=w;w=0;
     for(let k=0;k<count;k++){const i=ids[k];if(parent[i]===i)ids[w++]=i}
     count=w;
     if(++rounds%5===0)console.log('Triangles',size/3);
   }
  }
  function collect(){
   let positions=[],indices=[],map=new Map;
   for(let k=0;k<size;k++){
    let i=idx[k];
    if(!map.has(i)){
     map.set(i,map.size);
     positions.push(pos[i*3],pos[i*3+1],pos[i*3+2]);
    }
    indices.push(map.get(i));
   }
   let edges=new Map,faces=new Set,seen=new Set;
   for(let k=0;k<size;k+=3){
    const a=indices[k],b=indices[k+1],c=indices[k+2];
    const x=positions[b*3]-positions[a*3],y=positions[b*3+1]-positions[a*3+1],z=positions[b*3+2]-positions[a*3+2];
    const u=positions[c*3]-positions[a*3],v=positions[c*3+1]-positions[a*3+1],w=positions[c*3+2]-positions[a*3+2];
    assert(Math.hypot(y*w-z*v,z*u-x*w,x*v-y*u)>1e-14,'Degenerate triangle');
    let id=[a,b,c].sort((a,b)=>a-b).join(',');
    if(faces.has(id))throw Error('Duplicate face '+id);faces.add(id);
    for(const [i,j] of [[a,b],[b,c],[c,a]]){
      let code=i*map.size+j,rev=j*map.size+i;
      if(seen.has(code))throw Error('Duplicate directed edge');
      seen.add(code);
      if(edges.has(rev))edges.delete(rev);else edges.set(code,true);
    }
   }
   assert.equal(edges.size,0,'Unexpected mesh boundary');
   return {positions,indices};
  }
  reduce(44000);
  return collect();
}

// Bake creased normals, ambient occlusion and two rigid influences per vertex.
// The white sculpt has no surface attributes. Keep the palette in one place.
function paint({positions,indices}) {
  const P=positions.map(x=>x*13.27), I=indices, count=P.length/3;
  const clamp=t=>Math.min(1,Math.max(0,t));
  const smooth=t=>clamp(t)**2*(3-2*clamp(t));
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const unit=v=>v.map(x=>x/(Math.hypot(...v)||1));
  const sub=(a,b)=>a.map((x,k)=>x-b[k]);
  const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
  const point=i=>P.slice(i*3,i*3+3);
  const clusters=Array.from({length:count},()=>[]),faces=[],normals=new Array(count),refs=Array.from({length:count},(_,i)=>i);
  for(let i=0;i<I.length;i+=3){
    const a=point(I[i]),b=point(I[i+1]),c=point(I[i+2]);
    const n=unit(cross(sub(b,a),sub(c,a)));
    for(let k=0;k<3;k++){
      const id=I[i+k], options=clusters[id];
      let dst=options.find(j=>dot(unit(normals[j]),n)>.48);
      if(dst===undefined){
        dst=options.length?normals.length:id;
        normals[dst]=[0,0,0];refs[dst]=id;options.push(dst);
      }
      const o=point(id),v=unit(sub(point(I[i+(k+1)%3]),o)),w=unit(sub(point(I[i+(k+2)%3]),o));
      const angle=Math.acos(Math.max(-1,Math.min(1,dot(v,w))));
      for(let d=0;d<3;d++)normals[dst][d]+=n[d]*angle;
      faces.push(dst);
    }
  }
  for(let i=0;i<normals.length;i++) normals[i]=unit(normals[i]);
  // Rasterize orthographic depth maps around the bind pose. Integrate
  // cosine-weighted visibility, leaving moving seams dark in the game.
  const vis=new Float32Array(refs.length), weights=new Float32Array(refs.length);
  const width=512, Z=new Float32Array(width*width);
  const Xp=new Float32Array(count),Yp=new Float32Array(count),Zp=new Float32Array(count);
  const samples=64;
  for(let s=0;s<samples;s++){
    Z.fill(-Infinity);
    const h=(s+.5)*2/samples-1, r=Math.sqrt(1-h*h),phi=s*2.39996323;
    const d=[r*Math.sin(phi),h,r*Math.cos(phi)];
    const u=[Math.cos(phi),0,-Math.sin(phi)],v=cross(d,u);
    for(let j=0;j<count;j++){
      const p=point(j);p[1]-=6.5;
      Xp[j]=256+29*dot(u,p);Yp[j]=256+29*dot(v,p);Zp[j]=dot(d,p);
    }
    for(let k=0;k<I.length;k+=3){
      const a=I[k],b=I[k+1],c=I[k+2],x0=Xp[a],y0=Yp[a],x1=Xp[b],y1=Yp[b],x2=Xp[c],y2=Yp[c];
      const det=(x1-x0)*(y2-y0)-(y1-y0)*(x2-x0);
      if(det<=0)continue;
      const l=Math.ceil(Math.min(x0,x1,x2)),m=Math.max(x0,x1,x2);
      const t=Math.ceil(Math.min(y0,y1,y2)),e=Math.max(y0,y1,y2);
      for(let y=t;y<=e;y++)for(let x=l;x<=m;x++){
        const f=((x-x0)*(y2-y0)-(y-y0)*(x2-x0))/det,g=((y-y0)*(x1-x0)-(x-x0)*(y1-y0))/det;
        if(f<0||g<0||f+g>1) continue;
        const z=Zp[a]+(Zp[b]-Zp[a])*f+(Zp[c]-Zp[a])*g;
        const j=x+y*width;if(z>Z[j])Z[j]=z;
      }
    }
    for(let j=0;j<refs.length;j++){
      const f=dot(d,normals[j]);if(f<=0)continue;
      const a=refs[j], gap=Z[Math.round(Yp[a])*width+Math.round(Xp[a])]-Zp[a];
      weights[j]+=f;
      if(gap<.025/f)vis[j]+=f;
    }
  }
  // Keep shoulder fins on the chest and let the arms swing below them.
  // IDs match the runtime pose controller, including the two separate wrists.
  function skin(x,y,z){
    const a=Math.abs(x), arm=x>0?21:17, hip=x>0?28:24;
    const blend=(p,q,t)=>[p,q,Math.round(255*smooth(t))];
    if(y>10.22&&a<.77&&z>-1.4)return blend(3,6,Math.min((y-10.25)/.45,(.76-a)/.21,(z+1.4)/.75));
    if(y>5.48&&a>Math.max(2.14,2.3-(y-6)*.23)-Math.max(0,y-8.5)*.44){
      if(y>9)return blend(arm,3,Math.max((y-9.25)/.83,(1.96-a)/.4,(-z-1)/.4));
      if(y>7.3)return blend(arm+1,arm,(y-7.99)/.82);
      return blend(arm+2,arm+1,(y-6.38)/.45);
    }
    if(y>=7.46)return blend(2,3,(y-7.46)/1.05);
    if(y>5.3)return blend(hip,2,Math.max((y-6.14)/1.22,(.81-a)/.48));
    if(y>2.8)return blend(hip+1,hip,(y-4.33)/1.06);
    return blend(hip+3,hip+2,(y-1.05)/.67);
  }
  function pigment(x,y,z,n,ao){
    const a=Math.abs(x),top=n[1],side=Math.abs(n[0]);
    const armor=[57,83,137],edge=[102,142,199],dark=[31,43,68],alloy=[160,185,213],gold=[205,159,99];
    let c=armor;
    if(y>10.45&&a<.7){if(z<.1||y<11.2)c=dark;if(z>1.52||y>11.53)c=armor}
    else if(y>9.5&&a>1.54){
      if(z<-.9||top<-.38)c=dark;
      if(top>.46)c=edge;
      if(z>.31&&a<2.36&&a>1.64&&y<10.9)c=gold;
    } else if(a>2.12&&y>5.5){
      if(y<6.5||y>8.35)c=dark;
      else if(side>.89)c=edge;
    } else if(y>7.75){
      if(y<9.25||z<-.6)c=dark;
      if(z>1.58&&a<.24+Math.max(0,y-9.68)*.68&&y>9.42)c=alloy;
      if(z>1.32&&a<.18&&y<9.34)c=edge;
    } else if(y>5.08){
      if(z<.6||a<.83)c=dark;
      if(z>1.17&&top>.36)c=edge;
      if(z>1.12&&a<.18)c=alloy;
    } else {
      if(z<.12||y<1.05||y>4.82)c=dark;
      if(y>4.2&&z>1.1&&top>.04||y>1.42&&y<2.1&&z>1.03)c=alloy;
      if(y<1&&z>1.58)c=armor;
    }
    const gain=(.31+.79*ao)*(.86+.34*top+.13*side);
    return c.map((v,i)=>Math.min(255,Math.round(v*gain+[8,13,19][i]*Math.max(0,top))));
  }
  assert(refs.length<65536);
  const rgb=[],bones=[];
  for(let i=0;i<refs.length;i++){
    const p=point(refs[i]);
    rgb.push(...pigment(...p,normals[i],vis[i]/(weights[i]||1)));
  }
  for(let i=0;i<count;i++)bones.push(...skin(...point(i)));
  // Octahedral normals and RGB565 keep the model within the Douyin main package.
  const oct=([x,y,z])=>{
    const l=Math.abs(x)+Math.abs(y)+Math.abs(z)||1;
    x/=l;y/=l;
    return z>=0?[x,y]:[(1-Math.abs(y))*Math.sign(x||1),(1-Math.abs(x))*Math.sign(y||1)];
  };
  const encode=arr=>Buffer.from(arr.buffer).toString('base64');
  return {
    pos:encode(Int16Array.from(P,x=>Math.round(x*2048))),
    joints:encode(Uint8Array.from(bones)),ref:encode(Uint16Array.from(refs.slice(count))),
    normal:encode(Int8Array.from(normals.flatMap(oct),x=>Math.round(x*127))),
    color:encode(Uint16Array.from(refs,(_,i)=>(rgb[3*i]>>3)<<11|(rgb[3*i+1]>>2)<<5|(rgb[3*i+2]>>3))),index:encode(Uint16Array.from(faces))
  };
}

const asset=JSON.stringify(paint(simplify()));
const filename=path.join(__dirname,'../src/web/js/app.bundle.js');
const src=fs.readFileSync(filename,'utf8');
const start=src.indexOf('  const asset = {"pos":',src.indexOf('function createDistrictBoss('));
const end=src.indexOf(';',start);
assert(start>=0&&end>start,'Missing embedded boss payload');
assert(asset.length<940000,'Unexpectedly large model, check main package budget');
const result=src.slice(0,start)+'  const asset = '+asset+src.slice(end);
if(process.argv.includes('--check')) {
  assert(result===src,'Run node scripts/build_boss.cjs to refresh the embedded model');
} else if(result!==src) {
  fs.writeFileSync(filename,result);
}
console.log('HY3D-SW07 packed bytes:',asset.length);
