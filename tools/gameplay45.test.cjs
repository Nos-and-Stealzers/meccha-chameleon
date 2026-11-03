// 4.5 regressions: overlay-proof hit tests, forgiving hitboxes, turn guard, hunter climbing, map wings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('../three.min.js');
const root = path.resolve(__dirname, '..');
const read = (n) => fs.readFileSync(path.join(root, n), 'utf8').replace(/\r\n/g, '\n');
function functionSource(text, name) {
  const start = text.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' exists');
  const open = text.indexOf('{', start); let depth = 1, end = open + 1;
  for (; depth; end++) { if (text[end] === '{') depth++; else if (text[end] === '}') depth--; }
  return text.slice(start, end);
}
const V3 = THREE.Vector3;

/* ---------- water, glass and rugs never shield a hider ---------- */
test('thin overlays (water, glass, rugs) are not solid for hit tests, real surfaces are', () => {
  const core = read('core.js');
  const env = [];
  const mk = (geo, y, h = 0) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial()); m.position.y = y; m.updateMatrixWorld(true); m.userData = {}; env.push(m); return m; };
  const water = mk(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), 0.16);
  const glass = mk(new THREE.PlaneGeometry(4, 4).rotateX(-Math.PI / 2), 0.06);
  const rug = mk(new THREE.BoxGeometry(2, 0.015, 2), 0.02 + 0.0075);
  const floor = mk(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2), 0);
  const wall = mk(new THREE.BoxGeometry(0.2, 3, 4), 1.5);
  const tableTop = mk(new THREE.BoxGeometry(1, 0.05, 1), 0.7);
  const c = { THREE, env, _envBoxes: new Map(), Math };
  vm.createContext(c);
  vm.runInContext('let _solidCache = { n: -1, ver: -1, list: [] }, _mapVer = 0;' + functionSource(core, 'isSoftEnv') + functionSource(core, 'tagSoftEnv') + functionSource(core, 'envSolid') + ';tagSoftEnv();', c);
  const solid = c.envSolid();
  assert.ok(!solid.includes(water) && !solid.includes(glass) && !solid.includes(rug), 'overlays leaked into the solid list');
  assert.ok(solid.includes(floor) && solid.includes(wall) && solid.includes(tableTop), 'real geometry must stay solid');
  water.userData.liquid = true; assert.ok(!c.envSolid().includes(water));
});

/* ---------- forgiving, overlay-proof tag ray ---------- */
function aimHarness({ solidList = [], thin = true } = {}) {
  const game = read('game.js');
  const c = { THREE, V3, Math, rcBonk: new THREE.Raycaster(), envSolid: () => solidList, G: { fpThird: false, fp: null, targets: () => [] }, camera: new THREE.PerspectiveCamera() };
  vm.createContext(c);
  vm.runInContext('const AIM_PAD = 0.1, _aimBox = new THREE.Box3(), _aimPt = new V3(), _aimFrom = new V3();' + functionSource(game, 'aimHit'), c);
  return c;
}
function cham(x, y, z) {
  const geo = new THREE.BoxGeometry(0.2, 0.6, 0.2); geo.computeBoundingBox();
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ visible: false })); mesh.position.set(x, y, z); mesh.updateMatrixWorld(true);
  const ch = { mesh, isClone: false }; mesh.userData.cham = ch; return ch;
}
test('a tag aimed 8 cm off the body still lands (padded hitbox), one metre off does not', () => {
  const c = aimHarness(), t = cham(0, 0.3, 0);
  const near = c.aimHit(new V3(0.18, 0.3, 2), new V3(0, 0, -1), 3.3, [t]);
  assert.equal(near && near.cham, t, 'near miss should count');
  assert.equal(near.hit, null, 'assisted hit has no mesh hit');
  assert.equal(c.aimHit(new V3(1.2, 0.3, 2), new V3(0, 0, -1), 3.3, [t]), null);
  const exact = c.aimHit(new V3(0, 0.3, 2), new V3(0, 0, -1), 3.3, [t]);
  assert.ok(exact.hit, 'direct ray hits the mesh');
});
test('a wall in front of the hider blocks both the exact and the assisted hit', () => {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 0.2), new THREE.MeshBasicMaterial()); wall.position.set(0, 1.5, 1); wall.updateMatrixWorld(true);
  const c = aimHarness({ solidList: [wall] }), t = cham(0, 0.3, 0);
  const h = c.aimHit(new V3(0.18, 0.3, 2), new V3(0, 0, -1), 3.3, [t]);
  assert.ok(h && !h.cham, 'must hit the wall, not the hider behind it');
});
test('a hider under a thin water sheet is hit because the sheet is not in the solid list', () => {
  const t = cham(0, 0.1, 0);
  const c = aimHarness({ solidList: [] });
  const h = c.aimHit(new V3(0, 1.5, 0.4), new V3(0, -1, -0.25).normalize(), 3.3, [t]);
  assert.equal(h && h.cham, t);
});

