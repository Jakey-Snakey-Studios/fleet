// Base fleet build: reads the source cars in fleet/src, writes the optimised cars Crumple Zone loads
// (crumple-zone/assets/cars), plus fleet/fleet.json. Usage: node build.mjs [car ids...]
import {Document, NodeIO} from '@gltf-transform/core';
import {ALL_EXTENSIONS, EXTMeshoptCompression, KHRMeshQuantization} from '@gltf-transform/extensions';
import {weld, simplify, prune, dedup, textureCompress, reorder, quantize} from '@gltf-transform/functions';
import {MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const SRC = process.env.SRC || new URL('./src', import.meta.url).pathname, OUT = process.env.OUT || new URL('../crumple-zone/assets/cars', import.meta.url).pathname;
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder});

// --- budgets (tuned for smooth crashes on iPad: deform walks every body vertex near a hit)
const BODY_MAX = 14000;      // all vertices except wheels
const PAINT_MAX = 6500;      // painted body panels keep the most detail: they are what dents
const WHEEL_MAX = 1400;      // per wheel
const EDGE = 0.20;           // low-poly bodies: split panel edges longer than this (metres) so dents are round, not faceted
const EDGE_VMAX = 6000;      // ...but never let a low-poly body grow past this
const TEX = 1024;
// cars whose paint is a separate shell laid over a textured body: simplifying either layer lets the body show through, so only their wheels are reduced
const LAYERED = new Set(['m_goblin']);
// paint shells that show creases when pushed too far
const PAINT_KEEP = {m_mmc: 1e9};

const PAINT = /^(Pintura|Carroceria|Kit|Secundaria|Pintura2)$/;     // painted panels (dent targets)
const BODYNODE = /^(Carroceria|Capo_malha|Tampa_malha|Porta_E_malha|Porta_D_malha|Porta_TE_malha|Porta_TD_malha)/;
const WHEELNODE = /^Roda_/;

async function load(f) {
  const j = JSON.parse(fs.readFileSync(f)); const res = {};
  for (const b of j.buffers || []) if (b.uri && b.uri.startsWith('data:')) res[b.uri] = Buffer.from(b.uri.split(',')[1], 'base64');
  for (const im of j.images || []) if (im.uri && im.uri.startsWith('data:')) res[im.uri] = Buffer.from(im.uri.split(',')[1], 'base64');
  return io.readJSON({json: j, resources: res});
}
// which top-level part a node belongs to (the game finds parts the same way)
function partOf(n) { let p = n; while (p) { const nm = p.getName(); if (WHEELNODE.test(nm)) return 'wheel'; if (BODYNODE.test(nm)) return 'body'; if (/^(Interior|Farol|Lanterna)/.test(nm)) return 'body'; p = p.getParentNode ? p.getParentNode() : null; } return 'body'; }

