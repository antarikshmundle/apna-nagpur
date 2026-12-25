import { Vector3 } from "three";
import { disposeObject3D } from "@/engine/dispose";
import { approach, clamp, lerp } from "@/engine/math";
import type { InputState } from "@/types";
import { createScooterModel, WHEEL_RADIUS } from "./scooterModel";

/** Handling in SI units (m, s, rad). Tuned for fun, not realism. */
const TUNING = {
  topSpeed: 21, // ~76 km/h
  reverseSpeed: 5,
  acceleration: 11,
  reverseAcceleration: 7,
  brakeForce: 22,
  rollingFriction: 1.4,
  drag: 0.28,
  handbrakeForce: 9,
  handbrakeForceOnThrottle: 4,
  maxYawRate: 2.4,
  /** Fraction of maxYawRate left at top speed. */
  highSpeedSteer: 0.42,
  driftYawBoost: 0.55,
  minDriftSpeed: 4,
  /** How fast sideways slip dies, per second. */
  grip: 11,
  driftGrip: 1.7,
  /** Share of scrubbed sideways speed handed back as forward speed. */
  slipRecovery: 0.55,
  maxLean: 0.46,
  /** Fastest a collision can throw the scooter back. */
  maxKnockback: 5.5,
} as const;

/** Player scooter: arcade physics plus its procedural visuals. */
export class Scooter {
  readonly object;
  readonly radius = 0.85;

  /** Physics position. For rendering use `object.position` (interpolated). */
  readonly position = new Vector3();
  heading = 0;

  /** 0 = full grip, 1 = fully sliding. */
  drift = 0;
  /** Decaying 0..1 jolt from the latest bump, for the camera to read. */
  jolt = 0;

  /** Height of the surface below; the visuals ease toward it. */
  surfaceHeight = 0;

  private readonly model = createScooterModel();
  private readonly previousPosition = new Vector3();
  private previousHeading = 0;

  /** Velocity in the scooter's own frame; lateral is positive to the left. */
  private forwardSpeed = 0;
  private lateralSpeed = 0;
  private yawRate = 0;
  private steer = 0;

  private groundY = 0;
  private lean = 0;
  private pitch = 0;
  private bob = 0;
  private bobVelocity = 0;
  private roadPhase = 0;
  private smoothedAcceleration = 0;

  constructor() {
    this.object = this.model.root;
  }

  get speed(): number {
    return Math.hypot(this.forwardSpeed, this.lateralSpeed);
  }

  get speedKmh(): number {
    return this.speed * 3.6;
  }

  /** 0..1 of top speed. */
  get speedRatio(): number {
    return Math.min(this.speed / TUNING.topSpeed, 1);
  }

  /** Angle of travel relative to the nose, positive when sliding left. */
  get slipAngle(): number {
    if (this.speed < 1 || this.forwardSpeed <= 0) return 0;
    return Math.atan2(this.lateralSpeed, this.forwardSpeed);
  }

  /** Signed cornering intensity, -1 (right) to 1 (left). */
  get cornering(): number {
    return this.lean / TUNING.maxLean;
  }

  set carryingPoha(loaded: boolean) {
    this.model.cargo.visible = loaded;
  }

  /** Places the scooter at rest. */
  spawn(x: number, z: number, heading: number): void {
    this.position.set(x, 0, z);
    this.previousPosition.copy(this.position);
    this.heading = this.previousHeading = heading;
    this.forwardSpeed = this.lateralSpeed = this.yawRate = this.steer = 0;
    this.drift = 0;
    this.render(1, 0);
  }

  /** Kicks the suspension. Strength 1 is a regular speedbreaker. */
  triggerBump(strength = 1): void {
    const s = clamp(strength, 0, 2);
    this.bobVelocity = Math.max(this.bobVelocity, 1.5 * s);
    this.jolt = Math.max(this.jolt, Math.min(s, 1));
  }

  /** World-space velocity. */
  get velocityX(): number {
    return (
      Math.sin(this.heading) * this.forwardSpeed +
      Math.cos(this.heading) * this.lateralSpeed
    );
  }

  get velocityZ(): number {
    return (
      Math.cos(this.heading) * this.forwardSpeed -
      Math.sin(this.heading) * this.lateralSpeed
    );
  }

  /**
   * Pushes the scooter out of an obstacle and removes the speed going into it,
   * so glancing hits slide along. (nx, nz) is the unit normal, pointing out;
   * (ox, oz) is the obstacle's own velocity. Returns the closing speed.
   */
  resolveContact(
    nx: number,
    nz: number,
    depth: number,
    ox = 0,
    oz = 0,
  ): number {
    this.position.x += nx * depth;
    this.position.z += nz * depth;
    let vx = this.velocityX;
    let vz = this.velocityZ;
    const along = vx * nx + vz * nz;
    const obstacle = ox * nx + oz * nz;
    const impact = obstacle - along;
    if (impact <= 0) return 0;
    // A little bounce, capped so a head-on hit shoves but never launches.
    const rebound = Math.min(obstacle + impact * 0.25, TUNING.maxKnockback);
    const push = Math.max(rebound - along, 0);
    vx += nx * push;
    vz += nz * push;
    const sin = Math.sin(this.heading);
    const cos = Math.cos(this.heading);
    this.forwardSpeed = vx * sin + vz * cos;
    this.lateralSpeed = vx * cos - vz * sin;
    if (impact > 1.5) this.triggerBump(impact / 10);
    return impact;
  }

