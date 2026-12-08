// Writes plain GLB copies of fleet cars (no meshopt compression) for Blender: node unpack.mjs outdir id...
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {MeshoptDecoder} from 'meshoptimizer';import {dequantize} from '@gltf-transform/functions';
import {load} from './stats.mjs';import fs from 'fs';
await MeshoptDecoder.ready;const io=new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [out,...ids]=process.argv.slice(2);
for(const id of ids){const d=await load(new URL('../crumple-zone/assets/cars/'+id+'.json',import.meta.url).pathname);
 for(const e of d.getRoot().listExtensionsUsed())if(/meshopt|quantization/i.test(e.extensionName))e.dispose();
 await d.transform(dequantize());fs.writeFileSync(out+'/'+id+'.glb',await io.writeBinary(d));console.log(id)}
