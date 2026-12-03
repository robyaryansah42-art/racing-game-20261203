// One race car: arcade physics shared by the player and the AI drivers.
// World units are pixels; speeds are px/s. The car steers best at speed,
// slides when the handbrake is pulled or the wheel is cranked at pace,
// and loses grip on the grass outside the asphalt.
import { clamp, wrapAngle } from './rng.js';
import { TRACK } from './track.js';

export class Car {
  constructor(opts) {
    this.name = opts.name;
    this.color = opts.color;
    this.accent = opts.accent;
    this.number = opts.number;
    // Handling personality: top speed, acceleration, grip, braking.
    this.topSpeed = opts.topSpeed ?? 560;
    this.accel = opts.accel ?? 420;
    this.grip = opts.grip ?? 1.0;
    this.brake = opts.brake ?? 620;
    this.x = opts.x; this.y = opts.y; this.angle = opts.angle;
    this.speed = 0; this.vx = 0; this.vy = 0;
    this.drifting = false;
    this.skid = 0; // 0..1, how hard the tyres are sliding (for smoke + sound)
    this.offTrack = false;
    this.spin = 0; // spin-out timer after a hard wall hit
  }

  reset(x, y, angle) {
    this.x = x; this.y = y; this.angle = angle;
    this.speed = 0; this.vx = 0; this.vy = 0;
    this.drifting = false; this.skid = 0; this.spin = 0;
  }

  // input: {throttle 0..1, brake 0..1, steer -1..1, handbrake bool}
  step(dt, input, track) {
    const info = track.offTrack(this.x, this.y);
    const onAsphalt = info.dist < TRACK.halfWidth;
    this.offTrack = !onAsphalt;
    const surfaceGrip = onAsphalt ? 1 : 0.45;

    // Forward speed along the car's heading.
    const fx = Math.cos(this.angle), fy = Math.sin(this.angle);
    let forward = this.vx * fx + this.vy * fy;
    let lateral = this.vx * -fy + this.vy * fx;

    // Throttle / brake / reverse.
    if (input.throttle > 0) forward += this.accel * input.throttle * dt * (onAsphalt ? 1 : 0.55);
    if (input.brake > 0) {
      if (forward > 20) forward -= this.brake * input.brake * dt;
      else forward -= this.accel * 0.45 * input.brake * dt; // reverse
    }
    // Rolling drag + grass drag.
    forward -= forward * (onAsphalt ? 0.22 : 0.85) * dt;
    forward = clamp(forward, -180, this.topSpeed * (onAsphalt ? 1 : 0.62));

    // Steering: sharper at low speed, looser at the top end.
    const steerAuthority = clamp(1.15 - Math.abs(forward) / 900, 0.35, 1.15);
    let steer = input.steer * steerAuthority * 2.6 * this.grip * surfaceGrip;
    if (input.handbrake) steer *= 1.7;
    if (this.spin > 0) {
      this.spin -= dt;
      steer += 5.5 * dt * 8;
    }
    this.angle += steer * clamp(Math.abs(forward) / 160, 0, 1) * dt * Math.sign(forward || 1);

    // Lateral slide: grip kills it, handbrake / hard steering feeds it.
    const slideTarget = input.handbrake ? 0.35 : clamp(Math.abs(input.steer) * Math.abs(forward) / 1400, 0, 0.22);
    lateral = lateral * Math.max(0, 1 - (onAsphalt ? 7.5 : 3.2) * this.grip * surfaceGrip * dt);
    lateral += (Math.random() - 0.5) * 0; // deterministic: no noise here
    if (input.handbrake && Math.abs(forward) > 120) lateral += input.steer * 260 * dt;
    this.drifting = Math.abs(lateral) > 55 || (input.handbrake && Math.abs(forward) > 150);
    this.skid = clamp(Math.abs(lateral) / 220 + (this.drifting ? 0.35 : 0), 0, 1);

    // Recompose velocity from forward + lateral components.
    const nfx = Math.cos(this.angle), nfy = Math.sin(this.angle);
    this.vx = nfx * forward + -nfy * lateral;
    this.vy = nfy * forward + nfx * lateral;
    this.speed = Math.hypot(this.vx, this.vy);
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Soft wall: the asphalt edge pushes back; a hard hit spins the car.
    const after = track.offTrack(this.x, this.y);
    if (after.dist > TRACK.halfWidth + 26) {
      const s = after.sample;
      const push = after.dist - (TRACK.halfWidth + 26);
      const nx = (this.x - s.x) / after.dist, ny = (this.y - s.y) / after.dist;
      this.x -= nx * push; this.y -= ny * push;
      const vn = this.vx * nx + this.vy * ny;
      if (vn > 0) { this.vx -= nx * vn * 1.6; this.vy -= ny * vn * 1.6; }
      if (this.speed > 380 && this.spin <= 0) this.spin = 0.45;
    }
    return { onAsphalt, forward };
  }
}