// ---- longest-edge split (shared midpoints, all attributes interpolated, so no cracks)
function splitEdges(doc, prim, maxLen, vmax) {
  const pos = prim.getAttribute('POSITION'); let idx = prim.getIndices();
  const sem = prim.listSemantics(), atts = sem.map(s => prim.getAttribute(s));
  const data = atts.map(a => { const n = a.getCount(), k = a.getElementSize(), arr = []; const e = new Array(k); for (let i = 0; i < n; i++) { a.getElement(i, e); arr.push(...e); } return {k, arr, norm: a.getNormalized(), ct: a.getComponentType()}; });
  let tri = idx ? Array.from(idx.getArray()) : [...Array(pos.getCount()).keys()];
  const P = data[sem.indexOf('POSITION')], L2 = maxLen * maxLen;
  const d2 = (a, b) => { const x = P.arr[a*3]-P.arr[b*3], y = P.arr[a*3+1]-P.arr[b*3+1], z = P.arr[a*3+2]-P.arr[b*3+2]; return x*x+y*y+z*z; };
  const mid = new Map(); let count = pos.getCount();
  const midpoint = (a, b) => { const key = a < b ? a * 1e7 + b : b * 1e7 + a; let m = mid.get(key); if (m !== undefined) return m;
    m = count++; for (let s = 0; s < data.length; s++) { const D = data[s], k = D.k; for (let c = 0; c < k; c++) D.arr.push((D.arr[a*k+c] + D.arr[b*k+c]) / 2);
      if (sem[s] === 'NORMAL') { const o = m*3, l = Math.hypot(D.arr[o], D.arr[o+1], D.arr[o+2]) || 1; D.arr[o] /= l; D.arr[o+1] /= l; D.arr[o+2] /= l; } }
    mid.set(key, m); return m; };
  for (let pass = 0; pass < 12 && count < vmax; pass++) {
    const nt = []; let changed = 0;
    for (let t = 0; t < tri.length; t += 3) {
      const v = [tri[t], tri[t+1], tri[t+2]], l = [d2(v[0], v[1]), d2(v[1], v[2]), d2(v[2], v[0])];
      let e = l.indexOf(Math.max(...l));
      if (l[e] <= L2 || count >= vmax) { nt.push(...v); continue; }
      const a = v[e], b = v[(e+1)%3], c = v[(e+2)%3], m = midpoint(a, b);
      nt.push(a, m, c, m, b, c); changed++;
    }
    tri = nt; if (!changed) break;
  }
  if (count === pos.getCount()) return 0;
  for (let s = 0; s < data.length; s++) { const D = data[s], src = atts[s];
    const A = doc.createAccessor().setType(src.getType()).setArray(new Float32Array(D.arr)).setBuffer(src.getBuffer());
    prim.setAttribute(sem[s], A); }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(count > 65535 ? new Uint32Array(tri) : new Uint16Array(tri)).setBuffer(pos.getBuffer()));
  return count - pos.getCount();
}

// ---- merge sibling primitives that share a material inside one wheel (Rgsdev wheels come in 6 pieces)
function mergeWheelPieces(doc) {
  const root = doc.getRoot(); let merged = 0;
  for (const n of root.listNodes()) {
    if (!WHEELNODE.test(n.getName()) || n.getParentNode?.() && WHEELNODE.test(n.getParentNode().getName())) continue;
    const kids = n.listChildren().filter(k => k.getMesh() && !k.listChildren().length); if (kids.length < 2) continue;
    const byMat = new Map();
    for (const k of kids) for (const p of k.getMesh().listPrimitives()) { const key = p.getMaterial(); (byMat.get(key) || byMat.set(key, []).get(key)).push([k, p]); }
    const keep = new Set();
    for (const [mat, list] of byMat) {
      if (list.length < 2) { keep.add(list[0][0]); continue; }
      const [k0, p0] = list[0]; keep.add(k0);
      const sem = p0.listSemantics().filter(s => list.every(([, p]) => p.getAttribute(s)));
      const arrs = sem.map(() => []), tri = []; let base = 0;
      for (const [k, p] of list) {
        const M = k.getMatrix(), M0 = k0.getMatrix(); // siblings: bring into k0's space (k0 frames are identity in these packs; fall back to plain copy)
        const same = M.every((x, i) => Math.abs(x - M0[i]) < 1e-6);
        sem.forEach((s, si) => { const a = p.getAttribute(s), e = new Array(a.getElementSize()); for (let i = 0; i < a.getCount(); i++) { a.getElement(i, e); arrs[si].push(...e); } });
        if (!same) throw new Error('wheel piece frames differ in ' + n.getName());
        const ix = p.getIndices(); const n2 = p.getAttribute('POSITION').getCount();
        if (ix) for (const i of ix.getArray()) tri.push(i + base); else for (let i = 0; i < n2; i++) tri.push(i + base);
        base += n2;
      }
      sem.forEach((s, si) => { const src = p0.getAttribute(s); p0.setAttribute(s, doc.createAccessor().setType(src.getType()).setArray(new Float32Array(arrs[si])).setBuffer(src.getBuffer())); });
      p0.setIndices(doc.createAccessor().setType('SCALAR').setArray(base > 65535 ? new Uint32Array(tri) : new Uint16Array(tri)).setBuffer(p0.getAttribute('POSITION').getBuffer()));
      for (const [k, p] of list.slice(1)) { k.getMesh().removePrimitive(p); merged++; }
    }
    for (const k of kids) if (!k.getMesh().listPrimitives().length) { k.getMesh().dispose(); k.dispose(); }
  }
  return merged;
}

