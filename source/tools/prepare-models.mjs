// Offline asset pipeline: takes raw Objaverse/Sketchfab GLBs and produces game-ready GLBs.
//  - removes landing gear (gear-up for flight) using name + geometric heuristics
//  - auto-orients: nose -> +Z, up -> +Y, centred, scaled to real-world length (metres)
//  - dedupes / welds / compresses textures (WebP, max 2048) and meshes (meshopt)
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, weld, textureCompress, meshopt, flatten, join, resample } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const SRC = '/workspace/flight-assets-src/glb/';
const MODELS = [
  { id: 'af915a32b088402f8b22e31f93af09af', out: 'f14.glb', length: 19.1, keepNames: [] },
  { id: '824b341826474fa483dcbc0fa3b15fb0', out: 'mig29.glb', length: 17.3, keepNames: [] },
  { id: '01b4128f65094d899e10c659e60f0858', out: 'f22.glb', length: 18.9, keepNames: [] },
];

await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const mul = (m, v) => [m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12], m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13], m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]];

function nodeVerts(node) {
  const mesh = node.getMesh(); if (!mesh) return [];
  const wm = node.getWorldMatrix(); const out = [];
  for (const p of mesh.listPrimitives()) {
    const a = p.getAttribute('POSITION'); const e = [];
    for (let i = 0; i < a.getCount(); i++) out.push(mul(wm, a.getElement(i, e)));
  }
  return out;
}
const bbox = (vs) => { const mn = [1e9,1e9,1e9], mx = [-1e9,-1e9,-1e9]; for (const v of vs) for (let k=0;k<3;k++){ mn[k]=Math.min(mn[k],v[k]); mx[k]=Math.max(mx[k],v[k]); } return { mn, mx, sz: mx.map((x,k)=>x-mn[k]), c: mx.map((x,k)=>(x+mn[k])/2) }; };

for (const M of MODELS) {
  const doc = await io.read(SRC + M.id + '.glb');
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
  const meshNodes = doc.getRoot().listNodes().filter(n => n.getMesh());
  const all = []; const per = new Map();
  for (const n of meshNodes) { const vs = nodeVerts(n); per.set(n, vs); for (const v of vs) all.push(v); }
  const B = bbox(all);
  // Find the fuselage axis via bilateral symmetry: the aircraft's top-view silhouette is
  // mirror-symmetric about the vertical plane through the fuselage axis.
  let cx=0,cz=0; for (const v of all){cx+=v[0];cz+=v[2];} cx/=all.length; cz/=all.length;
  const sample = all.filter((_,i)=>i%Math.max(1,Math.floor(all.length/40000))===0);
  const G=96; let best=-1, ang=0;
  for (let d=0; d<180; d+=1) {
    const a=d*Math.PI/180, ca=Math.cos(a), sa=Math.sin(a);
    const pts=sample.map(v=>{const x=v[0]-cx, z=v[2]-cz; return [x*ca+z*sa, -x*sa+z*ca];}); // u along axis, w lateral
    let wmin=1e9,wmax=-1e9,umin=1e9,umax=-1e9; for(const[u,w] of pts){wmin=Math.min(wmin,w);wmax=Math.max(wmax,w);umin=Math.min(umin,u);umax=Math.max(umax,u);}
    const ext=Math.max(umax-umin,wmax-wmin)*1.02, wc=(wmin+wmax)/2, uc=(umin+umax)/2;
    const grid=new Uint8Array(G*G);
    for(const[u,w] of pts){const i=Math.floor(((u-uc)/ext+0.5)*G), j=Math.floor(((w-wc)/ext+0.5)*G); if(i>=0&&i<G&&j>=0&&j<G) grid[i*G+j]=1;}
    let inter=0,uni=0; for(let i=0;i<G;i++)for(let j=0;j<G;j++){const a1=grid[i*G+j],b1=grid[i*G+(G-1-j)]; if(a1&&b1)inter++; if(a1||b1)uni++;}
    const score=inter/uni; if(score>best){best=score; ang=a;}
  }
  let ax=[Math.cos(ang),0,Math.sin(ang)];
  console.log('symmetry score', best.toFixed(3), 'axis deg', (ang*180/Math.PI).toFixed(0));
  // decide nose vs tail: tail end has taller vertical fins
  const proj = v => (v[0]-cx)*ax[0]+(v[2]-cz)*ax[2];
  let pmin=1e9,pmax=-1e9; for (const v of all){const p=proj(v); pmin=Math.min(pmin,p); pmax=Math.max(pmax,p);} 
  const L=pmax-pmin; let hiA=-1e9, hiB=-1e9;
  for (const v of all){const p=proj(v); if(p>pmax-L*0.3) hiA=Math.max(hiA,v[1]); if(p<pmin+L*0.3) hiB=Math.max(hiB,v[1]);}
  if (hiA > hiB) ax = ax.map(x=>-x); // +ax end has fins => that's tail, flip so ax points to nose
  // gear removal
  let removed = [];
  const Lh = Math.max(B.sz[0], B.sz[2]);
  for (const n of meshNodes) {
    const name = (n.getName()||'') + ' ' + (n.getParentNode()?.getName()||'');
    const b = bbox(per.get(n)); if (!per.get(n).length) continue;
    const low = (b.c[1]-B.mn[1])/B.sz[1]; const horiz = Math.max(b.sz[0], b.sz[2]);
    const byName = /gear|wheel|pnevmatic|shassi|koleso|stoika/i.test(name) && !/bay/i.test(name);
    const byGeo = low < 0.33 && horiz < 0.22*Lh && b.sz[1] > 0.02*B.sz[1] && b.sz[1] > 0.35*horiz;
    if (byName || byGeo) { removed.push(n.getName()); n.setMesh(null); }
  }
  // recompute bbox after removal
  const rest=[]; for (const n of meshNodes) if (n.getMesh()) for (const v of per.get(n)) rest.push(v);
  // build root transform: rotate so ax -> +Z, centre, scale
  const yaw = Math.atan2(ax[0], ax[2]); // angle of ax around Y from +Z
  const s = M.length / L;
  const cosY=Math.cos(-yaw), sinY=Math.sin(-yaw);
  const rot = v => [v[0]*cosY + v[2]*sinY, v[1], -v[0]*sinY + v[2]*cosY];
  const R = bbox(rest.map(rot));
  const root = doc.createNode('AircraftRoot');
  const q = [0, Math.sin(-yaw/2), 0, Math.cos(-yaw/2)];
  root.setRotation(q).setScale([s,s,s]);
  // translation applied after rotation+scale: centre of bbox -> origin (y centre on fuselage)
  root.setTranslation([-R.c[0]*s, -R.c[1]*s, -R.c[2]*s]);
  for (const child of scene.listChildren()) { scene.removeChild(child); root.addChild(child); }
  scene.addChild(root);
  await doc.transform(
    prune(), dedup(), flatten(), join({ keepNamed: false }), weld(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [2048, 2048], quality: 88 }),
    meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
  );
  await io.write('public/models/' + M.out, doc);
  console.log(M.out, 'removed', removed.length, 'yaw', (yaw*180/Math.PI).toFixed(1), 'L', L.toFixed(2), 'scale', s.toFixed(3), 'finalSize', R.sz.map(x=>(x*s).toFixed(2)).join('x'));
}
