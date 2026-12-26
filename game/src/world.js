// world.js — the geography of Starlight Vale: terrain height, the golden
// route, landmarks, and where trees, rocks, shards and people stand.

export const WORLD = 420;            // the vale is WORLD x WORLD metres
export const WATER_Y = 0.55;         // Lake Miren's surface height

// Deterministic seeded random so the vale is the same on every visit.
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const dist2 = (x1, z1, x2, z2) => (x1 - x2) ** 2 + (z1 - z2) ** 2;

// Named places. x east, z south; the town sits near the middle-west.
export const LANDMARKS = [
  { id: "town",       name: "Ember Town",       x: -70,  z: 30,  icon: "⌂" },
  { id: "windmill",   name: "Windmill Hill",    x: -128, z: -78, icon: "✿" },
  { id: "lighthouse", name: "Lighthouse Point", x: 148,  z: -128, icon: "▲" },
  { id: "lake",       name: "Lake Miren",       x: 96,   z: 78,  icon: "≈" },
  { id: "observatory",name: "Star Observatory", x: 34,   z: -148, icon: "★" },
  { id: "grove",      name: "Crystal Grove",    x: -152, z: 108, icon: "◆" },
  { id: "farm",       name: "Sunfield Farm",    x: 8,    z: 128, icon: "☀" },
  { id: "circle",     name: "Stone Circle",     x: -18,  z: -64, icon: "◎" },
];
export const landmark = (id) => LANDMARKS.find((l) => l.id === id);

// The golden route: one road that loops the whole vale through every landmark.
export const ROAD = [
  [-70, 30], [-96, -18], [-128, -78], [-84, -118], [-18, -64], [34, -148],
  [96, -140], [148, -128], [138, -52], [96, 78], [52, 112], [8, 128],
  [-52, 122], [-118, 116], [-152, 108], [-128, 62], [-70, 30],
];

function distToRoad(x, z) {
  let best = 1e9;
  for (let i = 0; i < ROAD.length - 1; i++) {
    const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1];
    const dx = bx - ax, dz = bz - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, dist2(x, z, ax + dx * t, az + dz * t));
  }
  return Math.sqrt(best);
}

// Terrain height. Rolling hills, a lake basin in the south-east, a rim of
// mountains at the edge, and flattened pads under the town and landmarks.
export function groundHeight(x, z) {
  let h = 3.2
    + 2.6 * Math.sin(x * 0.021 + 1.7) * Math.cos(z * 0.017 - 0.6)
    + 1.7 * Math.sin(x * 0.045 - z * 0.031)
    + 0.8 * Math.sin(x * 0.11 + z * 0.09);
  h = Math.max(h, 1.25);               // only the lake basin dips to water
  // Lake Miren basin
  const lakeD = Math.sqrt(dist2(x, z, 96, 78));
  h = h * smooth(26, 62, lakeD) - 2.4 * (1 - smooth(20, 58, lakeD));
  // Lighthouse point rises above the shore
  const lhD = Math.sqrt(dist2(x, z, 148, -128));
  h += 7.5 * (1 - smooth(8, 52, lhD));
  // Windmill hill and observatory rise
  h += 5.5 * (1 - smooth(6, 46, Math.sqrt(dist2(x, z, -128, -78))));
  h += 6.5 * (1 - smooth(6, 50, Math.sqrt(dist2(x, z, 34, -148))));
  // Mountain rim keeps the player inside the vale
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += 26 * smooth(178, 208, edge) ** 2;
  // Flatten near the road so driving feels like a road, not a rollercoaster
  const rd = distToRoad(x, z);
  if (rd < 14) {
    const roadH = 3.4 + 1.1 * Math.sin(x * 0.02) * Math.cos(z * 0.016)
      + 5.0 * (1 - smooth(8, 52, lhD)) + 3.6 * (1 - smooth(6, 46, Math.sqrt(dist2(x, z, -128, -78))))
      + 4.2 * (1 - smooth(6, 50, Math.sqrt(dist2(x, z, 34, -148))));
    h = h * smooth(3.5, 14, rd) + roadH * (1 - smooth(3.5, 14, rd));
  }
  // Town pad
  const townD = Math.sqrt(dist2(x, z, -70, 30));
  h = h * smooth(16, 34, townD) + 3.6 * (1 - smooth(16, 34, townD));
  return h;
}

const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t];
// Cheap value noise from layered sines, for meadow patchiness.
const patch = (x, z) => 0.5 + 0.28 * Math.sin(x * 0.045 + 2.1) * Math.cos(z * 0.038 - 1.2)
  + 0.22 * Math.sin(x * 0.013 - z * 0.017 + 4.0);