const vcount = (prims) => prims.reduce((s, [, p]) => s + p.getAttribute('POSITION').getCount(), 0);

async function simplifyTo(doc, prims, target, err = 0.008) { if (process.env.NOSIMP) return;
  // shrink a group of primitives towards a vertex target; seams and open edges stay put
  for (let tries = 0; tries < 4; tries++) {
    const now = vcount(prims); if (now <= target * 1.05) return;
    const ratio = Math.max(.15, target / now);
    for (const [, p] of prims) {
      const n = p.getAttribute('POSITION').getCount(); if (n < 400) continue;
      const tmp = new Document(); // simplify() works per document; run it on this primitive only
      await simplifyPrim(doc, p, ratio, err);
    }
  }
}
async function simplifyPrim(doc, prim, ratio, err = 0.008) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices(); if (!idx) return;
  const P = new Float32Array(pos.getCount() * 3); { const e = [0, 0, 0]; for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, e); P.set(e, i * 3); } }
  const I = new Uint32Array(idx.getArray());
  const tgt = Math.floor(I.length * ratio / 3) * 3;
  // normals and UVs steer the simplifier so creases, panel lines and texture seams survive
  const nrm = prim.getAttribute('NORMAL'), uv = prim.getAttribute('TEXCOORD_0'), nv = pos.getCount();
  const A = new Float32Array(nv * 5), e = [0, 0, 0];
  for (let i = 0; i < nv; i++) { if (nrm) { nrm.getElement(i, e); A[i*5] = e[0]; A[i*5+1] = e[1]; A[i*5+2] = e[2]; } if (uv) { uv.getElement(i, e); A[i*5+3] = e[0]; A[i*5+4] = e[1]; } }
  let [out] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, A, 5, [1, 1, 1, 12, 12], null, tgt, err, []);
  let out2 = out;
  if (err >= 0.03 && out.length > tgt * 1.3) out2 = MeshoptSimplifier.simplifySloppy(I, P, 3, null, tgt, err)[0];   // wheels only: dense tyres with tiny seams
  if (out2.length >= I.length || !out2.length) return;
  out = out2;
  // drop vertices no longer referenced
  const remap = new Int32Array(pos.getCount()).fill(-1); let n = 0; for (const i of out) if (remap[i] < 0) remap[i] = n++;
  for (const s of prim.listSemantics()) { const a = prim.getAttribute(s), k = a.getElementSize(), src = new Array(k), dst = new Float32Array(n * k);
    for (let i = 0; i < a.getCount(); i++) if (remap[i] >= 0) { a.getElement(i, src); dst.set(src, remap[i] * k); }
    prim.setAttribute(s, doc.createAccessor().setType(a.getType()).setArray(dst).setBuffer(a.getBuffer())); }
  const ni = out.map(i => remap[i]);
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(n > 65535 ? Uint32Array.from(ni) : Uint16Array.from(ni)).setBuffer(pos.getBuffer()));
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(SRC).filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
const manifest = fs.existsSync(new URL('./fleet.json', import.meta.url).pathname) ? JSON.parse(fs.readFileSync(new URL('./fleet.json', import.meta.url).pathname)) : {};
for (const id of ids) {
  const doc = await load(path.join(SRC, id + '.json'));
  const root = doc.getRoot();
  const before = root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + p.getAttribute('POSITION').getCount(), 0), 0);
  const prims = []; for (const n of root.listNodes()) { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) prims.push([n, p]); }
  const merged = mergeWheelPieces(doc);
  const all = []; for (const n of root.listNodes()) { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) all.push([n, p]); }
  const wheels = all.filter(([n]) => partOf(n) === 'wheel'), body = all.filter(([n]) => partOf(n) === 'body' && !/Sombra/.test(n.getName()));
  const paint = body.filter(([, p]) => PAINT.test(p.getMaterial()?.getName() || '')), rest = body.filter(x => !paint.includes(x));
  let split = 0;
  if (vcount(body) < EDGE_VMAX) for (const [n, p] of paint) split += splitEdges(doc, p, EDGE, EDGE_VMAX);
  if (!LAYERED.has(id) && vcount(paint) > (PAINT_KEEP[id] || PAINT_MAX)) await simplifyTo(doc, paint, PAINT_KEEP[id] || PAINT_MAX);
  if (!LAYERED.has(id) && vcount(body) > BODY_MAX) await simplifyTo(doc, rest, Math.max(2500, BODY_MAX + (PAINT_KEEP[id] ? 4000 : 0) - vcount(paint)));
  const wn = new Map(); for (const [n, p] of wheels) { let w = n; while (w.getParentNode && w.getParentNode() && WHEELNODE.test(w.getParentNode().getName())) w = w.getParentNode(); (wn.get(w) || wn.set(w, []).get(w)).push([n, p]); }
  for (const list of wn.values()) if (vcount(list) > WHEEL_MAX) await simplifyTo(doc, list, WHEEL_MAX, 0.03);
  // textures: cap the size, keep webp
  await doc.transform(prune({keepAttributes: true, keepLeaves: true}), textureCompress({encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 82}));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({method: EXTMeshoptCompression.EncoderMethod.QUANTIZE});
  await doc.transform(reorder({encoder: MeshoptEncoder}), quantize({pattern: /^(POSITION|TEXCOORD_0|NORMAL)$/}));
  const after = root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + p.getAttribute('POSITION').getCount(), 0), 0);
  const draws = root.listMeshes().reduce((s, m) => s + m.listPrimitives().length, 0);
  // write as glTF JSON with one embedded buffer, like the game expects
  let out;
  try { out = await io.writeJSON(doc, {format: 0}); }
  catch (e) { // some imported meshes trip the meshopt writer: fall back to plain quantized buffers
    doc.getRoot().listExtensionsUsed().find(x => x.extensionName === 'EXT_meshopt_compression')?.dispose();
    out = await io.writeJSON(doc, {format: 0}); }
  const {json, resources} = out;
  for (const b of json.buffers || []) { const r = resources[b.uri]; if (r) b.uri = 'data:application/octet-stream;base64,' + Buffer.from(r).toString('base64'); }
  for (const im of json.images || []) { const r = im.uri && resources[im.uri]; if (r) { im.uri = 'data:' + (im.mimeType || 'image/webp') + ';base64,' + Buffer.from(r).toString('base64'); } }
  fs.writeFileSync(path.join(OUT, id + '.json'), JSON.stringify(json));
  manifest[id] = Object.assign(manifest[id] || {}, {verts: after, vertsSource: before, draws, wheelPiecesMerged: merged, panelSplits: split, bytes: fs.statSync(path.join(OUT, id + '.json')).size});
  console.log(id.padEnd(16), String(before).padStart(6), '->', String(after).padStart(6), 'verts ', draws, 'parts', merged ? `(${merged} wheel pieces merged)` : '', split ? `(+${split} panel verts)` : '');
}
fs.writeFileSync(new URL('./fleet.json', import.meta.url).pathname, JSON.stringify(manifest, null, 1));
