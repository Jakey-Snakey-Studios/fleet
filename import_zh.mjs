// Imports a Daniel Zhabotinsky low-poly car (.glb from Sketchfab) into the base fleet's source format:
// Y up, front toward +Z, left toward +X, wheels on the ground at y = 0, metres;
// Root > Carroceria > Carroceria_<material> (body merged by material) and Root > Roda_DE/DD/TE/TD (real wheels).
// Body paint becomes "Pintura", glass and light atlases become "Vidro", like the rest of the fleet.
// Usage: node import_zh.mjs in.glb id
import {NodeIO, Document} from '@gltf-transform/core';
import {ALL_EXTENSIONS} from '@gltf-transform/extensions';
import {flatten, clearNodeTransform, joinPrimitives, prune, dedup} from '@gltf-transform/functions';
import fs from 'fs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [inp, id] = process.argv.slice(2);
const doc = await io.read(inp);
const root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];
// remember which named part (Negotiator80_WheelStock_FL, ...) each mesh node sits under before flattening
const PART = new Map();
const walk = (n, part) => { const nm = n.getName(); const p = /Wheel\w*?_(FL|FR|RL|RR)$|Caliper/i.test(nm) || !part ? nm : part; if (n.getMesh()) PART.set(n, p); for (const c of n.listChildren()) walk(c, p); };
for (const s of root.listScenes()) for (const n of s.listChildren()) walk(n, '');
await doc.transform(flatten());
// bake every mesh node's world transform into its geometry
for (const n of root.listNodes()) {
  if (!n.getMesh()) continue;
  const m = n.getMesh();
  if (root.listNodes().filter(k => k.getMesh() === m).length > 1) n.setMesh(m.clone());
  if (n.getParentNode && n.getParentNode()) { /* flatten() left it under the scene already */ }
  clearNodeTransform(n);
}
const meshNodes = root.listNodes().filter(n => n.getMesh());
const WHEEL = /Wheel\w*?_(FL|FR|RL|RR)$/i, CALIPER = /Caliper\w*?_(FL|FR|RL|RR)$/i;
const bbox = (nodes) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], e = [0, 0, 0];
  for (const n of nodes) for (const p of n.getMesh().listPrimitives()) { const a = p.getAttribute('POSITION'); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], e[k]); mx[k] = Math.max(mx[k], e[k]); } } }
  return {mn, mx, c: mn.map((v, k) => (v + mx[k]) / 2)}; };
const wheels = {}; for (const n of meshNodes) { const m = (PART.get(n) || '').match(WHEEL); if (m) (wheels[m[1].toUpperCase()] = wheels[m[1].toUpperCase()] || []).push(n); }
if (Object.keys(wheels).length !== 4) throw new Error('expected 4 wheels, found ' + Object.keys(wheels).join(','));
const wc = {}; for (const k in wheels) wc[k] = bbox(wheels[k]).c;
const front = [0, 2].map(k => (wc.FL[k] + wc.FR[k]) / 2 - (wc.RL[k] + wc.RR[k]) / 2), left = [0, 2].map(k => wc.FL[k] - wc.FR[k]);
// turn about Y so the front points at +Z
const ang = Math.atan2(front[0], front[1]), ca = Math.cos(-ang), sa = Math.sin(-ang);
let R = [ca, 0, -sa, 0, 0, 1, 0, 0, sa, 0, ca, 0, 0, 0, 0, 1];
const lx = ca * left[0] + sa * left[1]; // left after turning
const mirror = lx < 0;   // the fleet puts the left side at +X
if (mirror) R = [-R[0], R[1], R[2], 0, -R[4], R[5], R[6], 0, -R[8], R[9], R[10], 0, 0, 0, 0, 1];
for (const n of meshNodes) { n.setMatrix(R); clearNodeTransform(n); }
if (mirror) for (const n of meshNodes) for (const p of n.getMesh().listPrimitives()) { // mirroring flips the winding
  const ix = p.getIndices(); if (!ix) continue; const a = ix.getArray().slice(); for (let i = 0; i < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; } ix.setArray(a); }
