import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {flatten,clearNodeTransform} from '@gltf-transform/functions';
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);const d=await io.read(process.argv[2]);await d.transform(flatten());
for(const n of d.getRoot().listNodes()){if(n.getMesh())clearNodeTransform(n)}
const r={};for(const n of d.getRoot().listNodes()){const m=n.getMesh();if(!m)continue;for(const p of m.listPrimitives()){const k=p.getMaterial()?.getName();const a=p.getAttribute('POSITION'),e=[0,0,0];const o=r[k]=r[k]||{v:0,mn:[1e9,1e9,1e9],mx:[-1e9,-1e9,-1e9]};for(let i=0;i<a.getCount();i++){a.getElement(i,e);for(let j=0;j<3;j++){o.mn[j]=Math.min(o.mn[j],e[j]);o.mx[j]=Math.max(o.mx[j],e[j])}}o.v+=a.getCount()}}
for(const k in r)console.log(k.padEnd(16),String(r[k].v).padStart(6),r[k].mn.map(v=>v.toFixed(2)).join(','),'..',r[k].mx.map(v=>v.toFixed(2)).join(','))