export function terrainColor(x, z, h) {
  const rd = distToRoad(x, z);
  const p = patch(x, z);
  if (h < WATER_Y + 0.12) return mix3([0.62, 0.55, 0.4], [0.8, 0.7, 0.5], p); // wet sand
  if (h < WATER_Y + 0.75) return mix3([0.82, 0.72, 0.5], [0.7, 0.66, 0.42], p); // dry shore
  if (rd < 2.7) {                                                // golden road
    const worn = 0.94 + 0.1 * Math.sin(x * 0.9 + z * 0.7) * Math.sin(x * 0.23);
    const centre = rd < 0.9 ? 1.07 : 1.0;
    return [0.97 * worn * centre, 0.78 * worn * centre, 0.42 * worn];
  }
  if (rd < 4.0) return mix3([0.5, 0.52, 0.28], [0.36, 0.5, 0.26], (rd - 2.7) / 1.3);
  if (h > 17) {                                                  // rock strata + snow
    const band = 0.92 + 0.13 * Math.sin(h * 1.35 + x * 0.05);
    const rock = [0.56 * band, 0.57 * band, 0.63 * band];
    return mix3(rock, [0.93, 0.95, 0.99], smooth(21, 27, h));
  }
  if (h > 11) return mix3([0.42, 0.54, 0.36], [0.55, 0.6, 0.42], p); // high pasture
  const townD = Math.sqrt(dist2(x, z, -70, 30));
  if (townD < 17) {                                              // plaza cobbles
    const cob = (Math.floor(x * 0.9) + Math.floor(z * 0.9)) % 2 === 0;
    return cob ? [0.74, 0.66, 0.53] : [0.68, 0.6, 0.48];
  }
  const farmD = Math.sqrt(dist2(x, z, 8, 128));
  if (farmD < 30) {                                              // crop stripes
    const stripe = Math.floor((x + 200) / 6) % 2 === 0;
    const base = stripe ? [0.86, 0.7, 0.32] : [0.52, 0.68, 0.3];
    return mix3(base, [0.46, 0.62, 0.3], smooth(24, 30, farmD));
  }
  // Meadow: lush green in the dips, sun-dried gold on the rises.
  const lush = [0.3, 0.58, 0.27], dry = [0.53, 0.63, 0.31];
  const c = mix3(lush, dry, clamp(p * 0.52 + (h - 3) * 0.04, 0, 1));
  const n = 0.97 + 0.05 * Math.sin(x * 0.31 + z * 0.27) * Math.sin(x * 0.11 - z * 0.19);
  return [c[0] * n, c[1] * n, c[2] * n];
}

// Scatter the vale's dressing: trees, rocks, flowers, grass, crystals.
export function scatterWorld() {
  const rng = makeRng(20261225);
  const trees = [], rocks = [], flowers = [], crystals = [], bushes = [], grass = [];
  for (let i = 0; i < 1600 && trees.length < 540; i++) {
    const x = (rng() * 2 - 1) * 198, z = (rng() * 2 - 1) * 198;
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.7 || h > 15) continue;
    if (distToRoad(x, z) < 6) continue;
    if (LANDMARKS.some((l) => dist2(x, z, l.x, l.z) < (l.id === "town" ? 23 : 17) ** 2)) continue;
    const pine = z < -30 || rng() < 0.45;
    // A few blossom trees near the town and lake for a splash of pink.
    const blossom = !pine && rng() < 0.1
      && (dist2(x, z, -70, 30) < 75 ** 2 || dist2(x, z, 96, 78) < 70 ** 2);
    trees.push({ x, z, h, pine, blossom, s: 0.8 + rng() * 0.95,
      rot: rng() * Math.PI * 2, hue: rng() });
  }
  for (let i = 0; i < 420 && rocks.length < 130; i++) {
    const x = (rng() * 2 - 1) * 202, z = (rng() * 2 - 1) * 202;
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.3 || distToRoad(x, z) < 4.5) continue;
    rocks.push({ x, z, h, s: 0.45 + rng() * 1.7, rot: rng() * Math.PI * 2, c: rng() });
  }
  for (let i = 0; i < 1400 && flowers.length < 520; i++) {
    const x = (rng() * 2 - 1) * 192, z = (rng() * 2 - 1) * 192;
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.6 || h > 12 || distToRoad(x, z) < 3.4) continue;
    flowers.push({ x, z, h, c: rng() });
  }
  for (let i = 0; i < 700 && bushes.length < 240; i++) {
    const x = (rng() * 2 - 1) * 196, z = (rng() * 2 - 1) * 196;
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.6 || h > 13 || distToRoad(x, z) < 4.2) continue;
    if (LANDMARKS.some((l) => dist2(x, z, l.x, l.z) < 14 ** 2)) continue;
    bushes.push({ x, z, h, s: 0.7 + rng() * 1.1, hue: rng() });
  }
  for (let i = 0; i < 3200 && grass.length < 1500; i++) {
    const x = (rng() * 2 - 1) * 196, z = (rng() * 2 - 1) * 196;
    const h = groundHeight(x, z);
    if (h < WATER_Y + 0.45 || h > 13 || distToRoad(x, z) < 3.1) continue;
    grass.push({ x, z, h, s: 0.7 + rng() * 0.8, rot: rng() * Math.PI, hue: rng() });
  }
  for (let i = 0; i < 34; i++) {                                 // crystal grove
    const a = rng() * Math.PI * 2, r = 3 + rng() * 16;
    const x = -152 + Math.cos(a) * r, z = 108 + Math.sin(a) * r;
    crystals.push({ x, z, h: groundHeight(x, z), s: 0.7 + rng() * 2.2, rot: rng() * Math.PI, c: rng() });
  }
  return { trees, rocks, flowers, crystals, bushes, grass };
}