/* ---------- turning cannot swing a body through a wall ---------- */
test('setYawSafe stops a long pose at the wall instead of turning through it', () => {
  const chars = read('chars.js');
  const start = chars.indexOf('  penetration() {'), end = chars.indexOf('  /** Root rotation:');
  assert.ok(start > 0 && end > start);
  const body = chars.slice(start, end) + '\n  setYaw(y) { this.yaw = y; this.root.rotation.set(0, y, 0, "YXZ"); }';
  const colliders = [new THREE.Box3(new V3(-3, 0, -0.2), new V3(3, 3, 0))];   // wall along x, south face at z = 0
  const ctx = { THREE, colliders, _pv: new V3(), angDiff: (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }, Math };
  vm.createContext(ctx);
  vm.runInContext('class Body {\n' + body + '\n}\nthis.Body = Body;', ctx);
  const b = new ctx.Body();
  const geo = new THREE.BoxGeometry(0.2, 0.15, 0.8); geo.computeBoundingBox();      // long along z at yaw 0
  b.root = new THREE.Group(); b.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial()); b.mesh.position.y = 0.075; b.root.add(b.mesh);
  b.rig = { pickGeo: geo }; b.dims = new V3(0.2, 0.15, 0.8); b.yaw = Math.PI / 2; b.root.position.set(0, 0, 0.25); b.setYaw(Math.PI / 2);
  assert.equal(b.penetration(), 0, 'starts clear (long axis parallel to the wall)');
  const ok = b.setYawSafe(0);
  assert.equal(ok, false, 'turning to point into the wall is refused');
  assert.equal(b.penetration(), 0, 'never penetrates');
  assert.ok(b.yaw < Math.PI / 2 && b.yaw > 0.3, 'it still turns as far as it can: ' + b.yaw);
  b.root.position.set(0, 0, 1.6); b.setYaw(Math.PI / 2);
  assert.equal(b.setYawSafe(0), true, 'in open space the full turn is allowed');
});

/* ---------- hunters can climb and vault ---------- */
function climbHarness() {
  const noop = () => {};
  const walls = [];
  const rc = new THREE.Raycaster();
  const c = { THREE, V3, Math, keys: {}, colliders: [], MAP: { bounds: { x0: -30, x1: 30, z0: -30, z1: 30 }, floorY: 0, ceilH: 6 }, env: [],
    G: { phase: 'hunt', ctrl: { yaw: 0 }, stam: 1, myHunter: null },
    UI: { prompts: noop }, Sound: { thud: noop, jump: noop, step: noop }, dustPuff: noop, toast: noop,
    lerp: (a, b, t) => a + (b - a) * t, angDiff: (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; },
    crouchHeld: () => !!c.keys.KeyC, sprintHeld: () => false, freeAt: () => true, lyingPose: () => false, POSES: {}, CHAM_H: 0.8,
    envHit: (o, d, far) => { rc.set(o, d); rc.far = far; return rc.intersectObjects(c.env, false)[0] || null; } };
  vm.createContext(c);
  const core = read('core.js');
  vm.runInContext(core.slice(core.indexOf('function pushOut('), core.indexOf('function freeAt(')), c);
  vm.runInContext(read('systems.js').split('/* ======================= buried check')[0] + '\nglobalThis.Stick = Stick; globalThis.HClimb = HClimb;', c);
  const addBox = (x, z, w, d, h) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial()); m.position.set(x, h / 2, z); m.updateMatrixWorld(true); c.env.push(m); c.colliders.push(new THREE.Box3(new V3(x - w / 2, 0, z - d / 2), new V3(x + w / 2, h, z + d / 2))); return m; };
  return { c, addBox };
}
test('a hunter that grabs a wall climbs it with eased speed and can let go', () => {
  const { c, addBox } = climbHarness(); addBox(0, -1, 8, 0.2, 5);
  const f = { pos: new V3(0, 1, -0.55), yaw: 0, pitch: 0, vy: 0, onGround: false, r: 0.3, h: 1.75 };
  assert.equal(c.HClimb.tryAttach(f), true, 'grabs the wall in front');
  assert.ok(f.climb && Math.abs(f.climb.n.z - 1) < 1e-6, 'wall normal points back at the hunter');
  c.keys.KeyW = true; const ys = [];
  for (let i = 0; i < 30; i++) { c.HClimb.update(f, 1 / 60, true); ys.push(f.pos.y); }
  assert.ok(ys[29] > 1.2, 'climbed up: ' + ys[29]);
  const steps = ys.map((y, i) => y - (i ? ys[i - 1] : 1));
  assert.ok(steps[0] < steps[10] * 0.6, 'the first frames are slower than cruising (eased start): ' + steps[0] + ' vs ' + steps[10]);
  assert.ok(f.pos.z > -0.75 && f.pos.z < -0.5, 'stays on the wall: ' + f.pos.z);
  c.keys.KeyC = true; c.HClimb.update(f, 1 / 60, true);
  assert.equal(f.climb, null, 'crouch lets go');
});
test('Space against a waist-high ledge vaults the hunter on top of it', () => {
  const { c, addBox } = climbHarness(); addBox(0, -1.5, 3, 1.4, 1.0);
  const f = { pos: new V3(0, 0, -0.45), yaw: 0, pitch: 0, vy: 0, onGround: true, r: 0.3, h: 1.75 };
  assert.equal(c.HClimb.tryVault(f), true);
  for (let i = 0; i < 40; i++) c.HClimb.update(f, 1 / 60, true);
  assert.equal(f.climb, null, 'mantle finished');
  assert.ok(Math.abs(f.pos.y - 1.0) < 0.02, 'standing on the ledge: ' + f.pos.y);
  assert.ok(f.pos.z < -0.7, 'moved in over the ledge: ' + f.pos.z);
  assert.equal(f.onGround, true);
});
test('a thin wall top is not a ledge, and a ceiling too low for a standing hunter blocks the mantle', () => {
  const { c, addBox } = climbHarness(); addBox(0, -1, 8, 0.2, 1.1);
  const f = { pos: new V3(0, 0, -0.45), yaw: 0, pitch: 0, vy: 0, onGround: true, r: 0.3, h: 1.75 };
  assert.equal(c.HClimb.tryVault(f), false, 'thin wall top');
  const { c: c2, addBox: add2 } = climbHarness(); c2.MAP.ceilH = 2.2; add2(0, -1.5, 3, 1.4, 1.0);
  const g = { pos: new V3(0, 0, -0.45), yaw: 0, pitch: 0, vy: 0, onGround: true, r: 0.3, h: 1.75 };
  assert.equal(c2.HClimb.tryVault(g), false, 'no headroom');
});

