import { PerspectiveCamera, Vector3 } from "three";
import type { Scooter } from "@/entities/Scooter";
import { clamp, lerp, Spring } from "./math";

/** Free distance from a point along a horizontal direction. */
export type Clearance = (
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  maxDistance: number,
) => number;

const BASE_FOV = 58;
/** Extra looks to either side of the camera, to see a corner coming. */
const WHISKERS = [-0.3, 0.3];
/** Where a wall behind leaves the camera: above the rider, under awnings. */
const OVERHEAD = 2.45;

/** Part of the wanted distance to use, 0 to 1: dips quickly, eases back. */
export function easeRoom(room: number, limit: number, dt: number): number {
  const rate = limit < room ? 10 : 3;
  return room + (limit - room) * (1 - Math.exp(-rate * dt));
}

/** Spring-damped follow camera that conveys speed, cornering and drift. */
export class ChaseCamera {
  readonly camera = new PerspectiveCamera(BASE_FOV, 1, 0.3, 700);

  private readonly yaw = new Spring(0, 0.26);
  private readonly distance = new Spring(4.6, 0.45);
  private readonly fov = new Spring(BASE_FOV, 0.4);
  private readonly roll = new Spring(0, 0.28);
  private readonly target = new Vector3();
  private readonly calm: boolean;
  /** Part of the wanted distance that walls leave, 0 to 1. */
  private room = 1;
  private portraitFov = 0;
  private time = 0;

  constructor(
    private readonly clearance: Clearance,
    private readonly pillarClearance: Clearance,
  ) {
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    // Field of view is vertical, so phones held upright need extra width.
    this.portraitFov = aspect < 1 ? (1 - aspect) * 22 : 0;
    this.camera.updateProjectionMatrix();
  }

  /** Slow orbit shown behind the start overlay. */
  orbit(scooter: Scooter, dt: number): void {
    this.time += dt;
    const angle = scooter.object.rotation.y + 2.5 + (this.calm ? 0 : Math.sin(this.time * 0.15) * 0.6);
    this.place(scooter, angle, 4.4, 1.5, 0.8, 0, dt);
    // The chase springs take over from wherever the orbit left off.
    this.yaw.value = angle - Math.PI;
    this.distance.value = 4.4;
  }

  /** Cuts straight to behind the scooter, after a respawn. */
  snapBehind(heading: number): void {
    this.yaw.value = heading;
    this.yaw.velocity = 0;
    this.room = 1;
  }

  follow(scooter: Scooter, dt: number): void {
    this.time += dt;
    const heading = scooter.object.rotation.y;
    const speed = scooter.speedRatio;

    // Drifting: swing toward the direction of travel to show the side.
    const slip = clamp(scooter.slipAngle, -0.9, 0.9) * 0.45;
    const yaw = this.yaw.update(heading + slip, dt);
    const distance = this.distance.update(lerp(4.4, 6.4, speed * speed), dt);
    const tilt = scooter.cornering * (0.025 + 0.06 * scooter.drift);
    const roll = this.roll.update(this.calm ? 0 : tilt, dt);

    const height = 1.95 + (distance - 4.4) * 0.22;
    this.place(scooter, yaw + Math.PI, distance, height, 1.05, roll, dt);

    if (!this.calm && scooter.jolt > 0) {
      const shake = scooter.jolt * scooter.jolt * 0.09;
      this.camera.position.y += Math.sin(this.time * 61) * shake;
      this.camera.position.x += Math.sin(this.time * 47) * shake * 0.5;
    }

    this.camera.fov = this.fov.update(
      BASE_FOV + this.portraitFov + speed * speed * 12,
      dt,
    );
    this.camera.updateProjectionMatrix();
  }

  /** Puts the camera at `angle` around the scooter, looking just ahead. */
  private place(
    scooter: Scooter,
    angle: number,
    distance: number,
    height: number,
    lookHeight: number,
    roll: number,
    dt: number,
  ): void {
    const { position } = scooter.object;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    const free = this.freeRoom(position, angle, distance);
    let limit = free;
    for (const side of WHISKERS)
      limit = Math.min(limit, this.freeRoom(position, angle + side, distance) * 1.25);
    // Gliding in early keeps the picture calm; the wall itself is absolute.
    const { x, z } = position;
    const goal = this.pillarClearance(x, z, sin, cos, distance * limit) / distance;
    const eased = Math.min(easeRoom(this.room, goal, dt), free);
    const reach = this.pillarClearance(x, z, sin, cos, distance * eased);
    this.room = reach / distance;
    this.camera.position.set(
      position.x + sin * reach,
      lerp(OVERHEAD, height, this.room),
      position.z + cos * reach,
    );
    this.target.set(position.x - sin * 1.2, lookHeight, position.z - cos * 1.2);
    this.camera.lookAt(this.target);
    this.camera.rotateZ(roll);
  }

  private freeRoom(from: Vector3, angle: number, distance: number): number {
    const { x, z } = from;
    return this.clearance(x, z, Math.sin(angle), Math.cos(angle), distance) / distance;
  }
}
