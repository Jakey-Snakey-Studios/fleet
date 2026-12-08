// Packs a Blender-built combat car (.glb from wreck-rally/tools/carkit.py) into Scrap Dome's model format:
// node pack_sd.mjs in.glb out.json
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS,EXTMeshoptCompression} from '@gltf-transform/extensions';
import {dedup,weld,textureCompress,reorder,quantize,prune} from '@gltf-transform/functions';
import {MeshoptEncoder,MeshoptDecoder} from 'meshoptimizer';import sharp from 'sharp';import fs from 'fs';
await Promise.all([MeshoptEncoder.ready,MeshoptDecoder.ready]);
const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.encoder':MeshoptEncoder,'meshopt.decoder':MeshoptDecoder});
const [inp,out]=process.argv.slice(2);const doc=await io.read(inp);
await doc.transform(dedup({keepUniqueNames:true}),weld(),textureCompress({encoder:sharp,targetFormat:'webp',resize:[512,512],quality:82}),prune({keepLeaves:true,keepAttributes:true}));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method:EXTMeshoptCompression.EncoderMethod.QUANTIZE});
await doc.transform(reorder({encoder:MeshoptEncoder}),quantize());
const {json,resources}=await io.writeJSON(doc,{format:0});
for(const b of json.buffers||[]){const r=resources[b.uri];if(r)b.uri='data:application/octet-stream;base64,'+Buffer.from(r).toString('base64')}
for(const im of json.images||[]){const r=im.uri&&resources[im.uri];if(r)im.uri='data:'+(im.mimeType||'image/webp')+';base64,'+Buffer.from(r).toString('base64')}
fs.writeFileSync(out,JSON.stringify(json));console.log(out,(fs.statSync(out).size/1e6).toFixed(2),'MB')
