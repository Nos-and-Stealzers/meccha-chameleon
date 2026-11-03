'use strict';
/* Map wings. Every map grows by extra wings attached through a doorway cut into an existing outer wall.
   A wing is a rectangle that is split into rooms (seeded BSP, so every client builds the same layout). Every split gets
   at least one door, so the rooms form a connected tree, and a second door sometimes closes a loop. Each room is dressed
   by a role from the map's theme: furniture hugs the walls, a few pieces stand in the middle, and every role includes
   things a chameleon can hide under, on, behind or inside. Nothing here changes the original geometry except the single
   doorway; the editor's map edits keep matching because the original objects are not moved. */

const _hrng = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const WING_DOOR = { w: 2.0, h: 2.4 };

/** Split a wing rectangle into rooms and decide where the internal doors go. Pure data, no THREE. */
function wingLayout(w) {
  const [X0, Z0, X1, Z1] = w.rect, MIN = w.minRoom || 5.4, DW = WING_DOOR.w;
  for (let attempt = 0; attempt < 60; attempt++) {
    const rnd = _hrng((hashStr(w.id) ^ ((w.seed || 1) + attempt * 7919)) >>> 0);
    const leaves = [], splits = [], snap = (v) => Math.round(v * 2) / 2;
    const part = (r, depth) => {
      const W = r.x1 - r.x0, D = r.z1 - r.z0, canX = W >= MIN * 2, canZ = D >= MIN * 2;
      const area = W * D, must = area > (w.maxArea || 80);
      if ((!canX && !canZ) || (!must && depth >= 1 && rnd() < 0.16 + depth * 0.12)) { leaves.push(r); return [r]; }
      const axis = canX && canZ ? (W / D > 1.3 ? 'x' : D / W > 1.3 ? 'z' : (rnd() < 0.5 ? 'x' : 'z')) : canX ? 'x' : 'z';
      let A, B, line;
      if (axis === 'x') { line = Math.min(Math.max(snap(r.x0 + MIN + rnd() * (W - 2 * MIN)), r.x0 + MIN), r.x1 - MIN); A = { x0: r.x0, z0: r.z0, x1: line, z1: r.z1 }; B = { x0: line, z0: r.z0, x1: r.x1, z1: r.z1 }; }
      else { line = Math.min(Math.max(snap(r.z0 + MIN + rnd() * (D - 2 * MIN)), r.z0 + MIN), r.z1 - MIN); A = { x0: r.x0, z0: r.z0, x1: r.x1, z1: line }; B = { x0: r.x0, z0: line, x1: r.x1, z1: r.z1 }; }
      const la = part(A, depth + 1), lb = part(B, depth + 1);
      splits.push({ axis, line, a0: axis === 'x' ? r.z0 : r.x0, a1: axis === 'x' ? r.z1 : r.x1, A: la, B: lb });
      return la.concat(lb);
    };
    part({ x0: X0, z0: Z0, x1: X1, z1: Z1 }, 0);
    const doors = []; let ok = true;
    for (const sp of splits) {
      const pairs = [];
      for (const la of sp.A) for (const lb of sp.B) {
        let lo, hi;
        if (sp.axis === 'x') { if (la.x1 !== sp.line || lb.x0 !== sp.line) continue; lo = Math.max(la.z0, lb.z0); hi = Math.min(la.z1, lb.z1); }
        else { if (la.z1 !== sp.line || lb.z0 !== sp.line) continue; lo = Math.max(la.x0, lb.x0); hi = Math.min(la.x1, lb.x1); }
        lo += DW / 2 + 0.5; hi -= DW / 2 + 0.5;
        if (hi >= lo) pairs.push({ la, lb, lo, hi });
      }
      if (!pairs.length) { ok = false; break; }
      pairs.sort((p, q) => (q.hi - q.lo) - (p.hi - p.lo));
      const take = [pairs[Math.floor(rnd() * Math.min(2, pairs.length))]];
      if (pairs.length > 1 && rnd() < (w.loops ?? 0.4)) { const o = pairs[pairs.length - 1]; if (o !== take[0]) take.push(o); }
      for (const p of take) doors.push({ axis: sp.axis, line: sp.line, at: snap(p.lo + rnd() * (p.hi - p.lo)), w: DW, la: p.la, lb: p.lb, split: sp });
    }
    if (ok) return { leaves, splits, doors };
  }
  return null;
}

/** Cut a doorway through an existing wall so the wing is reachable. Pieces keep the wall's material. */
function cutOpening(axis, line, at, width, height) {
  const lo = at - width / 2, hi = at + width / 2, cut = [];
  for (const m of mapGroup.children) {
    const b = m.userData && m.userData.box; if (!b || !(m.geometry && m.geometry.type === 'BoxGeometry')) continue;
    const thin = axis === 'x' ? b.max.x - b.min.x : b.max.z - b.min.z;
    const mid = axis === 'x' ? (b.min.x + b.max.x) / 2 : (b.min.z + b.max.z) / 2;
    const a0 = axis === 'x' ? b.min.z : b.min.x, a1 = axis === 'x' ? b.max.z : b.max.x;
    if (thin > 0.8 || Math.abs(mid - line) > 0.45 || a1 <= lo || a0 >= hi || b.max.y < 1) continue;
    cut.push(m);
  }
  for (const m of cut) {
    const b = m.userData.box, mat = m.material, y0 = b.min.y, y1 = b.max.y;
    const a0 = axis === 'x' ? b.min.z : b.min.x, a1 = axis === 'x' ? b.max.z : b.max.x, thick = axis === 'x' ? b.max.x - b.min.x : b.max.z - b.min.z;
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, L = a1 - a0;
    mapGroup.remove(m); const ei = env.indexOf(m); if (ei >= 0) env.splice(ei, 1); const ci = colliders.indexOf(b); if (ci >= 0) colliders.splice(ci, 1);
    const piece = (p0, p1, yy, hh) => {
      const len = p1 - p0; if (len < 0.05 || hh < 0.05) return;
      const mm = mat.clone(); if (mat.map) { mm.map = mat.map.clone(); mm.map.needsUpdate = true; mm.map.repeat.x = mat.map.repeat.x * len / L; mm.map.updateMatrix(); }
      if (mat.normalMap) { mm.normalMap = mat.normalMap.clone(); mm.normalMap.needsUpdate = true; mm.normalMap.repeat.x = mat.normalMap.repeat.x * len / L; mm.normalMap.updateMatrix(); }
      if (axis === 'x') box(cx, (p0 + p1) / 2, thick, len, hh, mm, { y: yy }); else box((p0 + p1) / 2, cz, len, thick, hh, mm, { y: yy });
    };
    piece(a0, Math.min(lo, a1), y0, y1 - y0); piece(Math.max(hi, a0), a1, y0, y1 - y0);
    piece(Math.max(lo, a0), Math.min(hi, a1), y0 + height, y1 - y0 - height);
  }
  // pictures, door frames and other loose decor left hanging in the opening
  const stale = [];
  for (const m of env) {
    if (m.userData.box || (m.parent && m.parent.userData && m.parent.userData.box)) continue;
    const bb = new THREE.Box3().setFromObject(m);
    const inLine = axis === 'x' ? bb.max.x > line - 0.35 && bb.min.x < line + 0.35 : bb.max.z > line - 0.35 && bb.min.z < line + 0.35;
    const inSpan = axis === 'x' ? bb.max.z > lo - 0.1 && bb.min.z < hi + 0.1 : bb.max.x > lo - 0.1 && bb.min.x < hi + 0.1;
    if (inLine && inSpan && bb.min.y < height && bb.max.y - bb.min.y < 3 && bb.max.y - bb.min.y > 0.01) stale.push(m);
  }
  for (const m of stale) { let o = m; while (o.parent && o.parent !== mapGroup) o = o.parent; mapGroup.remove(o); o.traverse((c) => { const i = env.indexOf(c); if (i >= 0) env.splice(i, 1); }); }
  return cut.length;
}