  /** Advances physics by one fixed step. */
  step(dt: number, input: Readonly<InputState>): void {
    const T = TUNING;
    this.previousPosition.copy(this.position);
    this.previousHeading = this.heading;
    const speedBefore = this.forwardSpeed;

    this.stepDrive(dt, input);

    // Quick steering response with an even quicker return to centre.
    this.steer = approach(this.steer, input.steer, dt * (input.steer ? 7 : 10));

    const sliding = input.handbrake && this.speed > T.minDriftSpeed;
    this.drift = approach(this.drift, sliding ? 1 : 0, dt * (sliding ? 7 : 2.8));

    // No turning on the spot, sharp at town speed, calmer when flat out.
    const pace = Math.abs(this.forwardSpeed);
    const authority =
      Math.min(pace / 3.5, 1) *
      lerp(1, T.highSpeedSteer, Math.min(pace / T.topSpeed, 1));
    this.yawRate =
      -this.steer *
      T.maxYawRate *
      authority *
      (1 + T.driftYawBoost * this.drift) *
      Math.sign(this.forwardSpeed);
    const turn = this.yawRate * dt;
    this.heading += turn;

    // The nose turned but momentum did not: re-express velocity in the new
    // frame, then let tyre grip kill the sideways part.
    const sin = Math.sin(turn);
    const cos = Math.cos(turn);
    const forward = this.forwardSpeed * cos + this.lateralSpeed * sin;
    const lateral = this.lateralSpeed * cos - this.forwardSpeed * sin;
    const grip = lerp(T.grip, T.driftGrip, this.drift);
    this.lateralSpeed = lateral * Math.exp(-grip * dt);
    const energyBack =
      Math.hypot(forward, lateral) - Math.hypot(forward, this.lateralSpeed);
    this.forwardSpeed =
      forward + Math.sign(forward) * energyBack * T.slipRecovery;

    const headingSin = Math.sin(this.heading);
    const headingCos = Math.cos(this.heading);
    this.position.x +=
      (headingSin * this.forwardSpeed + headingCos * this.lateralSpeed) * dt;
    this.position.z +=
      (headingCos * this.forwardSpeed - headingSin * this.lateralSpeed) * dt;

    this.stepSuspension(dt, (this.forwardSpeed - speedBefore) / dt);

    const braking = input.brake > 0 || input.handbrake;
    this.model.tailLight.emissiveIntensity = braking ? 3.5 : 0.8;
  }

  /** Poses the model between the last two physics steps. */
  render(alpha: number, frameDt: number): void {
    const { model } = this;
    model.root.position.lerpVectors(
      this.previousPosition,
      this.position,
      alpha,
    );
    this.groundY = lerp(
      this.groundY,
      this.surfaceHeight,
      1 - Math.exp(-22 * frameDt),
    );
    model.root.position.y = this.groundY;
    model.root.rotation.y = lerp(this.previousHeading, this.heading, alpha);

    // Positive roll tips the scooter to its right, hence the sign.
    model.lean.rotation.z = -this.lean;
    model.rider.rotation.z = this.lean * 0.18;
    model.sprung.position.y = this.bob;
    model.sprung.rotation.x = this.pitch;
    model.frontFork.rotation.y = -this.steer * 0.42;
    model.handlebar.rotation.y = -this.steer * 0.24;

    const spin = (this.forwardSpeed / WHEEL_RADIUS) * frameDt;
    model.frontWheel.rotation.x += spin;
    model.rearWheel.rotation.x += spin;
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private stepDrive(dt: number, input: Readonly<InputState>): void {
    const T = TUNING;
    let v = this.forwardSpeed;
    if (input.brake > 0) {
      v =
        v > 0
          ? approach(v, 0, T.brakeForce * dt)
          : approach(v, -T.reverseSpeed, T.reverseAcceleration * dt);
    } else if (input.throttle > 0) {
      if (v < 0) {
        v = approach(v, 0, T.brakeForce * dt);
      } else {
        const headroom = 1 - (v / T.topSpeed) ** 2;
        v += T.acceleration * headroom * dt;
      }
    } else {
      v = approach(v, 0, (T.rollingFriction + T.drag * Math.abs(v)) * dt);
    }
    if (input.handbrake) {
      const force =
        input.throttle > 0 ? T.handbrakeForceOnThrottle : T.handbrakeForce;
      v = approach(v, 0, force * dt);
    }
    this.forwardSpeed = clamp(v, -T.reverseSpeed, T.topSpeed);
  }

  private stepSuspension(dt: number, acceleration: number): void {
    // Lean into the turn like a two-wheeler, with extra tilt while drifting.
    const cornering = this.forwardSpeed * this.yawRate;
    const targetLean = clamp(
      cornering * 0.016 * (1 + 0.35 * this.drift),
      -TUNING.maxLean,
      TUNING.maxLean,
    );
    this.lean += (targetLean - this.lean) * (1 - Math.exp(-9 * dt));

    // Squat under throttle, dive under brakes.
    this.smoothedAcceleration +=
      (clamp(acceleration, -25, 25) - this.smoothedAcceleration) *
      (1 - Math.exp(-8 * dt));

    // Under-damped spring, fed by bumps and a faint road texture.
    this.roadPhase += this.forwardSpeed * dt * 2.1;
    const road =
      (Math.sin(this.roadPhase) + Math.sin(this.roadPhase * 2.3) * 0.5) *
      this.speedRatio;
    this.bobVelocity += (-190 * this.bob - 11 * this.bobVelocity + road) * dt;
    this.bob = clamp(this.bob + this.bobVelocity * dt, -0.05, 0.22);
    this.pitch = -this.smoothedAcceleration * 0.0045 - this.bob * 0.6;
    this.jolt = approach(this.jolt, 0, dt * 2.8);
  }
}
