// Imports "Generic Town Bus" by own.guest (Sketchfab, CC BY 4.0) into the fleet source format.
// Its four wheels come merged in two meshes (one per axle), so they are split left/right here.
import {NodeIO} from '@gltf-transform/core';import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {flatten, clearNodeTransform, joinPrimitives, prune, dedup} from '@gltf-transform/functions';
import fs from 'fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [inp, id] = process.argv.slice(2);
const doc = await io.read(inp), root = doc.getRoot(), scene = root.listScenes()[0];
await doc.transform(flatten());
for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);
const S = 1.0 / 11.6;                         // wheels about 1 m tall
// front is +X in the source: turn it to +Z, scale to metres, wheels on the ground
const M = [0, 0, S, 0, 0, S, 0, 0, -S, 0, 0, 0, 0, 1.46 * S, 0, 1];
for (const n of root.listNodes()) if (n.getMesh()) { n.setMatrix(M); clearNodeTransform(n); }
const R0 = doc.createNode('Root'), C = doc.createNode('Carroceria'); R0.addChild(C);
const wheelPrims = {Roda_DE: [], Roda_DD: [], Roda_TE: [], Roda_TD: []}, body = new Map();
const subset = (p, keep) => { // copy of a primitive with only the triangles where keep(centroid) is true
  const ix = p.getIndices().getArray(), pos = p.getAttribute('POSITION'), e = [0, 0, 0], tri = [];
  const c = i => { pos.getElement(i, e); return [...e]; };
  for (let t = 0; t < ix.length; t += 3) { const a = c(ix[t]), b = c(ix[t + 1]), d = c(ix[t + 2]); if (keep([(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3])) tri.push(ix[t], ix[t + 1], ix[t + 2]); }
  const q = p.clone(), map = new Map(); const ni = tri.map(i => { if (!map.has(i)) map.set(i, map.size); return map.get(i); });
  for (const s of q.listSemantics()) { const a = q.getAttribute(s), k = a.getElementSize(), out = new Float32Array(map.size * k), el = new Array(k);
    for (const [o, nidx] of map) { a.getElement(o, el); out.set(el, nidx * k); }
    q.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(out)); }
  q.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(ni))); return q; };
for (const n of root.listNodes()) { const m = n.getMesh(); if (!m || n === R0 || n === C) continue;
  for (const p of m.listPrimitives()) { const mat = p.getMaterial(), nm = mat ? mat.getName() : '';
    if (!p.getIndices()) { const k = p.getAttribute('POSITION').getCount(); p.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from({length: k}, (_, i) => i))); }
    if (nm === 'material' || nm === 'material_4') {          // an axle: front is the one at +Z now
      const pos = p.getAttribute('POSITION'), e = [0, 0, 0]; pos.getElement(0, e); const front = e[2] > 0;
      wheelPrims[front ? 'Roda_DE' : 'Roda_TE'].push(subset(p, c => c[0] > 0));
      wheelPrims[front ? 'Roda_DD' : 'Roda_TD'].push(subset(p, c => c[0] <= 0));
    } else (body.get(mat) || body.set(mat, []).get(mat)).push(p);
  } }
for (const m of root.listMaterials()) { const nm = m.getName(); if (nm === 'standard') m.setName('Pintura'); else if (nm === 'glass') m.setName('Vidro'); }
for (const k in wheelPrims) { const w = doc.createNode(k); R0.addChild(w); const me = doc.createMesh(k); for (const p of wheelPrims[k]) if (p.getIndices().getCount()) me.addPrimitive(p); w.addChild(doc.createNode(k + '_wheel').setMesh(me)); }
for (const [mat, ps] of body) { const g = new Map(); for (const p of ps) { const sig = p.listSemantics().sort().join(','); (g.get(sig) || g.set(sig, []).get(sig)).push(p); }
  for (const list of g.values()) { const j = list.length > 1 ? joinPrimitives(list) : list[0]; C.addChild(doc.createNode('Carroceria_' + (mat ? mat.getName() : 'x')).setMesh(doc.createMesh().addPrimitive(j))); } }
const old = root.listNodes().filter(n => n.getMesh() && !n.getParentNode?.()?.getName?.()?.match(/^(Carroceria|Roda_)/));
for (const s of root.listScenes()) for (const n of s.listChildren()) s.removeChild(n);
scene.addChild(R0);
for (const n of old) if (n !== R0) n.dispose();
await doc.transform(prune(), dedup());
const {json, resources} = await io.writeJSON(doc, {format: 0});
for (const b of json.buffers || []) { const r = resources[b.uri]; if (r) b.uri = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); }
for (const im of json.images || []) { const r = im.uri && resources[im.uri]; if (r) im.uri = 'data:' + (im.mimeType || 'image/png') + ';base64,' + Buffer.from(r).toString('base64'); }
fs.writeFileSync(new URL('./src/' + id + '.json', import.meta.url).pathname, JSON.stringify(json)); console.log('wrote', id);
