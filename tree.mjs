import {load} from './stats.mjs';
const d=await load(process.argv[2]);
const pr=(n,dep)=>{const m=n.getMesh();console.log(' '.repeat(dep*2)+n.getName()+(m?' ['+m.listPrimitives().map(p=>(p.getMaterial()?.getName()||'-')+':'+p.getAttribute('POSITION').getCount()).join(', ')+']':''));for(const c of n.listChildren())pr(c,dep+1)};
for(const s of d.getRoot().listScenes())for(const n of s.listChildren())pr(n,0);
console.log('materials',d.getRoot().listMaterials().map(m=>m.getName()).join(','));
