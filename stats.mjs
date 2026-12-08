import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import fs from 'fs';
await MeshoptDecoder.ready;
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
export async function load(f){const j=JSON.parse(fs.readFileSync(f));const res={};for(const b of j.buffers||[])if(b.uri&&b.uri.startsWith('data:')){res[b.uri]=Buffer.from(b.uri.split(',')[1],'base64')}for(const im of j.images||[])if(im.uri&&im.uri.startsWith('data:')){res[im.uri]=Buffer.from(im.uri.split(',')[1],'base64')}return io.readJSON({json:j,resources:res})}
if((process.argv[1]||"").endsWith("stats.mjs")&&process.argv[2]){const rows=[];for(const f of process.argv.slice(2)){const d=await load(f);let v=0,t=0,prims=0,maxE=0,bodyV=0;
for(const n of d.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;let p=n,name='';while(p){if(/^(Carroceria|Roda|Farol|Lanterna|Capo|Tampa|Porta|Interior)/.test(p.getName())){name=p.getName();break}p=p.getParentNode?.()||null;break}
for(const pr of m.listPrimitives()){prims++;const pos=pr.getAttribute('POSITION');v+=pos.getCount();const ix=pr.getIndices();t+=(ix?ix.getCount():pos.getCount())/3;}}
rows.push([f.split('/').pop().replace('.json',''),v,Math.round(t),prims,(fs.statSync(f).size/1e6).toFixed(2)])}
for(const r of rows)console.log(r.join('\t'))}
