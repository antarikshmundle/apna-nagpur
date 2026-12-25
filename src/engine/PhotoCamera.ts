import type { PerspectiveCamera } from "three";
import type { Scooter } from "@/entities/Scooter";
import { easeRoom, type Clearance } from "./ChaseCamera";
import { clamp } from "./math";

/** Free distance up to the metro line along a direction in the YZ plane. */
export type DeckClearance = (
  y: number,
  z: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
) => number;

/** The orbit turns around the rider's chest. */
const PIVOT_HEIGHT = 0.9;
const MIN_DISTANCE = 2.2;
const MAX_DISTANCE = 16;
const MIN_PITCH = 0.04;
const MAX_PITCH = 1.25;
const DRIFT_SPEED = 0.13;
/** Pause of the automatic orbit after the player lets go, in seconds. */
const DRIFT_DELAY = 1.6;

/**
 * Free orbit around the scooter: drag to turn, wheel or pinch to zoom. Left
 * alone it glides slowly round, ready to be recorded.
 */
export class PhotoCamera {
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly calm: boolean;
  private yaw = 0;
  private pitch = 0.25;
  private distance = 5;
  private targetYaw = 0;
  private targetPitch = 0.25;
  private targetDistance = 5;
  /** Parts of the wanted distance that the metro line and walls leave. */
  private deckRoom = 1;
  private wallRoom = 1;
  private idle = 0;

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly surface: HTMLElement,
    private readonly clearance: Clearance,
    private readonly pillarClearance: Clearance,
    private readonly deckClearance: DeckClearance,
  ) {
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** Takes over from wherever the camera currently is. */
  enter(scooter: Scooter): void {
    const { position } = scooter.object;
    const dx = this.camera.position.x - position.x;
    const dy = this.camera.position.y - position.y - PIVOT_HEIGHT;
    const dz = this.camera.position.z - position.z;
    const flat = Math.hypot(dx, dz);
    this.yaw = this.targetYaw = Math.atan2(dx, dz);
    this.pitch = this.targetPitch = clamp(Math.atan2(dy, flat), MIN_PITCH, MAX_PITCH);
    this.distance = this.targetDistance = clamp(
      Math.hypot(flat, dy),
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
    this.deckRoom = this.wallRoom = 1;
    this.idle = DRIFT_DELAY;
    const { surface } = this;
    surface.addEventListener("pointerdown", this.handleDown);
    surface.addEventListener("pointermove", this.handleMove);
    surface.addEventListener("pointerup", this.handleUp);
    surface.addEventListener("pointercancel", this.handleUp);
    surface.addEventListener("wheel", this.handleWheel, { passive: false });
  }

  /** Safe to call when not active. */
  exit(): void {
    const { surface } = this;
    surface.removeEventListener("pointerdown", this.handleDown);
    surface.removeEventListener("pointermove", this.handleMove);
    surface.removeEventListener("pointerup", this.handleUp);
    surface.removeEventListener("pointercancel", this.handleUp);
    surface.removeEventListener("wheel", this.handleWheel);
    this.pointers.clear();
  }

  update(scooter: Scooter, dt: number): void {
    if (this.pointers.size === 0) this.idle += dt;
    if (this.idle > DRIFT_DELAY && !this.calm) this.targetYaw += DRIFT_SPEED * dt;
    const ease = 1 - Math.exp(-9 * dt);
    this.yaw += (this.targetYaw - this.yaw) * ease;
    this.pitch += (this.targetPitch - this.pitch) * ease;
    this.distance += (this.targetDistance - this.distance) * ease;

    const { x, y, z } = scooter.object.position;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const rise = Math.sin(this.pitch);
    const flat = Math.cos(this.pitch);
    const pivot = y + PIVOT_HEIGHT;
    // Geometry limits at once, and lets go gently.
    const underDeck =
      this.deckClearance(pivot, z, rise, cos * flat, this.distance) /
      this.distance;
    this.deckRoom = Math.min(easeRoom(this.deckRoom, underDeck, dt), underDeck);
    const radius = this.distance * this.deckRoom;
    const wanted = flat * radius;
    const free = this.clearance(x, z, sin, cos, wanted) / wanted;
    this.wallRoom = Math.min(easeRoom(this.wallRoom, free, dt), free);
    const reach = this.pillarClearance(x, z, sin, cos, wanted * this.wallRoom);
    this.wallRoom = reach / wanted;
    // With a wall in the way, look down on the rider instead of through them.
    const above = Math.sqrt(Math.max(MIN_DISTANCE ** 2 - reach ** 2, 0));
    this.camera.position.set(
      x + sin * reach,
      pivot + Math.max(rise * radius, above),
      z + cos * reach,
    );
    this.camera.lookAt(x, pivot, z);
  }

  private readonly handleDown = (event: PointerEvent): void => {
    this.surface.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.idle = 0;
  };

  private readonly handleMove = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    const before = this.spread();
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (this.pointers.size > 1) {
      const after = this.spread();
      if (before > 0 && after > 0) this.zoom(before / after);
      return;
    }
    this.targetYaw -= dx * 0.006;
    this.targetPitch = clamp(this.targetPitch + dy * 0.004, MIN_PITCH, MAX_PITCH);
  };

  private readonly handleUp = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    this.idle = 0;
  };

  private readonly handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.zoom(Math.exp(clamp(event.deltaY, -120, 120) * 0.0012));
  };

  private zoom(factor: number): void {
    this.targetDistance = clamp(
      this.targetDistance * factor,
      MIN_DISTANCE,
      MAX_DISTANCE,
    );
  }

  /** Distance between the first two fingers. */
  private spread(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }
}
