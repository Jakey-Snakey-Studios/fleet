// Parked-car versions of fleet cars: one light mesh per car with the texture colours baked into the vertices
// and a paint mask, in the format Crumple Zone and Scrap Dome instance along the streets (assets/parked.json).
// Usage: node parked.mjs out.json id1 id2 ...
import {load} from './stats.mjs';
import {MeshoptSimplifier} from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
await MeshoptSimplifier.ready;
const [out, ...ids] = process.argv.slice(2);
const SRC = new URL('../crumple-zone/assets/cars/', import.meta.url).pathname;
const TRIS = 2600;
const PAINT = /^(Pintura|Carroceria|Kit|Secundaria|Pintura2)$/;
const res = {};
const mat4 = (m, x, y, z) => [m[0]*x + m[4]*y + m[8]*z + m[12], m[1]*x + m[5]*y + m[9]*z + m[13], m[2]*x + m[6]*y + m[10]*z + m[14]];
for (const id of ids) {
  const doc = await load(SRC + id + '.json');
  const texCache = new Map();
  const tex = async (t) => { if (!t) return null; if (texCache.has(t)) return texCache.get(t);
    const {data, info} = await sharp(Buffer.from(t.getImage())).resize(256, 256, {fit: 'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject: true});
    const r = {data, w: info.width, h: info.height}; texCache.set(t, r); return r; };
  const P = [], C = [], K = [], I = [];
  for (const n of doc.getRoot().listNodes()) {
    const m = n.getMesh(); if (!m) continue;
    let p = n, skip = false; while (p) { if (/Sombra/.test(p.getName())) skip = true; p = p.getParentNode ? p.getParentNode() : null; }
    if (skip) continue;
    const W = n.getWorldMatrix();
    for (const pr of m.listPrimitives()) {
      const mt = pr.getMaterial(), name = mt ? mt.getName() : '', bc = mt ? mt.getBaseColorFactor() : [1, 1, 1, 1];
      const info = mt && mt.getBaseColorTextureInfo(), T = await tex(mt && mt.getBaseColorTexture());
      const tt = info && info.getExtension && info.getExtension('KHR_texture_transform');
      const off = tt ? tt.getOffset() : [0, 0], sc = tt ? tt.getScale() : [1, 1];
      if (/Interior|Forro|Banco|Numberplate|badge/i.test(name)) continue;
      const glass = /Vidro|glass/i.test(name) || (mt && mt.getAlphaMode() === 'BLEND');
      const pos = pr.getAttribute('POSITION'), uv = pr.getAttribute('TEXCOORD_0'), base = P.length / 3, e = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, e); const [x, y, z] = mat4(W, e[0], e[1], e[2]); P.push(-x, y, -z);   // turned round like the game's cars
        let c = [bc[0], bc[1], bc[2]];
        if (T && uv) { uv.getElement(i, e); let u = e[0] * sc[0] + off[0], v = e[1] * sc[1] + off[1]; u -= Math.floor(u); v -= Math.floor(v);
          const px = Math.min(T.w - 1, Math.floor(u * T.w)), py = Math.min(T.h - 1, Math.floor(v * T.h)), o = (py * T.w + px) * 4;
          c = [c[0] * T.data[o] / 255, c[1] * T.data[o + 1] / 255, c[2] * T.data[o + 2] / 255]; }
        if (glass) c = [.012, .016, .02];
        if (/tire|pneu/i.test(name) && (!T || (c[0] + c[1] + c[2]) > .9)) c = [.02, .02, .02];
        const lin = x => x <= .0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - .055;   // store sRGB like the old file
        C.push(...(glass ? [.03, .035, .045] : c.map(lin))); K.push(PAINT.test(name) ? 1 : 0);
      }
      const ix = pr.getIndices(); if (ix) for (const i of ix.getArray()) I.push(i + base); else for (let i = 0; i < pos.getCount(); i++) I.push(i + base);
    }
  }
  // sit on the ground, centred
  let mnx = 1e9, mxx = -1e9, mny = 1e9, mnz = 1e9, mxz = -1e9;
  for (let i = 0; i < P.length; i += 3) { mnx = Math.min(mnx, P[i]); mxx = Math.max(mxx, P[i]); mny = Math.min(mny, P[i+1]); mnz = Math.min(mnz, P[i+2]); mxz = Math.max(mxz, P[i+2]); }
  for (let i = 0; i < P.length; i += 3) { P[i] -= (mnx + mxx) / 2; P[i+1] -= mny; P[i+2] -= (mnz + mxz) / 2; }
  const Pf = new Float32Array(P), attr = new Float32Array(K.length * 4);
  for (let i = 0; i < K.length; i++) { attr[i*4] = C[i*3]; attr[i*4+1] = C[i*3+1]; attr[i*4+2] = C[i*3+2]; attr[i*4+3] = K[i]; }
  let [s] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(I), Pf, 3, attr, 4, [2, 2, 2, 4], null, TRIS * 3, 0.05, []);
  if (s.length / 3 > TRIS * 1.3) s = MeshoptSimplifier.simplifySloppy(s, Pf, 3, null, TRIS * 3, 0.05)[0];
  // flat faces: every triangle gets its own three vertices and one colour
  const nt = s.length / 3, p = new Float32Array(nt * 9), c = new Uint8Array(nt * 9), k = new Uint8Array(nt * 3), ii = new Uint16Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = s[t*3], b = s[t*3+1], d = s[t*3+2];
    const col = [0, 1, 2].map(ch => (C[a*3+ch] + C[b*3+ch] + C[d*3+ch]) / 3), pk = (K[a] + K[b] + K[d]) >= 2 ? 1 : 0;
    [a, b, d].forEach((v, j) => { p.set([Pf[v*3], Pf[v*3+1], Pf[v*3+2]], (t*3+j)*3); c.set(col.map(x => Math.round(Math.min(1, x) * 255)), (t*3+j)*3); k[t*3+j] = pk; ii[t*3+j] = t*3+j; });
  }
  const b64 = a => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
  res[id] = {p: b64(p), c: b64(c), k: b64(k), i: b64(ii), L: (mxz - mnz).toFixed(2), W: (mxx - mnx).toFixed(2)};
  console.log(id, 'tris', nt, 'L', res[id].L, 'W', res[id].W);
}
fs.writeFileSync(out, JSON.stringify(res));