// Twelve star shards hidden at viewpoints worth the detour.
export const SHARDS = [
  [-128, -84], [148, -136], [34, -156], [-152, 100], [96, 60], [-18, -72],
  [8, 118], [-70, 14], [120, -20], [-160, -20], [60, 150], [-40, -140],
].map(([x, z], i) => ({ id: i, x, z, h: groundHeight(x, z), taken: false }));

// The quest chain: five errands that walk the player around the whole vale.
export const QUESTS = [
  { title: "1 · The Festival Lantern",
    text: "Elder Mira waits by the Ember Town fountain. Talk to her (F) — she has a lantern that must reach the lighthouse before dusk.",
    target: "town", npc: "mira" },
  { title: "2 · Light for the Point",
    text: "Carry Mira's lantern to Keeper Bram at Lighthouse Point, far north-east. The buggy by the fountain is yours — press E to drive.",
    target: "lighthouse", npc: "bram" },
  { title: "3 · Shards of the Vale",
    text: "Bram's lamp needs starlight. Gather 5 star shards (◆) from viewpoints across the vale, then return to him.",
    target: "lighthouse", npc: "bram", shardsNeeded: 5 },
  { title: "4 · The Golden Circuit",
    text: "The lamp is lit! Race the golden route: pass the glowing checkpoint rings at Windmill Hill, the Stone Circle, Lake Miren and Sunfield Farm.",
    target: "windmill", checkpoints: ["windmill", "circle", "lake", "farm"] },
  { title: "5 · Bring the Light Home",
    text: "One last delivery: carry the lit lantern back to Elder Mira in Ember Town and start the festival.",
    target: "town", npc: "mira" },
  { title: "✦ Festival of Starlight",
    text: "The vale is lit and the festival has begun. Free-roam: find all 12 star shards, chase coins, and watch the sun go down over Lake Miren.",
    target: null },
];

export const NPCS = [
  { id: "mira", name: "Elder Mira", x: -66, z: 26, coat: [0.55, 0.3, 0.62], hat: [0.95, 0.8, 0.35] },
  { id: "bram", name: "Keeper Bram", x: 141, z: -118, coat: [0.75, 0.25, 0.2], hat: [0.2, 0.25, 0.4] },
  { id: "pip", name: "Pip the Miller", x: -124, z: -73, coat: [0.3, 0.55, 0.35], hat: [0.85, 0.7, 0.4] },
  { id: "sora", name: "Sora the Fisher", x: 84, z: 66, coat: [0.25, 0.45, 0.7], hat: [0.9, 0.85, 0.6] },
  { id: "wren", name: "Wren the Astronomer", x: 30, z: -142, coat: [0.2, 0.3, 0.55], hat: [0.35, 0.3, 0.6] },
];

// ---------- side-activity geography ----------
// Fishing ripples around Lake Miren's shore (cast with F, strike on the bite).
export const FISH_SPOTS = [
  [80, 60], [86, 98], [114, 94], [120, 62], [92, 56],
].map(([x, z], i) => ({ id: i, x, z }));
export const FISH_SPECIES = [
  { name: "Miren Minnow", coins: 3, weight: 46 },
  { name: "Golden Perch", coins: 6, weight: 28 },
  { name: "Moonlit Trout", coins: 10, weight: 17 },
  { name: "Starlight Koi", coins: 18, weight: 9 },
];
// Buried treasure chests: sparkle above the grass, dig with F.
export const TREASURES = [
  [-104, 84], [58, -92], [152, 18], [-38, 162], [124, 142],
].map(([x, z], i) => ({ id: i, x, z, h: groundHeight(x, z), opened: false }));
// Giant bounce mushrooms near the road: step on one and fly.
export const MUSHROOMS = [
  [-88, -30], [-24, -50], [46, -130], [126, -98],
  [70, 44], [22, 114], [-138, 94], [-56, 54],
].map(([x, z], i) => ({ id: i, x, z, h: groundHeight(x, z), squash: 0 }));
// The market stall and the time-trial start arch, both in Ember Town.
export const MARKET = { x: -76, z: 38 };
export const RACE_POST = { x: -58, z: 42 };
// Golden Circuit time trial: every landmark in route order, against the clock.
export const RACE_ROUTE = ["windmill", "circle", "observatory", "lighthouse",
  "lake", "farm", "grove", "town"];
// Wind-up patrol bots trundle along these road stretches; getting tagged
// costs a couple of coins, so give them a wide berth (or out-drive them).
export const BOT_PATROLS = [
  { a: [-96, -18], b: [-128, -78], phase: 0.2 },
  { a: [96, -140], b: [148, -128], phase: 0.65 },
  { a: [52, 112], b: [8, 128], phase: 0.45 },
];
