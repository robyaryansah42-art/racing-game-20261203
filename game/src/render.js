// All canvas drawing: the grass and scenery, the asphalt ribbon with kerbs
// and the checkered start line, the cars, skid marks, smoke, the minimap,
// and the title / countdown / results screens.
import { mulberry32, clamp } from './rng.js';
import { TRACK } from './track.js';

const WORLD_W = 2600, WORLD_H = 1700;

export class Renderer {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.cam = { x: 1300, y: 850, zoom: 1 };
    this.skids = []; // {x, y, angle, life}
    this.smoke = []; // {x, y, r, life}
    this.trees = this.scatterTrees();
    this.grassPatches = this.scatterGrass();
  }

  scatterTrees() {
    const rnd = mulberry32(20261203);
    const trees = [];
    let guard = 0;
    while (trees.length < 90 && guard++ < 3000) {
      const x = 60 + rnd() * (WORLD_W - 120);
      const y = 60 + rnd() * (WORLD_H - 120);
      if (this.track.offTrack(x, y).dist < TRACK.halfWidth + 70) continue;
      trees.push({ x, y, r: 16 + rnd() * 14, shade: rnd() });
    }
    return trees;
  }

  scatterGrass() {
    const rnd = mulberry32(77);
    const patches = [];
    for (let i = 0; i < 160; i++) {
      patches.push({ x: rnd() * WORLD_W, y: rnd() * WORLD_H, r: 26 + rnd() * 60, tone: rnd() });
    }
    return patches;
  }

  addSkid(x, y, angle) {
    this.skids.push({ x, y, angle, life: 1 });
    if (this.skids.length > 500) this.skids.shift();
  }

  addSmoke(x, y) {
    this.smoke.push({ x, y, r: 6 + Math.random() * 6, life: 1 });
    if (this.smoke.length > 200) this.smoke.shift();
  }

  follow(x, y) {
    const vw = this.canvas.width / this.cam.zoom, vh = this.canvas.height / this.cam.zoom;
    this.cam.x = clamp(x, vw / 2 - 80, WORLD_W - vw / 2 + 80);
    this.cam.y = clamp(y, vh / 2 - 80, WORLD_H - vh / 2 + 80);
  }

  draw(game) {
    const ctx = this.ctx, { width: W, height: H } = this.canvas;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    // Grass base.
    ctx.fillStyle = '#3d8b40';
    ctx.fillRect(0, 0, W, H);
    const vw = W / this.cam.zoom, vh = H / this.cam.zoom;
    const ox = this.cam.x - vw / 2, oy = this.cam.y - vh / 2;
    ctx.translate(-ox * this.cam.zoom, -oy * this.cam.zoom);
    ctx.scale(this.cam.zoom, this.cam.zoom);
    for (const p of this.grassPatches) {
      if (p.x < ox - 80 || p.x > ox + vw + 80 || p.y < oy - 80 || p.y > oy + vh + 80) continue;
      ctx.fillStyle = p.tone > 0.5 ? 'rgba(46,125,50,0.5)' : 'rgba(120,180,90,0.28)';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    this.drawTrack(ctx);
    this.drawScenery(ctx, ox, oy, vw, vh);
    this.drawSkids(ctx);
    // Cars, furthest first so overlaps read correctly.
    const cars = [...game.cars].sort((a, b) => b.y - a.y);
    for (const car of cars) this.drawCar(ctx, car, car === game.player);
    this.drawSmoke(ctx);
    ctx.restore();
    this.drawMinimap(game);
    if (game.state === 'title') this.drawTitle(game);
    if (game.state === 'finished') this.drawResults(game);
  }

  drawTrack(ctx) {
    const s = this.track.samples;
    // Asphalt ribbon.
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#3a3f46';
    ctx.lineWidth = TRACK.halfWidth * 2;
    ctx.stroke();
    // Edge lines.
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(s[0].x, s[0].y);
    for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
    ctx.closePath();
    ctx.setLineDash([26, 30]);
    ctx.stroke();
    ctx.setLineDash([]);
    // Kerbs on the sharp corners (red/white blocks along the outer edge).
    for (let i = 0; i < s.length; i += 3) {
      if (Math.abs(s[i].curve) < 0.045) continue;
      const nx = -s[i].ty, ny = s[i].tx;
      const side = s[i].curve > 0 ? 1 : -1;
      const kx = s[i].x + nx * side * (TRACK.halfWidth - 4);
      const ky = s[i].y + ny * side * (TRACK.halfWidth - 4);
      ctx.fillStyle = (Math.floor(i / 3) % 2 === 0) ? '#e53935' : '#f5f5f5';
      ctx.save();
      ctx.translate(kx, ky);
      ctx.rotate(Math.atan2(s[i].ty, s[i].tx));
      ctx.fillRect(-7, -7, 14, 14);
      ctx.restore();
    }
    // Start / finish line: checkered band across the asphalt.
    const st = s[this.track.startIndex];
    const nx = -st.ty, ny = st.tx;
    for (let r = -5; r < 5; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#111' : '#fff';
        ctx.fillRect(st.x + nx * r * 12 - st.tx * c * 12 - 6, st.y + ny * r * 12 - st.ty * c * 12 - 6, 12, 12);
      }
    }
  }

  drawScenery(ctx, ox, oy, vw, vh) {
    // Grandstand beside the start straight.
    ctx.fillStyle = '#5d4037';
    ctx.fillRect(760, 120, 340, 46);
    ctx.fillStyle = '#8d6e63';
    for (let i = 0; i < 9; i++) ctx.fillRect(768 + i * 37, 128, 30, 12);
    ctx.fillStyle = '#ffd23f';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('SUNSET RIDGE', 790, 112);
    // Tyre stacks guarding the hairpin (south-east corner).
    const stacks = [[2130, 1290], [2190, 1330], [2070, 1330], [2195, 1240]];
    for (const [x, y] of stacks) {
      ctx.fillStyle = '#222';
      ctx.beginPath(); ctx.arc(x, y, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#444';
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.fill();
    }
    // Trees.
    for (const t of this.trees) {
      if (t.x < ox - 40 || t.x > ox + vw + 40 || t.y < oy - 40 || t.y > oy + vh + 40) continue;
      ctx.fillStyle = t.shade > 0.5 ? '#1b5e20' : '#2e7d32';
      ctx.beginPath(); ctx.arc(t.x, t.y, t.r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.arc(t.x - t.r * 0.3, t.y - t.r * 0.3, t.r * 0.55, 0, Math.PI * 2); ctx.fill();
    }
  }

  drawSkids(ctx) {
    for (const k of this.skids) {
      ctx.save();
      ctx.globalAlpha = k.life * 0.55;
      ctx.translate(k.x, k.y);
      ctx.rotate(k.angle);
      ctx.fillStyle = '#1c1c1c';
      ctx.fillRect(-9, -3, 18, 6);
      ctx.restore();
      k.life -= 0.0016;
    }
    this.skids = this.skids.filter((k) => k.life > 0);
  }

  drawSmoke(ctx) {
    for (const p of this.smoke) {
      ctx.globalAlpha = p.life * 0.35;
      ctx.fillStyle = '#e8e8e8';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1.6 - p.life * 0.6), 0, Math.PI * 2); ctx.fill();
      p.life -= 0.02; p.r += 0.4;
    }
    ctx.globalAlpha = 1;
    this.smoke = this.smoke.filter((p) => p.life > 0);
  }

  drawCar(ctx, car, isPlayer) {
    ctx.save();
    ctx.translate(car.x, car.y);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.30)';
    ctx.beginPath(); ctx.ellipse(2, 4, 24, 13, car.angle, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(car.angle);
    // Body: a long nose, a cabin, a rear spoiler for the player.
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-24, -11, 48, 22, 7);
    ctx.fill();
    ctx.fillStyle = car.accent;
    ctx.beginPath();
    ctx.roundRect(-24, -11, 12, 22, 6);
    ctx.fill();
    // Cabin + windshield.
    ctx.fillStyle = '#16202b';
    ctx.beginPath();
    ctx.roundRect(-6, -8, 16, 16, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(180,220,255,0.85)';
    ctx.beginPath();
    ctx.roundRect(6, -7, 5, 14, 2);
    ctx.fill();
    if (isPlayer) {
      ctx.fillStyle = '#111';
      ctx.fillRect(-27, -13, 5, 26); // spoiler
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(-2, -11, 3, 22); // centre stripe
    }
    // Wheels.
    ctx.fillStyle = '#101010';
    for (const [wx, wy] of [[14, -12], [14, 8], [-14, -12], [-14, 8]]) {
      ctx.fillRect(wx, wy, 10, 5);
    }
    // Number on the roof.
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(car.number), -1, 4);
    ctx.restore();
    // Player marker arrow.
    if (isPlayer) {
      ctx.save();
      ctx.translate(car.x, car.y - 34);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.moveTo(0, 8); ctx.lineTo(-8, -4); ctx.lineTo(8, -4);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  drawMinimap(game) {
    const ctx = this.ctx;
    const mw = 190, mh = 122, mx = this.canvas.width - mw - 14, my = this.canvas.height - mh - 14;
    ctx.save();
    ctx.globalAlpha = 0.88;
    ctx.fillStyle = 'rgba(10,14,18,0.8)';
    ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 8); ctx.fill();
    ctx.globalAlpha = 1;
    const sx = mw / 2600, sy = mh / 1700;
    ctx.strokeStyle = '#9aa5b1';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const s = this.track.samples;
    ctx.moveTo(mx + s[0].x * sx, my + s[0].y * sy);
    for (let i = 4; i < s.length; i += 4) ctx.lineTo(mx + s[i].x * sx, my + s[i].y * sy);
    ctx.closePath(); ctx.stroke();
    for (const car of game.cars) {
      ctx.fillStyle = car === game.player ? '#ffd23f' : car.color;
      ctx.beginPath();
      ctx.arc(mx + car.x * sx, my + car.y * sy, car === game.player ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  panel(ctx, x, y, w, h) {
    ctx.save();
    ctx.fillStyle = 'rgba(10, 15, 22, 0.86)';
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 14); ctx.fill();
    ctx.strokeStyle = 'rgba(255,210,63,0.65)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  drawTitle(game) {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 12, 18, 0.45)';
    ctx.fillRect(0, 0, W, H);
    this.panel(ctx, W / 2 - 330, 120, 660, 330);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.fillText('SUNSET RIDGE', W / 2, 195);
    ctx.fillStyle = '#fff';
    ctx.font = '800 52px system-ui, sans-serif';
    ctx.fillText('GRAND PRIX', W / 2, 252);
    ctx.fillStyle = '#b8c6d4';
    ctx.font = '20px system-ui, sans-serif';
    ctx.fillText('3 laps · 4 cars · one sunset circuit', W / 2, 296);
    ctx.fillStyle = '#7ee081';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('You are car #7 — the orange Comet', W / 2, 332);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('Click anywhere or press ENTER to start', W / 2, 392);
    ctx.fillStyle = '#9fb3c8';
    ctx.font = '17px system-ui, sans-serif';
    ctx.fillText('Brake early for the hairpin. The grass is slow. The kerbs are not your friends.', W / 2, 424);
    ctx.restore();
  }

  drawResults(game) {
    const ctx = this.ctx, W = this.canvas.width, H = this.canvas.height;
    ctx.save();
    ctx.fillStyle = 'rgba(8, 12, 18, 0.5)';
    ctx.fillRect(0, 0, W, H);
    const rows = game.results;
    this.panel(ctx, W / 2 - 300, 130, 600, 150 + rows.length * 44);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '800 44px system-ui, sans-serif';
    ctx.fillText(game.playerWon ? 'YOU WIN!' : 'RACE OVER', W / 2, 195);
    ctx.fillStyle = '#b8c6d4';
    ctx.font = '19px system-ui, sans-serif';
    ctx.fillText(`Total time ${game.formatTime(game.playerTotal)}   ·   Best lap ${game.formatTime(game.bestLap)}`, W / 2, 232);
    ctx.textAlign = 'left';
    rows.forEach((r, i) => {
      const y = 285 + i * 44;
      ctx.fillStyle = r.isPlayer ? '#ffd23f' : '#e8eef4';
      ctx.font = (r.isPlayer ? 'bold ' : '') + '21px system-ui, sans-serif';
      ctx.fillText(`${i + 1}.  #${r.number} ${r.name}`, W / 2 - 260, y);
      ctx.textAlign = 'right';
      ctx.fillText(r.isPlayer ? game.formatTime(r.time) : `+${game.formatTime(r.gap)}`, W / 2 + 260, y);
      ctx.textAlign = 'left';
    });
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.fillText('Press R or click to race again', W / 2, 300 + rows.length * 44 + 20);
    ctx.restore();
  }
}
