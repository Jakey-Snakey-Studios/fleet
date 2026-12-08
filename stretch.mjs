// Makes a stretched (limousine) fleet car from a sedan: everything behind the cut moves back by `add` metres,
// so the long middle section is the cabin. Usage: node stretch.mjs src_id new_id add cut
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';import {load} from './stats.mjs';import fs from 'fs';
const [src, id, add, cut] = [process.argv[2], process.argv[3], +process.argv[4], +process.argv[5]];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await load(new URL('./src/' + src + '.json', import.meta.url).pathname);
for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue;
  for (const p of m.listPrimitives()) { const a = p.getAttribute('POSITION'), e = [0, 0, 0], arr = new Float32Array(a.getCount() * 3);
    for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); if (e[2] < cut) e[2] -= add; arr.set(e, i * 3); }
    a.setArray(arr).setNormalized(false); } }
// re-centre along the length
let mn = 1e9, mx = -1e9; for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) { const a = p.getAttribute('POSITION').getArray(); for (let i = 2; i < a.length; i += 3) { mn = Math.min(mn, a[i]); mx = Math.max(mx, a[i]); } } }
const c = (mn + mx) / 2; for (const n of doc.getRoot().listNodes()) { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) { const a = p.getAttribute('POSITION'), arr = a.getArray(); for (let i = 2; i < arr.length; i += 3) arr[i] -= c; a.setArray(arr); } }
for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|quantization/i.test(e.extensionName)) e.dispose();
const {json, resources} = await io.writeJSON(doc, {format: 0});
for (const b of json.buffers || []) { const r = resources[b.uri]; if (r) b.uri = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); }
for (const im of json.images || []) { const r = im.uri && resources[im.uri]; if (r) im.uri = 'data:' + (im.mimeType || 'image/png') + ';base64,' + Buffer.from(r).toString('base64'); }
fs.writeFileSync(new URL('./src/' + id + '.json', import.meta.url).pathname, JSON.stringify(json)); console.log(id, 'length', (mx - mn).toFixed(2));
