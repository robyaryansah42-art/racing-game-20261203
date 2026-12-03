// Race state machine: title -> countdown -> racing -> finished.
// Owns lap counting, positions, the race clock, HUD updates, particles,
// the deterministic screenshot setups (?shot=title|race|duel|finish) and
// the headless self-test (?selftest=1).
import { Car } from './car.js';
import { AiDriver } from './opponents.js';
import { Renderer } from './render.js';
import { SoundEngine } from './audio.js';
import { Track } from './track.js';
import { clamp } from './rng.js';

export const TOTAL_LAPS = 3;
const ORDINAL = ['1st', '2nd', '3rd', '4th'];

const DRIVERS = [
  { name: 'You (Comet)', color: '#ff7a1a', accent: '#ffb347', number: 7, topSpeed: 565, accel: 430, grip: 1.02, player: true },
  { name: 'Vela', color: '#14b8a6', accent: '#5eead4', number: 12, topSpeed: 560, accel: 415, grip: 1.0, lookahead: 280, cornering: 1.04, aggression: 0.62, skill: 0.94 },
  { name: 'Brum', color: '#8b5cf6', accent: '#c4b5fd', number: 23, topSpeed: 545, accel: 445, grip: 1.06, lookahead: 230, cornering: 0.94, aggression: 0.45, skill: 0.9 },
  { name: 'Kite', color: '#eab308', accent: '#fde047', number: 41, topSpeed: 575, accel: 400, grip: 0.96, lookahead: 320, cornering: 1.08, aggression: 0.8, skill: 0.86 },
];

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.track = new Track();
    this.renderer = new Renderer(canvas, this.track);
    this.sound = new SoundEngine();
    this.state = 'title';
    this.cars = [];
    this.drivers = [];
    this.player = null;
    this.raceTime = 0;
    this.countdown = 0;
    this.countdownShown = '';
    this.bestLap = null;
    this.playerTotal = 0;
    this.playerWon = false;
    this.results = [];
    this.toastEl = document.getElementById('toast');
    this.hud = {
      lap: document.getElementById('hud-lap'),
      speed: document.getElementById('hud-speed'),
      pos: document.getElementById('hud-pos'),
      time: document.getElementById('hud-time'),
      best: document.getElementById('hud-best'),
    };
    this.input = { up: false, down: false, left: false, right: false, handbrake: false };
    this.buildGrid();
    this.renderer.follow(this.player.x, this.player.y);
  }

  buildGrid() {
    this.cars = [];
    this.drivers = [];
    // Grid slots just behind the start line, two abreast.
    const slots = [
      { prog: -95, lat: -30 }, { prog: -95, lat: 30 },
      { prog: -160, lat: -30 }, { prog: -160, lat: 30 },
    ];
    DRIVERS.forEach((d, i) => {
      const slot = slots[i];
      const p = this.track.pointAtProgress(slot.prog, slot.lat);
      const car = new Car({ ...d, x: p.x, y: p.y, angle: p.angle });
      car.progress = this.track.progress(car.x, car.y);
      car.lap = 1;
      // Grid sits just behind the line: express that as negative progress so
      // crossing the line at the start does not count as a completed lap.
      car.totalProgress = car.progress > this.track.length / 2
        ? car.progress - this.track.length : car.progress;
      car.finished = false;
      car.finishTime = null;
      this.cars.push(car);
      if (d.player) this.player = car;
      else this.drivers.push(new AiDriver(car, d));
    });
    this.raceTime = 0;
    this.bestLap = null;
    this.lapStart = 0;
    this.playerTotal = 0;
    this.playerWon = false;
    this.results = [];
    this.updateHud();
  }

  formatTime(t) {
    if (t == null || !isFinite(t)) return '--:--.-';
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `${m}:${s.toFixed(1).padStart(4, '0')}`;
  }

  startCountdown() {
    if (this.state !== 'title' && this.state !== 'finished') return;
    this.buildGrid();
    this.state = 'countdown';
    this.countdown = 3.2;
    this.countdownShown = '';
    this.sound.ensure();
  }

  restart() {
    this.state = 'title';
    this.buildGrid();
    this.renderer.follow(this.player.x, this.player.y);
    this.setToast('');
  }

  setToast(text) { if (this.toastEl) this.toastEl.textContent = text; }

  playerInput() {
    const i = this.input;
    return {
      throttle: i.up ? 1 : 0,
      brake: i.down ? 1 : 0,
      steer: (i.left ? -1 : 0) + (i.right ? 1 : 0),
      handbrake: i.handbrake,
    };
  }

  step(dt) {
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      const label = this.countdown > 0.2 ? String(Math.max(n, 1)) : 'GO!';
      if (label !== this.countdownShown) {
        this.countdownShown = label;
        this.setToast(label);
        this.sound.beep(label === 'GO!' ? 880 : 440, label === 'GO!' ? 0.3 : 0.12);
      }
      if (this.countdown <= 0) {
        this.state = 'racing';
        this.setToast('');
        this.lapStart = 0;
      }
      return;
    }
    if (this.state !== 'racing') return;

    this.raceTime += dt;
    const playerProgress = this.player.totalProgress;

    // Player.
    const pIn = this.playerInput();
    const pRes = this.player.step(dt, pIn, this.track);
    this.afterCarStep(this.player, dt, pRes);

    // AI drivers.
    for (const d of this.drivers) {
      const input = d.drive(dt, this.track, d.car.totalProgress, playerProgress);
      const res = d.car.step(dt, input, this.track);
      this.afterCarStep(d.car, dt, res);
    }

    // Finish: player crosses the line on lap 3, or all AI finish first.
    if (this.player.finished && this.state === 'racing') this.finishRace();
    this.sound.update(this.player.speed / this.player.topSpeed, this.player.drifting, this.state === 'racing');
    this.updateHud();
  }

  afterCarStep(car, dt, res) {
    // Lap + progress tracking via the start line crossing.
    const prev = car.totalProgress;
    const now = this.track.progress(car.x, car.y);
    let delta = now - (prev % this.track.length);
    if (delta < -this.track.length / 2) delta += this.track.length;
    if (delta > this.track.length / 2) delta -= this.track.length;
    car.totalProgress = prev + Math.max(delta, -50);
    car.progress = now;
    if (car.totalProgress >= this.track.length * car.lap && !car.finished) {
      // Crossed the line for lap `car.lap`.
      if (car.lap === TOTAL_LAPS) {
        car.finished = true;
        car.finishTime = this.raceTime;
      } else {
        const lapTime = this.raceTime - this.lapStart;
        if (car === this.player) {
          if (this.bestLap == null || lapTime < this.bestLap) this.bestLap = lapTime;
          this.lapStart = this.raceTime;
          this.setToast(`LAP ${car.lap + 1}`);
          setTimeout(() => { if (this.state === 'racing') this.setToast(''); }, 900);
        }
        car.lap++;
      }
    }
    // Skid marks + smoke while sliding.
    if (car.drifting && car.speed > 120) {
      const bx = car.x - Math.cos(car.angle) * 16, by = car.y - Math.sin(car.angle) * 16;
      this.renderer.addSkid(bx, by, car.angle);
      if (Math.random() < 0.5) this.renderer.addSmoke(bx, by);
    }
    // Simple car-car nudge so the pack cannot overlap.
    for (const other of this.cars) {
      if (other === car) continue;
      const dx = car.x - other.x, dy = car.y - other.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < 42 * 42 && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const push = (42 - d) / 2;
        car.x += (dx / d) * push; car.y += (dy / d) * push;
        other.x -= (dx / d) * push; other.y -= (dy / d) * push;
      }
    }
  }

  positionOf(car) {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    return sorted.indexOf(car) + 1;
  }

  finishRace() {
    this.state = 'finished';
    this.playerTotal = this.player.finishTime ?? this.raceTime;
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
    this.playerWon = sorted[0] === this.player;
    const winnerTime = sorted[0].finishTime ?? this.raceTime;
    this.results = sorted.map((c) => {
      // A car still on track when the winner finishes gets an estimated gap
      // from the distance it still has to cover at its current pace.
      const gap = c.finishTime != null
        ? c.finishTime - winnerTime
        : Math.max(0, (TOTAL_LAPS * this.track.length - c.totalProgress) / Math.max(c.speed, 200));
      return {
        name: c.name, number: c.number, isPlayer: c === this.player,
        time: c.finishTime ?? this.raceTime, gap,
      };
    });
    this.sound.fanfare();
    this.updateHud();
  }

  updateHud() {
    if (!this.hud.lap) return;
    this.hud.lap.textContent = `${Math.min(this.player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
    this.hud.speed.textContent = `${Math.round(this.player.speed * 0.42)} km/h`;
    this.hud.pos.textContent = ORDINAL[this.positionOf(this.player) - 1];
    this.hud.time.textContent = this.formatTime(this.raceTime);
    this.hud.best.textContent = this.formatTime(this.bestLap);
  }

  render() {
    this.renderer.follow(this.player.x, this.player.y);
    this.renderer.draw(this);
  }

  // ---- Deterministic screenshot setups: real game states, rendered live. ----
  setupShot(mode) {
    if (mode === 'title') { this.state = 'title'; return; }
    if (mode === 'finish') {
      this.state = 'racing';
      // Simulate a finished race: player wins by 1.4s after 3 laps.
      this.raceTime = 142.6;
      this.bestLap = 45.8;
      this.player.lap = 3;
      this.player.totalProgress = this.track.length * 3 + 120;
      this.player.finished = true;
      this.player.finishTime = 142.6;
      // The field crosses just behind: realistic gaps, not zeroes.
      const aiTimes = [144.0, 145.8, 148.3];
      this.cars.slice(1).forEach((c, i) => {
        c.finished = true;
        c.finishTime = aiTimes[i];
        c.totalProgress = this.track.length * 3 + 60 - i * 40;
      });
      this.finishRace();
      return;
    }
    // race / duel: jump into a live mid-race moment and let the AI run.
    this.state = 'racing';
    this.raceTime = mode === 'duel' ? 128.4 : 61.2;
    this.lapStart = this.raceTime - (mode === 'duel' ? 38.1 : 24.5);
    const place = (car, prog, lat) => {
      const p = this.track.pointAtProgress(prog, lat);
      car.reset(p.x, p.y, p.angle);
      car.speed = 380;
      car.vx = Math.cos(p.angle) * 380; car.vy = Math.sin(p.angle) * 380;
      car.totalProgress = prog;
      car.progress = prog % this.track.length;
      car.lap = mode === 'duel' ? 3 : 2;
    };
    if (mode === 'duel') {
      // Final lap, side by side on the last straight, player just behind.
      place(this.player, this.track.length * 2 + 420, -18);
      place(this.cars[1], this.track.length * 2 + 455, 22);
      place(this.cars[2], this.track.length * 2 + 380, -48);
      place(this.cars[3], this.track.length * 2 + 330, 30);
    } else {
      // Lap 2, bunched through the south hairpin complex.
      const hairpin = this.track.length * 0.62;
      place(this.player, hairpin + 120, -25);
      place(this.cars[1], hairpin + 150, 20);
      place(this.cars[2], hairpin + 60, 35);
      place(this.cars[3], hairpin + 200, -45);
    }
    // Run a few live steps so tyres, smoke and speed read on screen.
    for (let i = 0; i < 24; i++) this.step(1 / 60);
    this.updateHud();
  }

  // ---- Headless self-test: drive the player with the AI for 60s and report. ----
  selfTest() {
    this.startCountdown();
    const ai = new AiDriver(this.player, { lookahead: 280, cornering: 1.0, aggression: 0.6, skill: 0.95 });
    let maxSpeed = 0, finished = false;
    for (let i = 0; i < 60 * 60; i++) {
      if (this.state === 'countdown') { this.step(1 / 60); continue; }
      if (this.state !== 'racing') break;
      // Drive the player with the AI controller for the test.
      const input = ai.drive(1 / 60, this.track, this.player.totalProgress, this.player.totalProgress);
      this.input.up = input.throttle > 0;
      this.input.down = input.brake > 0;
      this.input.left = input.steer < -0.05;
      this.input.right = input.steer > 0.05;
      this.input.handbrake = false;
      this.step(1 / 60);
      maxSpeed = Math.max(maxSpeed, this.player.speed);
      if (this.state === 'finished') { finished = true; break; }
    }
    const el = document.getElementById('selftest');
    const report = {
      state: this.state,
      playerLap: this.player.lap,
      playerProgress: Math.round(this.player.totalProgress),
      trackLength: Math.round(this.track.length),
      maxSpeedKmh: Math.round(maxSpeed * 0.42),
      raceTime: this.raceTime.toFixed(1),
      finished,
      bestLap: this.bestLap,
    };
    if (el) el.textContent = JSON.stringify(report);
    return report;
  }
}
