// The three chapters: land, light, city and targets. Pure data, read by the game and by tools/bake-terrain.mjs.
// World: x east, z south, y up, metres. Water level is y = 0. Each map is a MAP-metre square centred on the origin.
export const MAP = 9000;

/* land features, applied in order after the base landform:
   plateau: level ground (x, z, r, h) with `fall` metres of slope round it; cliff: 0..1 makes that side steep toward `cliffDir` (radians)
   river: polyline, width; sea: the land falls into the sea beyond `at` metres along `dir` (radians, 0 = +x, pi/2 = +z)
   bay: a round bite of water (x, z, r) */
export const CHAPTERS = [
  {
    id: 'fort', n: 1, name: 'Border Fort', sub: 'The Ashen March',
    seed: 11, hdri: 'sunflowers_puresky_2k', sunAz: -2.55, exposure: 1.0,
    land: { base: 95, roll: 70, mtn: 1150, mtnR: [1500, 3300], snow: 780, treeline: 640, forest: 0.95, farm: 0.0, pine: 0.6 },
    features: [
      { t: 'river', w: 60, valley: 620, depth: 80, pts: [[-4500, 1500], [-2600, 1150], [-1300, 1420], [-200, 1050], [900, 1300], [2300, 900], [4500, 1250]] },
      { t: 'plateau', x: 0, z: 0, r: 365, h: 168, fall: 240, cliff: 0.9, cliffDir: 1.45 },
      { t: 'plateau', x: 0, z: 0, r: 122, h: 186, fall: 44 },     /* the inner ward stands on its own mound */
    ],
    /* places beyond the walls, each levelled where the land already is: kind, position, radius */
    sites: [
      { id: 'depot', kind: 'depot', name: 'River depot', x: -420, z: 760, r: 85 },
      { id: 'beaconE', kind: 'beacon', name: 'East beacon', x: 1180, z: -420, r: 55 },
      { id: 'beaconW', kind: 'beacon', name: 'West beacon', x: -1320, z: 200, r: 55 },
      { id: 'siege', kind: 'camp', name: 'Siege camp', x: 760, z: 820, r: 100 },
      { id: 'battery', kind: 'battery', name: 'North battery', x: -560, z: -980, r: 70 },
      { id: 'hamlet', kind: 'hamlet', x: -980, z: -460, r: 95 },
    ],
    grade: { tint: [1.06, 0.98, 0.9], sat: 1.08, contrast: 1.06, haze: 0.00011 },
    city: { kind: 'fort', x: 0, z: 0, r: 348, h: 168 },
  },
  {
    id: 'harbour', n: 2, name: 'Harbour City', sub: 'Saltgate',
    seed: 37, hdri: 'kloofendal_48d_partly_cloudy_puresky_2k', sunAz: -2.0, exposure: 0.95,
    land: { base: 30, roll: 40, mtn: 800, mtnR: [2300, 3900], snow: 9999, treeline: 600, forest: 0.6, farm: 0.6, pine: 0.3 },
    features: [
      { t: 'sea', dir: Math.PI / 2, at: 650, coast: 260 },
      { t: 'bay', x: 40, z: 560, r: 430, wob: 0.3 },
      { t: 'plateau', x: 0, z: -80, r: 470, h: 14, fall: 300, wob: 0.06 },
      { t: 'plateau', x: -170, z: -215, r: 128, h: 37, fall: 52, wob: 0.1 },     /* the upper town: keep and church stand above the roofs */
      { t: 'plateau', x: 900, z: 240, r: 230, h: 78, fall: 200, cliff: 0.9, cliffDir: Math.PI / 2, wob: 0.22 },
    ],
    grade: { tint: [1.0, 1.0, 1.0], sat: 1.1, contrast: 1.05, haze: 0.00008 },
    sites: [
      { id: 'hillfort', kind: 'battery', name: 'Hill battery', x: 760, z: -820, r: 75 },
      { id: 'camp', kind: 'camp', name: 'Mustering camp', x: -980, z: -40, r: 100 },
      { id: 'beacon', kind: 'beacon', name: 'Coast beacon', x: -640, z: 380, r: 55 },
    ],
    city: { kind: 'harbour', x: 0, z: -80, r: 440, h: 14 },
  },
  {
    id: 'capital', n: 3, name: 'Highcrown', sub: 'Seat of the Iron Crown',
    seed: 53, hdri: 'kiara_1_dawn_2k', sunAz: 0.9, exposure: 0.9,
    land: { base: 45, roll: 45, mtn: 1300, mtnR: [2300, 4000], snow: 820, treeline: 660, forest: 0.6, farm: 0.6, pine: 0.4 },
    features: [
      { t: 'river', w: 90, valley: 800, depth: 35, pts: [[-4500, 1300], [-2700, 950], [-1400, 1150], [-300, 900], [800, 1080], [2200, 820], [4500, 1100]] },
      { t: 'plateau', x: 0, z: 60, r: 570, h: 40, fall: 320, wob: 0.06 },
      { t: 'plateau', x: 0, z: -520, r: 190, h: 118, fall: 150, cliff: 0.5, cliffDir: -Math.PI / 2, wob: 0.07 },
      { t: 'plateau', x: -560, z: -330, r: 210, h: 58, fall: 180, wob: 0.2 },
    ],
    grade: { tint: [1.03, 0.99, 0.96], sat: 1.03, contrast: 1.08, haze: 0.00006 },
    sites: [
      { id: 'riverfort', kind: 'battery', name: 'River battery', x: 980, z: 620, r: 75 },
      { id: 'camp', kind: 'camp', name: 'Royal camp', x: -1150, z: 380, r: 105 },
      { id: 'beacon', kind: 'beacon', name: 'North beacon', x: 700, z: -980, r: 55 },
      { id: 'depot', kind: 'depot', name: 'Powder depot', x: -300, z: 800, r: 85 },
    ],
    city: { kind: 'capital', x: 0, z: 60, r: 540, h: 40 },
  },
];
export const chapterById = id => CHAPTERS.find(c => c.id === id);