// scale to metres if needed (fleet wheels are 0.55 to 0.85 m tall), centre, wheels on the ground
let wb = bbox(Object.values(wheels).flat()); const wh = wb.mx[1] - wb.mn[1];
const s = wh > 0.4 && wh < 1.4 ? 1 : 0.65 / wh;
const body = meshNodes.filter(n => !WHEEL.test(PART.get(n) || '')), bb = bbox(body);
const T = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, -bb.c[0] * s, -wb.mn[1] * s, -bb.c[2] * s, 1];
for (const n of meshNodes) { n.setMatrix(T); clearNodeTransform(n); }
// materials
for (const m of root.listMaterials()) {
  const nm = m.getName();
  if (/(bodymat|\d\d_body)$/i.test(nm)) m.setName('Pintura');
  else if (/^UCB_Lights_and_Glass/i.test(nm)) m.setName('Vidro');
}
// new hierarchy
const R0 = doc.createNode('Root'), C = doc.createNode('Carroceria'); R0.addChild(C);
const RODA = {FL: 'Roda_DE', FR: 'Roda_DD', RL: 'Roda_TE', RR: 'Roda_TD'};
for (const k in wheels) { const w = doc.createNode(RODA[k]); R0.addChild(w);
  const ps = wheels[k].flatMap(n => n.getMesh().listPrimitives());
  const mesh = doc.createMesh(RODA[k]); for (const p of ps) mesh.addPrimitive(p);
  const wn = doc.createNode(RODA[k] + '_' + (ps[0].getMaterial()?.getName() || 'wheel')).setMesh(mesh); w.addChild(wn); }
const byMat = new Map();
for (const n of body) for (const p of n.getMesh().listPrimitives()) { const key = p.getMaterial(); (byMat.get(key) || byMat.set(key, []).get(key)).push(p); }
for (const [mat, ps] of byMat) {
  const groups = new Map(); for (const p of ps) { const sig = p.listSemantics().sort().join(',') + '|' + p.getMode(); (groups.get(sig) || groups.set(sig, []).get(sig)).push(p); }
  for (const g of groups.values()) {
    for (const p of g) if (!p.getIndices()) { const n = p.getAttribute('POSITION').getCount(); p.setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? Uint32Array.from({length: n}, (_, i) => i) : Uint16Array.from({length: n}, (_, i) => i))); }
    const joined = g.length > 1 ? joinPrimitives(g) : g[0];
    const mesh = doc.createMesh('Carroceria_' + (mat?.getName() || 'x')).addPrimitive(joined);
    C.addChild(doc.createNode('Carroceria_' + (mat?.getName() || 'x')).setMesh(mesh));
  }
}
for (const s of root.listScenes()) for (const n of s.listChildren()) s.removeChild(n);
scene.addChild(R0);
for (const n of meshNodes) { n.getMesh() && n.setMesh(null); n.dispose(); }
await doc.transform(prune(), dedup());
const {json, resources} = await io.writeJSON(doc, {format: 0});
for (const b of json.buffers || []) { const r = resources[b.uri]; if (r) b.uri = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); }
for (const im of json.images || []) { const r = im.uri && resources[im.uri]; if (r) im.uri = 'data:' + (im.mimeType || 'image/png') + ';base64,' + Buffer.from(r).toString('base64'); }
fs.writeFileSync(new URL('./src/' + id + '.json', import.meta.url).pathname, JSON.stringify(json));
const after = bbox([...C.listChildren()]);
console.log(id, 'L', (after.mx[2] - after.mn[2]).toFixed(2), 'W', (after.mx[0] - after.mn[0]).toFixed(2), 'H', after.mx[1].toFixed(2), 'wheel', (wh * s).toFixed(2), mirror ? 'mirrored' : '', 'scale', s.toFixed(3));