/* ---------- furnishing ---------- */
function _removeProp(obj) {
  mapGroup.remove(obj);
  obj.traverse((c) => { const i = env.indexOf(c); if (i >= 0) env.splice(i, 1); });
  const b = obj.userData.box; if (b) { const i = colliders.indexOf(b); if (i >= 0) colliders.splice(i, 1); }
  const ph = physOf(obj);
  for (const t of ph.tops) { const i = tops.indexOf(t); if (i >= 0) tops.splice(i, 1); }
  for (const u of ph.unders) { const i = unders.indexOf(u); if (i >= 0) unders.splice(i, 1); }
  if (typeof _csList !== 'undefined') { const i = _csList.indexOf(obj); if (i >= 0) _csList.splice(i, 1); }
}
const _SIDE = ['n', 's', 'w', 'e'];
function _footprint(key, o) {
  const P = PROTO[key]; if (!P) return null;
  const s0 = P.box.getSize(new V3()), s = o.h ? o.h / s0.y : (PACK_SCALE[P.pack] || 1) * (o.s || 1);
  const side = o.ry === 'e' || o.ry === 'w';
  let w = (side ? s0.z : s0.x) * s, d = (side ? s0.x : s0.z) * s;
  if (typeof o.ry === 'number') { const m = Math.max(w, d); w = d = m; }
  return { w, d, h: s0.y * s };
}
class WingRoom {
  constructor(r, keep, doorPts = []) { this.r = r; this.occ = keep.slice(); this.count = 0; this.hides = 0; this.items = []; this.doorPts = doorPts; }
  /** Remember what was placed (real footprint) so blocked doorways can be cleared again. */
  track(p, x0, z0, x1, z1) { const wb = p && p.userData && p.userData.wb; this.items.push({ p, x0: wb ? wb.min.x : x0, z0: wb ? wb.min.z : z0, x1: wb ? wb.max.x : x1, z1: wb ? wb.max.z : z1 }); }
  /** Flood fill over a 0.3 m grid (bodies need 0.26 m clearance): every doorway must still reach every other doorway. */
  connected() {
    if (this.doorPts.length < 2) return true;
    const r = this.r, C = 0.3, R = 0.3, nx = Math.ceil((r.x1 - r.x0) / C), nz = Math.ceil((r.z1 - r.z0) / C);
    const blocked = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = r.x0 + (i + 0.5) * C, z = r.z0 + (j + 0.5) * C;
      if (x < r.x0 + R + 0.08 || x > r.x1 - R - 0.08 || z < r.z0 + R + 0.08 || z > r.z1 - R - 0.08) { blocked[i * nz + j] = 1; continue; }
      for (const it of this.items) if (x > it.x0 - R && x < it.x1 + R && z > it.z0 - R && z < it.z1 + R) { blocked[i * nz + j] = 1; break; }
    }
    const cell = ([x, z]) => { const i = Math.min(nx - 1, Math.max(0, Math.floor((x - r.x0) / C))), j = Math.min(nz - 1, Math.max(0, Math.floor((z - r.z0) / C))); return i * nz + j; };
    const start = cell(this.doorPts[0]); if (blocked[start]) return false;
    const seen = new Uint8Array(nx * nz), q = [start]; seen[start] = 1;
    while (q.length) { const u = q.pop(), i = Math.floor(u / nz), j = u % nz; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const k = a * nz + b; if (!seen[k] && !blocked[k]) { seen[k] = 1; q.push(k); } } }
    return this.doorPts.every((p) => seen[cell(p)]);
  }
  /** Walking waypoints along the real free paths between this room's doorways (every 0.6 m), so the nav graph always has a
      chain of nodes through the room even where furniture leaves only a narrow gap. */
  skeleton() {
    const out = [];
    if (this.doorPts.length < 2) return out;
    const r = this.r, C = 0.3, R = 0.3, nx = Math.ceil((r.x1 - r.x0) / C), nz = Math.ceil((r.z1 - r.z0) / C), blocked = new Uint8Array(nx * nz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = r.x0 + (i + 0.5) * C, z = r.z0 + (j + 0.5) * C;
      if (x < r.x0 + R + 0.08 || x > r.x1 - R - 0.08 || z < r.z0 + R + 0.08 || z > r.z1 - R - 0.08) { blocked[i * nz + j] = 1; continue; }
      for (const it of this.items) if (x > it.x0 - R && x < it.x1 + R && z > it.z0 - R && z < it.z1 + R) { blocked[i * nz + j] = 1; break; }
    }
    const cell = ([x, z]) => Math.min(nx - 1, Math.max(0, Math.floor((x - r.x0) / C))) * nz + Math.min(nz - 1, Math.max(0, Math.floor((z - r.z0) / C)));
    const start = cell(this.doorPts[0]); if (blocked[start]) return out;
    const prev = new Int32Array(nx * nz).fill(-2), q = [start]; prev[start] = -1;
    for (let h = 0; h < q.length; h++) { const u = q[h], i = Math.floor(u / nz), j = u % nz; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz) continue; const k = a * nz + b; if (prev[k] === -2 && !blocked[k]) { prev[k] = u; q.push(k); } } }
    for (const dp of this.doorPts.slice(1)) {
      let u = cell(dp), n = 0; if (prev[u] === -2) continue;
      while (u !== -1) { if (n++ % 2 === 0) out.push([r.x0 + (Math.floor(u / nz) + 0.5) * C, r.z0 + (u % nz + 0.5) * C]); u = prev[u]; }
    }
    return out;
  }
  /** Take furniture back out (newest first) until the doorways connect again. */
  clearPaths() {
    let removed = 0;
    while (!this.connected() && this.items.length) {
      let k = this.items.length - 1; while (k > 0 && !this.items[k].p) k--;
      const it = this.items.splice(k, 1)[0]; if (!it.p) break;
      _removeProp(it.p); removed++;
    }
    return removed;
  }
  free(x0, z0, x1, z1) { for (const o of this.occ) if (x0 < o[2] && x1 > o[0] && z0 < o[3] && z1 > o[1]) return false; return true; }
  mark(x0, z0, x1, z1, pad = 0.15, fixed = false) { this.occ.push([x0 - pad, z0 - pad, x1 + pad, z1 + pad]); if (fixed) (this.fixed || (this.fixed = [])).push([x0, z0, x1, z1]); }
  /** Furniture against a wall, front facing into the room. */
  wall(key, o = {}) {
    const fp = _footprint(key, { ...o, ry: 'n' }); if (!fp) return null;
    const r = this.r, M = 0.25;
    for (let t = 0; t < 14; t++) {
      const side = o.side || _SIDE[Math.floor(srand() * 4)];
      const ry = { n: 's', s: 'n', w: 'e', e: 'w' }[side];   // wall on the north side => faces south
      const f = _footprint(key, { ...o, ry }), horizontal = side === 'n' || side === 's';
      const span = horizontal ? r.x1 - r.x0 : r.z1 - r.z0, len = horizontal ? f.w : f.d;
      if (span < len + 1.6) continue;
      const along = (horizontal ? r.x0 : r.z0) + 0.8 + len / 2 + srand() * (span - len - 1.6);
      let x0, z0, x1, z1, px, pz;
      if (side === 'n') { px = along; pz = r.z0 + 0.14; z0 = pz; z1 = pz + f.d; x0 = along - f.w / 2; x1 = along + f.w / 2; }
      else if (side === 's') { px = along; pz = r.z1 - 0.14; z1 = pz; z0 = pz - f.d; x0 = along - f.w / 2; x1 = along + f.w / 2; }
      else if (side === 'w') { px = r.x0 + 0.14; pz = along; x0 = px; x1 = px + f.w; z0 = along - f.d / 2; z1 = along + f.d / 2; }
      else { px = r.x1 - 0.14; pz = along; x1 = px; x0 = px - f.w; z0 = along - f.d / 2; z1 = along + f.d / 2; }
      if (!this.free(x0 - M * 0.4, z0 - M * 0.4, x1 + M * 0.4, z1 + M * 0.4)) continue;
      const opts = { ...o, ry }; delete opts.side;
      if (side === 'n') opts.az = 'min'; else if (side === 's') opts.az = 'max'; else if (side === 'w') opts.ax = 'min'; else opts.ax = 'max';
      const p = prop(key, px, pz, opts); if (!p) return null;
      this.mark(x0, z0, x1, z1); this.track(p, x0, z0, x1, z1); this.count++; return p;
    }
    return null;
  }
  /** Free-standing piece at least `edge` metres from every wall. */
  mid(key, o = {}) {
    const edge = o.edge ?? 1.6, r = this.r;
    for (let t = 0; t < 16; t++) {
      const ry = o.ry ?? (srand() < 0.5 ? 's' : 'e'), f = _footprint(key, { ...o, ry }); if (!f) return null;
      const x = r.x0 + edge + f.w / 2 + srand() * Math.max(0, r.x1 - r.x0 - 2 * edge - f.w), z = r.z0 + edge + f.d / 2 + srand() * Math.max(0, r.z1 - r.z0 - 2 * edge - f.d);
      if (!this.free(x - f.w / 2, z - f.d / 2, x + f.w / 2, z + f.d / 2)) continue;
      const opts = { ...o, ry }; delete opts.edge;
      const p = prop(key, x, z, opts); if (!p) return null;
      this.mark(x - f.w / 2, z - f.d / 2, x + f.w / 2, z + f.d / 2, o.pad ?? 0.45); this.track(p, x - f.w / 2, z - f.d / 2, x + f.w / 2, z + f.d / 2); this.count++; return p;
    }
    return null;
  }
  /** A table (crawl-under spot) with chairs around it. */
  set(table, chair, o = {}) {
    const t = this.mid(table, { ...o, ry: 's', pad: 1.0, edge: 1.9 }); if (!t) return null;
    const wb = t.userData.wb, cx = (wb.min.x + wb.max.x) / 2, cz = (wb.min.z + wb.max.z) / 2;
    if (chair) for (const [dx, dz, ry] of [[0, -1, 's'], [0, 1, 'n'], [-1, 0, 'e'], [1, 0, 'w']]) { const ch = prop(chair, cx + dx * ((wb.max.x - wb.min.x) / 2 + 0.28), cz + dz * ((wb.max.z - wb.min.z) / 2 + 0.28), { ry, h: o.chairH }); if (ch) this.track(ch); }
    return t;
  }
}

