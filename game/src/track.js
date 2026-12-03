// Sunset Ridge circuit: a closed Catmull-Rom spline through hand-placed
// control points. Precomputed samples carry position, tangent and curvature,
// plus a coarse spatial index so "where on track is this car?" stays cheap.
import { clamp } from './rng.js';

export const TRACK = {
  halfWidth: 62,
  // Control points of the loop (world coords, world is 2600 x 1700).
  points: [
    [420, 320], [900, 225], [1480, 265], [1980, 360], [2240, 640],
    [2080, 1010], [2245, 1340], [1790, 1510], [1300, 1400], [1010, 1520],
    [620, 1400], [310, 1110], [255, 700],
  ],
  samplesPerSegment: 96,
};

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export class Track {
  constructor() {
    const pts = TRACK.points;
    const n = pts.length;
    const raw = [];
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
      for (let j = 0; j < TRACK.samplesPerSegment; j++) {
        raw.push(catmullRom(p0, p1, p2, p3, j / TRACK.samplesPerSegment));
      }
    }
    // Cumulative distance along the loop.
    this.samples = [];
    let total = 0;
    for (let i = 0; i < raw.length; i++) {
      const next = raw[(i + 1) % raw.length];
      const d = Math.hypot(next[0] - raw[i][0], next[1] - raw[i][1]);
      this.samples.push({ x: raw[i][0], y: raw[i][1], s: total, tx: 0, ty: 0, curve: 0 });
      total += d;
    }
    this.length = total;
    const m = this.samples.length;
    for (let i = 0; i < m; i++) {
      const a = this.samples[(i - 1 + m) % m], b = this.samples[(i + 1) % m];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const s = this.samples[i];
      s.tx = dx / len; s.ty = dy / len;
      // Curvature from the turn of the tangent over the neighbourhood.
      const a2 = Math.atan2(this.samples[(i + 1) % m].ty, this.samples[(i + 1) % m].tx);
      const a1 = Math.atan2(this.samples[(i - 1 + m) % m].ty, this.samples[(i - 1 + m) % m].tx);
      let da = a2 - a1;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      s.curve = da;
    }
    // Coarse spatial index: 130px cells mapping to sample indices.
    this.cell = 130;
    this.grid = new Map();
    for (let i = 0; i < m; i++) {
      const key = `${Math.floor(this.samples[i].x / this.cell)},${Math.floor(this.samples[i].y / this.cell)}`;
      if (!this.grid.has(key)) this.grid.set(key, []);
      this.grid.get(key).push(i);
    }
    // Start/finish line sits on the top straight (sample nearest point 900,225).
    this.startIndex = this.nearestIndex(900, 225);
    this.startS = this.samples[this.startIndex].s;
  }

  sampleAt(s) {
    // Binary search by cumulative distance; s wraps around the loop.
    let lo = 0, hi = this.samples.length - 1;
    s = ((s % this.length) + this.length) % this.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.samples[mid].s <= s) lo = mid; else hi = mid - 1;
    }
    return this.samples[lo];
  }

  nearestIndex(x, y) {
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    let best = -1, bestD = Infinity;
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      for (let gy = cy - 1; gy <= cy + 1; gy++) {
        const list = this.grid.get(`${gx},${gy}`);
        if (!list) continue;
        for (const i of list) {
          const s = this.samples[i];
          const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
          if (d < bestD) { bestD = d; best = i; }
        }
      }
    }
    if (best < 0) { // Fallback: full scan (only if the car is far off-track).
      for (let i = 0; i < this.samples.length; i += 4) {
        const s = this.samples[i];
        const d = (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  // Distance from (x,y) to the centreline, and signed lateral offset.
  offTrack(x, y) {
    const i = this.nearestIndex(x, y);
    const s = this.samples[i];
    const dx = x - s.x, dy = y - s.y;
    const along = dx * s.tx + dy * s.ty;
    const lat = dx * -s.ty + dy * s.tx;
    return { dist: Math.hypot(dx, dy), lateral: lat, along, index: i, sample: s };
  }

  // Progress along the loop in [0, length), measured from the start line.
  progress(x, y) {
    const info = this.offTrack(x, y);
    return ((info.sample.s - this.startS) % this.length + this.length) % this.length;
  }

  pointAtProgress(progress, lateral = 0) {
    const s = this.sampleAt(progress + this.startS);
    return { x: s.x - s.ty * lateral, y: s.y + s.tx * lateral, angle: Math.atan2(s.ty, s.tx) };
  }

  // Max safe speed (px/s) for the corner `ahead` metres ahead of `progress`.
  cornerSpeed(progress, ahead) {
    const s = this.sampleAt(progress + ahead + this.startS);
    const c = Math.abs(s.curve);
    if (c < 0.02) return 620;
    if (c < 0.05) return 470;
    if (c < 0.09) return 360;
    return 265;
  }
}