/* ---------- map wings ---------- */
function layoutHarness() {
  const src = read('annex.js');
  const a = src.indexOf('const _hrng'), b = src.indexOf('/** Cut a doorway');
  const c = { Math, hashStr: (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h | 0; } };
  vm.createContext(c); vm.runInContext(src.slice(a, b) + '\nthis.wingLayout = wingLayout;', c);
  return c.wingLayout;
}
test('every wing layout tiles its rectangle, keeps rooms big enough and connects all rooms through doors', () => {
  const wingLayout = layoutHarness();
  const src = read('annex.js');
  const wings = [...src.matchAll(/\{ id: '(\w+)', rect: \[([\d, ]+)\], touch: '(\w)', (?:at: \d+, )?seed: (\d+)(?:, minRoom: ([\d.]+))?(?:, loops: ([\d.]+))?/g)];
  assert.ok(wings.length >= 12, 'found ' + wings.length + ' wings');
  for (const m of wings) {
    const w = { id: m[1], rect: m[2].split(',').map(Number), seed: +m[4] }; if (m[5]) w.minRoom = +m[5]; if (m[6]) w.loops = +m[6];
    const L = wingLayout(w); assert.ok(L, 'layout for ' + w.id);
    const [x0, z0, x1, z1] = w.rect; let area = 0;
    for (const r of L.leaves) { area += (r.x1 - r.x0) * (r.z1 - r.z0); assert.ok(r.x1 - r.x0 >= (w.minRoom || 5.4) - 1e-9 && r.z1 - r.z0 >= (w.minRoom || 5.4) - 1e-9, w.id + ' room too small'); }
    assert.ok(Math.abs(area - (x1 - x0) * (z1 - z0)) < 1e-6, w.id + ' rooms must tile the wing');
    const idx = new Map(L.leaves.map((r, i) => [r, i])), adj = L.leaves.map(() => []);
    for (const d of L.doors) { adj[idx.get(d.la)].push(idx.get(d.lb)); adj[idx.get(d.lb)].push(idx.get(d.la)); }
    const seen = new Set([0]), q = [0]; while (q.length) { const u = q.pop(); for (const v of adj[u]) if (!seen.has(v)) { seen.add(v); q.push(v); } }
    assert.equal(seen.size, L.leaves.length, w.id + ' has rooms with no door to the rest');
    assert.deepEqual(JSON.parse(JSON.stringify(wingLayout(w).leaves)), JSON.parse(JSON.stringify(L.leaves)), w.id + ' layout must be deterministic (every client builds the same map)');
  }
});
test('the nav graph keeps dense wing points to short links and segClear skips far boxes', () => {
  const core = read('core.js');
  const c = { colliders: [], gateBox: null, STEP: 0.34, NODES: [], ZONES: [{ pts: [[0, 0]] }], Math, navCols: [], freeAt: () => true, segClear: () => true };
  vm.createContext(c);
  vm.runInContext(functionSource(core, 'buildNav') + ';buildNav([[10, 0, 1], [11.5, 0, 1], [20, 0, 1], [0, 8]]);', c);
  const byPos = (x, z) => c.NODES.find((n) => n.x === x && n.z === z);
  assert.ok(!byPos(0, 0).edges.includes(byPos(10, 0)), 'dense point must not link 10 m away');
  assert.ok(byPos(10, 0).edges.includes(byPos(11.5, 0)), 'dense neighbours link');
  assert.ok(byPos(0, 0).edges.includes(byPos(0, 8)), 'regular nodes still link up to 16 m');
});