function _fill(room, role, theme) {
  for (const [key, n, o] of role.wall || []) { const c = Array.isArray(n) ? n[0] + Math.floor(srand() * (n[1] - n[0] + 1)) : n; for (let i = 0; i < c; i++) room.wall(key, { ...(o || {}) }); }
  for (const [key, n, o] of role.mid || []) { const c = Array.isArray(n) ? n[0] + Math.floor(srand() * (n[1] - n[0] + 1)) : n; for (let i = 0; i < c; i++) room.mid(key, { ...(o || {}) }); }
  for (const [table, chair, n, o] of role.sets || []) { const c = Array.isArray(n) ? n[0] + Math.floor(srand() * (n[1] - n[0] + 1)) : n; for (let i = 0; i < c; i++) room.set(table, chair, { ...(o || {}) }); }
  if (role.after) role.after(room, theme);
}

/** Build one wing. Returns extra nav points (door centres). */
function buildWing(def, w, cfg, report) {
  const L = w.layout, theme = cfg.theme, [X0, Z0, X1, Z1] = w.rect, T = 0.2, H = MAP.wallH, DW = WING_DOOR.w, DH = WING_DOOR.h;
  const extra = [], rec = { id: w.id, rooms: L.leaves.length, entrance: null, cut: 0, props: 0 };
  setSeed(hashStr(def.id + '/' + w.id));
  const touchW = w.touch === 'w', line = touchW ? X0 : Z0;
  // 1. entrance: a free strip of the existing map next to the wing, away from the hunter pen
  const pen = (def.hunterSpawns || []).concat(def.gate ? [[def.gate.x, def.gate.z]] : []);
  const penNear = (x, z) => pen.some(([px, pz]) => Math.hypot(px - x, pz - z) < 5.5);
  const edge = L.leaves.filter((r) => (touchW ? r.x0 === X0 : r.z0 === Z0));
  let at = null, best = 1e9;
  for (const r of edge) {
    const lo = (touchW ? r.z0 : r.x0) + DW / 2 + 0.7, hi = (touchW ? r.z1 : r.x1) - DW / 2 - 0.7;
    for (let a = lo; a <= hi + 1e-6; a += 0.5) {
      const ix = touchW ? line - 1.0 : a, iz = touchW ? a : line - 1.0, ix2 = touchW ? line - 2.2 : a, iz2 = touchW ? a : line - 2.2;
      let free = true;
      for (const d of [-0.8, 0, 0.8]) { const qx = touchW ? ix : a + d, qz = touchW ? a + d : iz, qx2 = touchW ? ix2 : a + d, qz2 = touchW ? a + d : iz2; if (!freeAt(qx, qz, 0.3, 1.8) || !freeAt(qx2, qz2, 0.3, 1.8)) { free = false; break; } }
      if (!free || penNear(ix, iz)) continue;
      const score = w.at != null ? Math.abs(a - w.at) : Math.abs(a - ((touchW ? r.z0 + r.z1 : r.x0 + r.x1) / 2)) * 0.15 + srand();
      if (score < best) { best = score; at = a; }
    }
  }
  if (at == null) { rec.error = 'no free entrance'; report.push(rec); return extra; }
  rec.entrance = at; rec.cut = cutOpening(touchW ? 'x' : 'z', line, at, DW, DH);
  const entrance = touchW ? { axis: 'x', line, at, w: DW, skin: line + T / 2 + 0.02 } : { axis: 'z', line, at, w: DW, skin: line + T / 2 + 0.02 };
  extra.push(touchW ? [line - 1.1, at] : [at, line - 1.1], touchW ? [line + 1.1, at] : [at, line + 1.1]);

  // 2. floors, ceiling, outer walls, interior walls
  const wallKey = theme.wall || 'wallHall', ceilKey = theme.ceil, hasCeil = (MAP.ceilH || 99) < 8 && (ceilKey || theme.ceilColor);
  const wallMat = (key) => (len) => tm(key, len / 2, 1, 0.9);
  const order = theme.roles.slice();
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(srand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const rooms = L.leaves.map((r, i) => {
    const role = order[i % order.length];
    return { r, role, floor: spick(role.floor || theme.floor), wall: spick(role.wall_t || [wallKey]), i };
  });
  for (const rm of rooms) {
    const r = rm.r, ww = r.x1 - r.x0, dd = r.z1 - r.z0;
    floorPlane(r.x0, r.z0, r.x1, r.z1, tm(rm.floor, ww / (theme.floorScale || 2), dd / (theme.floorScale || 2), 0.8));
    if (hasCeil) { const c = plane((r.x0 + r.x1) / 2, MAP.ceilH, (r.z0 + r.z1) / 2, ww, dd, theme.ceilColor ? cm(theme.ceilColor, 1) : tm(ceilKey, ww / 2, dd / 2, 1), Math.PI / 2, 0); c.castShadow = false; }
  }
  const gaps = (axis, ln, a0, a1) => {
    const g = [];
    for (const d of L.doors) if (d.axis === axis && d.line === ln && d.at > a0 && d.at < a1) g.push([d.at - d.w / 2, d.at + d.w / 2]);
    if (entrance.axis === axis && Math.abs(entrance.skin - ln) < 1e-6 && entrance.at > a0 && entrance.at < a1) g.push([entrance.at - DW / 2, entrance.at + DW / 2]);
    return g.sort((p, q) => p[0] - q[0]);
  };
  const seg = (axis, ln, a0, a1, mat, t = T) => {
    const gs = gaps(axis, ln, a0, a1); let s = a0; const pieces = [];
    for (const [g0, g1] of gs) { pieces.push([s, g0]); s = g1; } pieces.push([s, a1]);
    const mk = (p0, p1, y, h) => { if (p1 - p0 < 0.02 || h < 0.02) return; const len = p1 - p0; if (axis === 'x') box(ln, (p0 + p1) / 2, t, len, h, mat(len), { y }); else box((p0 + p1) / 2, ln, len, t, h, mat(len), { y }); };
    for (const [p0, p1] of pieces) mk(p0, p1, 0, H);
    for (const [g0, g1] of gs) mk(g0, g1, DH, H - DH);
  };
  const outer = wallMat(theme.outer || wallKey);
  // three outer sides; the touching side is a second skin right behind the original wall (so the opening lines up)
  if (touchW) { seg('x', X0 + T / 2 + 0.02, Z0, Z1, outer); } else { seg('z', Z0 + T / 2 + 0.02, X0, X1, outer); }
  if (touchW) { seg('z', Z0 + T / 2, X0, X1, outer); seg('z', Z1 - T / 2, X0, X1, outer); seg('x', X1 - T / 2, Z0, Z1, outer); }
  else { seg('x', X0 + T / 2, Z0, Z1, outer); seg('x', X1 - T / 2, Z0, Z1, outer); seg('z', Z1 - T / 2, X0, X1, outer); }
  // the entrance gap in the skin must use the shifted line
  for (const sp of L.splits) { const rm = rooms.find((q) => q.r === sp.A[0]) || rooms[0]; seg(sp.axis, sp.line, sp.a0, sp.a1, wallMat(rm.wall || wallKey), 0.16); }
  // door-frame jambs
  const fm = cm(theme.frame || '#e9e2d3', 0.6);
  const allDoors = L.doors.concat([entrance]);
  for (const d of allDoors) {
    const x = d.axis === 'x' ? (d === entrance ? d.skin : d.line) : d.at, z = d.axis === 'x' ? d.at : (d === entrance ? d.skin : d.line);
    if (d.axis === 'x') { box(x, d.at - d.w / 2 - 0.04, 0.26, 0.08, DH, fm, { collide: false }); box(x, d.at + d.w / 2 + 0.04, 0.26, 0.08, DH, fm, { collide: false }); }
    else { box(d.at - d.w / 2 - 0.04, z, 0.08, 0.26, DH, fm, { collide: false }); box(d.at + d.w / 2 + 0.04, z, 0.08, 0.26, DH, fm, { collide: false }); }
    extra.push(d.axis === 'x' ? [d.line - 0.9, d.at] : [d.at, d.line - 0.9], d.axis === 'x' ? [d.line + 0.9, d.at] : [d.at, d.line + 0.9]);
  }
  // 3. dress every room
  const before = env.length;
  for (const rm of rooms) {
    const r = rm.r, keep = [];
    for (const d of allDoors) {
      const near = d.axis === 'x' ? d.line > r.x0 - 0.5 && d.line < r.x1 + 0.5 && d.at > r.z0 && d.at < r.z1 : d.line > r.z0 - 0.5 && d.line < r.z1 + 0.5 && d.at > r.x0 && d.at < r.x1;
      if (!near) continue;
      if (d.axis === 'x') keep.push([d.line - 1.7, d.at - d.w / 2 - 0.5, d.line + 1.7, d.at + d.w / 2 + 0.5]); else keep.push([d.at - d.w / 2 - 0.5, d.line - 1.7, d.at + d.w / 2 + 0.5, d.line + 1.7]);
    }
    const doorPts = [];
    for (const d of allDoors) {
      const near = d.axis === 'x' ? d.line > r.x0 - 0.5 && d.line < r.x1 + 0.5 && d.at > r.z0 && d.at < r.z1 : d.line > r.z0 - 0.5 && d.line < r.z1 + 0.5 && d.at > r.x0 && d.at < r.x1;
      if (!near) continue;
      const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
      if (d.axis === 'x') doorPts.push([d.line + (cx > d.line ? 0.8 : -0.8), d.at]); else doorPts.push([d.at, d.line + (cz > d.line ? 0.8 : -0.8)]);
    }
    const room = new WingRoom(r, keep, doorPts);
    _fill(room, rm.role, theme);
    for (const f of room.fixed || []) room.items.push({ p: null, x0: f[0], z0: f[1], x1: f[2], z1: f[3] });
    rec.cleared = (rec.cleared || 0) + room.clearPaths();
    const area = (r.x1 - r.x0) * (r.z1 - r.z0);
    if (hasCeil) glowPanel((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, 1.4, 0.7, theme.glow || 0xfffbe6);
    rm.room = room; rm.area = area;
  }
  // a few real lights: the biggest rooms only, to keep the shader cost flat
  if (MAP.ceilH < 8 && !theme.noLamps) for (const rm of rooms.slice().sort((a, b) => b.area - a.area).slice(0, Math.max(1, Math.round(rooms.length / 3)))) lamp((rm.r.x0 + rm.r.x1) / 2, (rm.r.z0 + rm.r.z1) / 2, theme.lamp || 0xfff0d0, 0.45, { dist: 12 });
  // dense walking grid (only where a body fits) so cluttered rooms stay connected for the AI
  for (const rm of rooms) for (const p of rm.room.skeleton()) if (freeAt(p[0], p[1], 0.28, 1.6)) extra.push([p[0], p[1], 1]);
  for (const rm of rooms) { const r = rm.r; for (let x = r.x0 + 0.7; x < r.x1 - 0.4; x += 1.5) for (let z = r.z0 + 0.7; z < r.z1 - 0.4; z += 1.5) if (freeAt(x, z, 0.3, 1.6)) extra.push([x, z, 1]); }
  rec.props = env.length - before; rec.roles = rooms.map((rm) => rm.role.name);
  report.push(rec);
  return extra;
}

/** Distance from (x, z) to the nearest nav node or straight lane of the finished graph. */
function _navClearance(x, z) {
  let best = 1e9;
  for (const n of NODES) {
    best = Math.min(best, Math.hypot(n.x - x, n.z - z));
    for (const e of n.edges) {
      if (e.x < n.x || (e.x === n.x && e.z < n.z)) continue;
      const dx = e.x - n.x, dz = e.z - n.z, L2 = dx * dx + dz * dz; if (L2 < 1e-6) continue;
      const t = Math.max(0, Math.min(1, ((x - n.x) * dx + (z - n.z) * dz) / L2));
      best = Math.min(best, Math.hypot(n.x + dx * t - x, n.z + dz * t - z));
    }
  }
  return best;
}

/** Scatter extra cover in the original rooms. Runs after the nav graph exists and only places a prop where it keeps
    0.75 m away from every lane, so the AI's routes are exactly as connected as before. Returns true if it placed any. */
function densifyCover(def, cfg) {
  if (!cfg.cover) return false;
  let total = 0;
  for (const zn of ZONES.filter((z) => !z.wing && !z.hunters)) {
    const area = (zn.x1 - zn.x0) * (zn.z1 - zn.z0), n = Math.min(cfg.cover.max || 6, Math.round(area / (cfg.cover.per || 40)));
    let placed = 0;
    for (let t = 0; t < n * 14 && placed < n; t++) {
      const key = spick(cfg.cover.keys), o = { ...(cfg.cover.opts && cfg.cover.opts[key] || {}) }, f = _footprint(key, { ...o, ry: 0 }); if (!f) continue;
      const half = Math.max(f.w, f.d) / 2, m = half + 0.6, x = zn.x0 + 0.5 + m + srand() * Math.max(0, zn.x1 - zn.x0 - 1 - 2 * m), z = zn.z0 + 0.5 + m + srand() * Math.max(0, zn.z1 - zn.z0 - 1 - 2 * m);
      if (!freeAt(x, z, m, 2.0) || _navClearance(x, z) < half + 0.75) continue;
      if (!prop(key, x, z, { ry: srand() * Math.PI * 2, ...o })) continue;
      placed++; total++;
    }
  }
  return total > 0;
}

function applyWings() {
  for (const [id, cfg] of Object.entries(ANNEX)) {
    const def = MAPS[id]; if (!def) continue;
    const b = { ...def.bounds };
    cfg.wings.forEach((w) => {
      w.layout = wingLayout(w); if (!w.layout) { console.warn('wing layout failed', id, w.id); return; }
      const [x0, z0, x1, z1] = w.rect; b.x0 = Math.min(b.x0, x0); b.z0 = Math.min(b.z0, z0); b.x1 = Math.max(b.x1, x1); b.z1 = Math.max(b.z1, z1);
      w.layout.leaves.forEach((r, i) => def.zones.push({ id: `${w.id}${i}`, name: `${w.label || cfg.label || 'Annex'} ${i + 1}`, x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, pts: gridPts(r.x0, r.z0, r.x1, r.z1, 3.0), wing: true }));
    });
    def.bounds = b; def.mapSet = 3;
    const orig = def.build;
    def.build = function () {
      const extra = orig.call(this) || [], report = [];
      for (const w of cfg.wings) if (w.layout) extra.push(...buildWing(def, w, cfg, report));
      MAP.wings = report;
      return extra;
    };
    def.afterNav = () => { setSeed(hashStr(id + '/cover')); return densifyCover(def, cfg); };
  }
}

/* =================== themes + wing placement =================== */
const _gum = ['#ff6fa8', '#ffd23f', '#6fd8a8', '#8c6bd6', '#ff8a4c', '#5bc0ff'];
const _rug = (room, key = 'rugLiving') => { const r = room.r, w = Math.min(4.2, r.x1 - r.x0 - 3), d = Math.min(3.2, r.z1 - r.z0 - 3); if (w > 1.5 && d > 1.5) { const p = plane((r.x0 + r.x1) / 2, 0.008, (r.z0 + r.z1) / 2, w, d, tm(key, 1, 1, 1), -Math.PI / 2, 0); p.castShadow = false; } };
const _pillars = (room, n = 2, mat = 'brWall') => { const r = room.r; for (let i = 0, got = 0; i < 12 && got < n; i++) { const x = r.x0 + 1.4 + srand() * (r.x1 - r.x0 - 2.8), z = r.z0 + 1.4 + srand() * (r.z1 - r.z0 - 2.8); if (!room.free(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) continue; box(x, z, 0.55, 0.55, MAP.wallH, tm(mat, 0.3, 1, 0.92)); room.mark(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0.5, true); got++; } };
const _paintings = (room, n = 4) => {
  const r = room.r, walls = [['n', r.z0 + 0.1], ['s', r.z1 - 0.1], ['w', r.x0 + 0.1], ['e', r.x1 - 0.1]];
  for (let i = 0; i < n; i++) {
    const [f, ln] = walls[Math.floor(srand() * 4)], horiz = f === 'n' || f === 's', face = { n: 's', s: 'n', w: 'e', e: 'w' }[f], span = horiz ? r.x1 - r.x0 : r.z1 - r.z0;
    const a = (horiz ? r.x0 : r.z0) + 1.2 + srand() * (span - 2.4), ww = sr(1.0, 1.8), hh = sr(0.8, 1.4);
    if (horiz) painting(a, ln, face, ww, hh, Math.floor(srand() * 12), 1.75); else painting(ln, a, face, ww, hh, Math.floor(srand() * 12), 1.75);
  }
};
const _pool = (room, y = 0.14, color = 0x6fa68a) => {
  const r = room.r, m = new THREE.MeshStandardMaterial({ map: TEX.water.clone(), color, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.8 });
  m.map.needsUpdate = true; m.map.repeat.set((r.x1 - r.x0) / 3, (r.z1 - r.z0) / 3); m.map.updateMatrix();
  const p = plane((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2, r.x1 - r.x0 - 1.2, r.z1 - r.z0 - 1.2, m, -Math.PI / 2, 0); p.castShadow = false; p.userData.liquid = true;
};
const _gumdrops = (room, n = 6) => { const r = room.r; for (let i = 0, got = 0; i < 20 && got < n; i++) { const rad = sr(0.35, 0.75), x = r.x0 + 1.3 + rad + srand() * (r.x1 - r.x0 - 2.6 - 2 * rad), z = r.z0 + 1.3 + rad + srand() * (r.z1 - r.z0 - 2.6 - 2 * rad); if (!room.free(x - rad, z - rad, x + rad, z + rad)) continue; sph(x, rad * 0.8, z, rad, cm(spick(_gum), 0.35), { collide: true, scale: [1, 0.85, 1] }); room.mark(x - rad, z - rad, x + rad, z + rad, 0.4, true); got++; } };

const ANNEX = {
  mansion: {
    label: 'Estate',
    cover: { per: 34, max: 5, keys: ['f:cardboardBoxClosed', 'f:pottedPlant', 'f:tableRound', 'f:bench', 'f:loungeChair', 'f:sideTable', 'f:desk', 'f:bookcaseClosed'], opts: { 'f:bookcaseClosed': { h: 1.6 } } },
    theme: {
      wall: 'wallHall', ceilColor: '#f6f1e7', floor: ['wood', 'parquet', 'carpet'], lamp: 0xffe2b8,
      roles: [
        { name: 'lounge', floor: ['parquet', 'carpet'], wall_t: ['wallLiving'], wall: [['f:loungeSofa', [1, 2]], ['f:bookcaseClosedDoors', [1, 2]], ['f:sideTable', 2], ['f:lampRoundFloor', 2], ['f:pottedPlant', [1, 2]], ['f:cabinetTelevisionDoors', 1]], mid: [['f:tableCoffeeGlass', 1, { edge: 1.8 }], ['f:loungeChair', [1, 2], { edge: 1.8 }]], after: (r) => _rug(r) },
        { name: 'guest bedroom', floor: ['carpet'], wall_t: ['wallBed'], wall: [['f:bedDouble', 1], ['f:cabinetBedDrawerTable', 2], ['f:bookcaseOpen', 1], ['f:coatRackStanding', 1], ['f:pottedPlant', 1], ['f:lampSquareFloor', 1]], mid: [['f:loungeChairRelax', 1, { edge: 2 }]], after: (r) => _rug(r, 'rugPink') },
        { name: 'dining hall', floor: ['wood'], wall_t: ['wallDining'], wall: [['f:kitchenCabinet', [1, 2]], ['f:bookcaseClosed', 1], ['f:pottedPlant', 2], ['f:coatRackStanding', 1]], sets: [['f:tableCloth', 'f:chairCushion', 1]] },
        { name: 'pantry kitchen', floor: ['checker'], wall_t: ['wallKitchen'], wall: [['f:kitchenCabinet', 3], ['f:kitchenSink', 1], ['f:kitchenStove', 1], ['f:kitchenFridgeLarge', 1]], mid: [['f:kitchenBar', 1, { edge: 1.9 }]], sets: [['f:tableRound', 'f:stoolBar', 1]] },
        { name: 'reading room', floor: ['woodDark'], wall_t: ['wallLibrary'], wall: [['f:bookcaseClosed', [3, 4]], ['f:desk', 1], ['f:deskCorner', 1], ['f:lampSquareFloor', 1]], mid: [['f:chairDesk', 1, { edge: 1.8 }], ['f:loungeChairRelax', 1, { edge: 1.8 }]] },
        { name: 'storage', floor: ['concrete'], wall_t: ['wallGarage'], wall: [['f:cardboardBoxClosed', [4, 7]], ['f:cardboardBoxOpen', 2], ['pir:crate', [2, 4], { h: 0.7 }], ['f:washer', 1], ['f:dryer', 1], ['f:trashcan', 1]], mid: [['f:cardboardBoxClosed', [2, 3], { edge: 1.5 }], ['pir:crate', 2, { edge: 1.5, h: 0.7 }]] },
        { name: 'playroom', floor: ['mats'], wall_t: ['wallPlay'], wall: [['arc:arcade-machine', [1, 2]], ['arc:claw-machine', 1], ['arc:pinball', 1], ['f:bear', 1], ['toy:vehicle-racer', 2, { s: 1.2 }], ['hol:present-a-cube', 2]], mid: [['arc:air-hockey', 1, { edge: 1.8 }]] },
        { name: 'conservatory', floor: ['terraTile'], wall_t: ['wallSun'], wall: [['nat:plant_bushLarge', [3, 5], { h: 1.3 }], ['f:pottedPlant', 2], ['f:loungeChairRelax', 1], ['nat:pot_large', 2, { h: 0.6 }]], mid: [['nat:tree_fat', 1, { h: 2.2, edge: 2 }], ['f:bench', 1, { edge: 1.8 }]] },
      ],
    },
    wings: [
      { id: 'me', rect: [44, 0, 66, 24], touch: 'w', at: 12, seed: 11, label: 'East Wing' },
      { id: 'ms', rect: [0, 24, 44, 40], touch: 'n', seed: 23, label: 'South Wing', minRoom: 5.6 },
    ],
  },
  backrooms: {
    label: 'Level',
    cover: { per: 46, max: 4, keys: ['f:cardboardBoxClosed', 'f:chairDesk', 'f:desk', 'f:bookcaseClosed', 'f:trashcan'], opts: { 'f:bookcaseClosed': { h: 1.6 } } },
    theme: {
      wall: 'brWall', ceil: 'brCeil', floor: ['brCarpet'], floorScale: 3, lamp: 0xfff3c4, glow: 0xfffbe2, frame: '#c9b65c',
      roles: [
        { name: 'office', floor: ['brCarpet'], wall: [['f:desk', [1, 2]], ['f:bookcaseClosed', [1, 2]], ['f:coatRackStanding', 1], ['f:cardboardBoxClosed', [1, 3]], ['f:trashcan', 1]], mid: [['f:chairDesk', [1, 2], { edge: 1.4 }]], sets: [['f:desk', 'f:chairDesk', 1]] },
        { name: 'cubicles', floor: ['brCarpet'], wall: [['f:chairDesk', 2], ['f:cardboardBoxClosed', 2]], mid: [['f:desk', [3, 4], { edge: 1.3 }], ['f:chairDesk', [2, 3], { edge: 1.3 }]] },
        { name: 'waiting room', floor: ['brCarpet'], wall: [['f:chairModernCushion', [3, 5]], ['f:sideTable', 1], ['f:trashcan', 1], ['arc:vending-machine', 1, { h: 1.9 }]], mid: [['f:loungeSofa', 1, { edge: 1.5 }]] },
        { name: 'empty hall', floor: ['brCarpet'], wall: [['f:lampSquareFloor', 1], ['f:chairRounded', 1]], after: (r) => _pillars(r, 3) },
        { name: 'storage', floor: ['brCarpet'], wall: [['f:cardboardBoxClosed', [4, 7]], ['f:cardboardBoxOpen', 2], ['pir:crate', 2, { h: 0.7 }]], mid: [['f:cardboardBoxClosed', 3, { edge: 1.3 }]] },
      ],
    },
    wings: [
      { id: 'bs', rect: [0, 28, 54, 46], touch: 'n', seed: 31, minRoom: 4.4, loops: 0.7, label: 'Level 2' },
      { id: 'be', rect: [54, 0, 72, 28], touch: 'w', seed: 41, minRoom: 4.4, loops: 0.7, label: 'Level 3' },
    ],
  },
  sewer: {
    label: 'Tunnels',
    cover: { per: 36, max: 5, keys: ['pir:barrel', 'pir:crate', 'surv:box-large', 'f:cardboardBoxClosed', 'surv:barrel'], opts: { 'pir:barrel': { h: 0.9 }, 'pir:crate': { h: 0.7 }, 'surv:box-large': { h: 0.8 }, 'surv:barrel': { h: 1.0 } } },
    theme: {
      wall: 'sewerWall', ceil: 'sewerWall', floor: ['sewerFloor', 'concrete'], floorScale: 3, lamp: 0xc8e0b0, glow: 0xdff5d0, frame: '#4a4440',
      roles: [
        { name: 'pump room', floor: ['sewerFloor'], wall: [['surv:workbench', 1, { h: 0.9 }], ['pir:barrel', [3, 5], { h: 0.9 }], ['surv:barrel', [2, 3], { h: 1.0 }], ['pir:crate-bottles', 2, { h: 0.8 }]], mid: [['surv:box-large', [2, 3], { h: 0.8, edge: 1.5 }], ['pir:crate', [2, 3], { h: 0.7, edge: 1.5 }]] },
        { name: 'drifter camp', floor: ['concrete'], wall: [['surv:tent', 1, { h: 1.4 }], ['surv:bedroll', [2, 3], { h: 0.25 }], ['surv:chest', 1, { h: 0.6 }], ['surv:barrel-open', 1, { h: 1.0 }]], mid: [['surv:campfire-pit', 1, { h: 0.3, edge: 2 }]] },
        { name: 'flooded vault', floor: ['concrete'], wall: [['pir:barrel', 2, { h: 0.9 }]], mid: [['surv:rock-a', [2, 3], { h: 0.9, edge: 1.6 }], ['pir:boat-row-small', 1, { h: 0.6, edge: 2 }]], after: (r) => _pool(r) },
        { name: 'storeroom', floor: ['sewerFloor'], wall: [['mkt:shelf-boxes', [2, 3], { h: 1.8 }], ['pir:crate', [2, 3], { h: 0.7 }], ['f:cardboardBoxClosed', [2, 4]]], mid: [['pir:barrel', 2, { h: 0.9, edge: 1.5 }]] },
        { name: 'valve hall', floor: ['concrete'], wall: [['pir:barrel', [2, 3], { h: 0.9 }], ['surv:workbench-grind', 1, { h: 1.1 }]], mid: [['surv:rock-b', 2, { h: 1.0, edge: 1.6 }], ['surv:box-large', 2, { h: 0.8, edge: 1.5 }]] },
      ],
    },
    wings: [
      { id: 'se', rect: [40, 0, 62, 36], touch: 'w', seed: 51, label: 'East Tunnels' },
      { id: 'ss', rect: [0, 36, 40, 52], touch: 'n', seed: 61, label: 'Lower Tunnels' },
    ],
  },
  sugar: {
    label: 'Candy',
    cover: { per: 70, max: 4, keys: ['food:barrel', 'nat:plant_bushLarge', 'food:cupcake', 'hol:present-a-cube', 'food:watermelon'], opts: { 'food:barrel': { h: 1.1 }, 'nat:plant_bushLarge': { h: 1.2 }, 'food:cupcake': { h: 1.1 }, 'hol:present-a-cube': { h: 1.0 }, 'food:watermelon': { h: 1.0 } } },
    theme: {
      wall: 'leaves', outer: 'leaves', floor: ['candyFloor'], floorScale: 3, frame: '#ff9cc6',
      roles: [
        { name: 'gumdrop garden', floor: ['mint', 'candyFloor'], wall_t: ['frostPink', 'mint'], wall: [['nat:plant_bushLarge', [3, 5], { h: 1.2 }], ['food:lollypop', [2, 3], { h: 2.2 }]], after: (r) => _gumdrops(r, 8) },
        { name: 'cake parlor', floor: ['picnic', 'candyFloor'], wall_t: ['frostBlue', 'wafer'], wall: [['food:cake-birthday', 2, { h: 1.4 }], ['food:cupcake', [2, 3], { h: 1.1 }], ['food:ice-cream', 2, { h: 1.8 }], ['food:donut-sprinkles', 2, { h: 0.9 }]], mid: [['food:sundae', 2, { h: 1.2, edge: 1.8 }], ['food:watermelon', 2, { h: 1, edge: 1.8 }]] },
        { name: 'sprinkle forest', floor: ['mint'], wall_t: ['leaves'], wall: [['nat:plant_bushLarge', [4, 6], { h: 1.1 }], ['nat:log_large', 2, { h: 0.8 }]], mid: [['nat:tree_default', [2, 3], { h: 3.4, edge: 1.5 }], ['nat:tree_fat', [1, 2], { h: 2.4, edge: 1.5 }]] },
        { name: 'toy workshop', floor: ['wafer', 'candyFloor'], wall_t: ['chocolate', 'frostChoc'], wall: [['hol:nutcracker', 2, { h: 1.8 }], ['hol:present-a-cube', [3, 4], { h: 1.0 }], ['toy:vehicle-suv', 2, { h: 0.9 }], ['hol:gingerbread-man', 2, { h: 1.3 }]], mid: [['toy:vehicle-monster-truck', 1, { h: 1.1, edge: 1.8 }], ['hol:train-locomotive', 1, { h: 0.9, edge: 1.8 }]] },
        { name: 'picnic hill', floor: ['picnic', 'mint'], wall_t: ['mint', 'frostMint'], wall: [['hol:bench', 2, { h: 0.9 }], ['surv:tent-canvas', 1, { h: 1.6, tint: '#ff9cc6' }], ['food:barrel', 3, { h: 1.1 }]], mid: [['food:pizza-box', 1, { h: 0.6, edge: 1.7 }], ['food:soda-can', 2, { h: 1.6, edge: 1.7 }]] },
      ],
    },
    wings: [
      { id: 'ue', rect: [54, 0, 74, 42], touch: 'w', seed: 71, minRoom: 5.8, label: 'Sweet Garden' },
      { id: 'us', rect: [0, 42, 54, 60], touch: 'n', seed: 81, minRoom: 5.8, label: 'Candy Orchard' },
    ],
  },
  gallery: {
    label: 'Gallery',
    cover: { per: 52, max: 3, keys: ['f:bench', 'nat:statue_block', 'f:pottedPlant', 'nat:statue_column'], opts: { 'nat:statue_block': { h: 0.9 }, 'nat:statue_column': { h: 1.8 } } },
    theme: {
      wall: 'galleryWall', ceilColor: '#f4f1ea', floor: ['terrazzo', 'marble', 'parquet'], floorScale: 3, lamp: 0xfff6e6, frame: '#f3f1ec',
      roles: [
        { name: 'hall of frames', floor: ['parquet', 'terrazzo'], wall_t: ['galleryWall'], wall: [['nat:statue_column', [1, 2], { h: 1.8 }], ['f:pottedPlant', 2]], mid: [['f:bench', 1, { edge: 1.8 }]], after: (r) => _paintings(r, 6) },
        { name: 'sculpture court', floor: ['marble'], wall_t: ['galleryWall', 'darkWall'], wall: [['nat:statue_column', 2, { h: 1.8 }], ['nat:statue_head', 1, { h: 1.6 }]], mid: [['nat:statue_block', [2, 3], { h: 0.9, edge: 1.7 }], ['nat:statue_obelisk', 1, { h: 1.9, edge: 1.7 }], ['nat:statue_ring', 1, { h: 1.6, edge: 1.7 }]] },
        { name: 'cafe', floor: ['terrazzo'], wall_t: ['modernWall'], wall: [['f:kitchenBar', 1], ['f:pottedPlant', 2], ['f:coatRackStanding', 1]], sets: [['f:tableRound', 'f:chairRounded', [2, 3]]] },
        { name: 'archive', floor: ['parquet'], wall_t: ['darkWall'], wall: [['f:bookcaseClosed', [3, 4]], ['f:cardboardBoxClosed', [3, 5]], ['f:desk', 1]], mid: [['f:cardboardBoxOpen', 2, { edge: 1.4 }]] },
        { name: 'modern wing', floor: ['marble'], wall_t: ['modernWall', 'neon'], wall: [['f:loungeDesignSofa', 1], ['f:loungeDesignChair', 2], ['f:lampRoundFloor', 2]], mid: [['f:tableCoffeeGlassSquare', 1, { edge: 1.8 }]], after: (r) => _paintings(r, 3) },
      ],
    },
    wings: [
      { id: 'ge', rect: [34, 0, 56, 34], touch: 'w', seed: 91, minRoom: 5.8, label: 'East Galleries' },
      { id: 'gs', rect: [0, 34, 34, 52], touch: 'n', seed: 101, minRoom: 5.8, label: 'South Galleries' },
    ],
  },
  market: {
    label: 'Mart',
    cover: { per: 40, max: 5, keys: ['mkt:shopping-cart', 'pir:crate', 'f:cardboardBoxClosed', 'mkt:display-fruit', 'mkt:shopping-basket'], opts: { 'pir:crate': { h: 0.8 } } },
    theme: {
      wall: 'martWall', ceilColor: '#eef2ee', floor: ['martTile'], floorScale: 3, lamp: 0xf2fff4, frame: '#dfe5df',
      roles: [
        { name: 'aisles', floor: ['martTile'], wall_t: ['martWall'], wall: [['mkt:shelf-end', [2, 3]], ['mkt:shopping-cart', [2, 3]], ['mkt:display-fruit', 1]], mid: [['mkt:shelf-boxes', [3, 5], { edge: 1.5, ry: 'e' }], ['mkt:shelf-bags', [2, 3], { edge: 1.5, ry: 'e' }]] },
        { name: 'cold storage', floor: ['martTile'], wall_t: ['freezeWall'], wall: [['mkt:freezers-standing', [3, 4]], ['mkt:freezer', [2, 3]]], mid: [['mkt:freezer', 2, { edge: 1.6 }]] },
        { name: 'produce', floor: ['martTile'], wall_t: ['martWall'], wall: [['mkt:display-fruit', [2, 3]], ['mkt:display-bread', [2, 3]], ['mkt:shopping-basket', [1, 2]]], mid: [['mkt:display-fruit', 2, { edge: 1.7 }], ['mkt:shopping-cart', 2, { edge: 1.7 }]] },
        { name: 'stockroom', floor: ['concrete'], wall_t: ['martWall'], wall: [['pir:crate', [3, 5], { h: 0.8 }], ['surv:box-large', [2, 4], { h: 0.8 }], ['mkt:shelf-boxes', [2, 3]], ['f:cardboardBoxClosed', [3, 5]]], mid: [['pir:crate', [2, 4], { h: 0.8, edge: 1.5 }], ['f:cardboardBoxClosed', 3, { edge: 1.4 }]] },
        { name: 'checkout', floor: ['martTile'], wall_t: ['martWall'], wall: [['mkt:cash-register', [2, 3]], ['mkt:bottle-return', 1], ['arc:vending-machine', 1, { h: 1.9 }]], mid: [['f:kitchenBar', [2, 3], { edge: 1.6 }]] },
      ],
    },
    wings: [
      { id: 'ke', rect: [44, 0, 66, 32], touch: 'w', seed: 111, minRoom: 5.6, label: 'Back of House' },
      { id: 'ks', rect: [0, 32, 44, 48], touch: 'n', seed: 121, minRoom: 5.6, label: 'Warehouse' },
    ],
  },
};
applyWings();
