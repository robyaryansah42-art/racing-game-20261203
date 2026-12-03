// AI drivers: each chases a point ahead on the racing line, brakes for the
// corner it is about to reach, and carries a personality (top speed vs
// cornering) so the field races differently. A gentle rubber band keeps
// the pack close for the whole race without ever teleporting anyone.
import { clamp, wrapAngle } from './rng.js';

export class AiDriver {
  constructor(car, opts) {
    this.car = car;
    this.lookahead = opts.lookahead ?? 260;
    this.cornering = opts.cornering ?? 1.0; // <1 brakes earlier, >1 carries speed
    this.aggression = opts.aggression ?? 0.5;
    this.skill = opts.skill ?? 0.9; // steering precision
    this.rubberBand = 0;
  }

  // Returns the same input shape Car.step expects.
  drive(dt, track, raceProgress, playerProgress) {
    const car = this.car;
    const info = track.offTrack(car.x, car.y);
    const progress = track.progress(car.x, car.y);
    // Aim at a point ahead on the centreline, pulled toward the racing line.
    const ahead = clamp(120 + car.speed * 0.42, 140, 420) * this.lookahead / 260;
    const target = track.pointAtProgress(progress + ahead, info.lateral * -0.35);
    const desired = Math.atan2(target.y - car.y, target.x - car.x);
    let steer = clamp(wrapAngle(desired - car.angle) * 2.2, -1, 1);
    // Wobble a touch at low skill so drivers look human.
    steer = clamp(steer + (Math.sin((progress + this.car.number * 977) * 0.004) * 0.06 * (1 - this.skill)), -1, 1);

    // Corner speed: brake early for the bend ahead, carry speed on straights.
    const corner = track.cornerSpeed(progress, 200) * this.cornering;
    const gapToPlayer = playerProgress - raceProgress; // >0 means player ahead
    this.rubberBand = clamp(gapToPlayer * 0.00012, -0.06, 0.08);
    const targetSpeed = car.topSpeed * (0.86 + this.aggression * 0.1 + this.rubberBand);
    const want = Math.min(targetSpeed, corner + 40);
    const throttle = car.speed < want ? 1 : 0;
    const brake = car.speed > want + 60 ? 1 : 0;
    return { throttle, brake, steer, handbrake: false };
  }
}
