import {
  ExtrudeGeometry,
  Group,
  Material,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Shape,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { METRO_Z } from "@/world/cityPlan";
import { box, post, tint } from "@/world/context";
import { RAIL_HEIGHT } from "@/world/viaduct";

/** Seconds from one end of the line to the other, and waiting there. */
const TRAVEL = 21;
const DWELL = 4;
/** Share of the journey spent speeding up, and again slowing down. */
const EASE = 0.22;
/** Turning points of the train's middle, both lost in the haze. */
const EAST = -215;
const WEST = 345;

const COACH = { length: 16.4, gap: 0.7, width: 2.9, height: 3.5 };
const SILVER = 0xe9edf0;
const TEAL = 0x0fa3a0;
const BLUE = 0x1d5fae;
const GLASS = 0x1c2b36;

/** Three-coach Maha Metro train shuttling along the viaduct. */
export class MahaMetro {
  readonly object = new Group();
  private time = 0;

  constructor() {
    const solid = new MeshLambertMaterial({ vertexColors: true });
    const glow = new MeshBasicMaterial({ vertexColors: true });
    const batch = new MeshBatcher();
    const pitch = COACH.length + COACH.gap;
    for (const place of [-1, 0, 1]) addCoach(batch, solid, glow, place * pitch, place);
    for (const side of [-0.5, 0.5])
      batch.add(solid, box(COACH.gap + 0.2, 2.6, 2.2, 0x33383b), [side * pitch, 2, 0]);
    // Pantograph reaching for the overhead wire.
    batch.add(solid, box(1.5, 0.05, 0.05, 0x3a4044), [0.5, 4.28, 0], [0, 0, 0.6]);
    batch.add(solid, box(0.06, 0.05, 1.7, 0x3a4044), [1.1, 4.62, 0]);
    batch.build(this.object);
    this.object.position.set(EAST, RAIL_HEIGHT, METRO_Z);
  }

  update(dt: number): void {
    const leg = TRAVEL + DWELL;
    this.time = (this.time + dt) % (leg * 2);
    const outbound = this.time < leg;
    const progress = cruise(Math.min((this.time % leg) / TRAVEL, 1));
    this.object.position.x =
      EAST + (WEST - EAST) * (outbound ? progress : 1 - progress);
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }
}

/** 0..1 at constant speed, apart from smooth starts and stops. */
function cruise(t: number): number {
  const top = 1 / (1 - EASE);
  if (t < EASE) return (top * t * t) / (2 * EASE);
  if (t > 1 - EASE) return 1 - (top * (1 - t) * (1 - t)) / (2 * EASE);
  return top * (t - EASE / 2);
}

/** @param end -1 or 1 for a coach with a driver's cab there, else 0. */
function addCoach(
  batch: MeshBatcher,
  solid: Material,
  glow: Material,
  x: number,
  end: number,
): void {
  const { length, width, height } = COACH;
  const half = width / 2;
  // Rounded-roof cross-section, pulled along the track.
  const section = new Shape()
    .moveTo(-half, 0.45)
    .lineTo(half, 0.45)
    .lineTo(half, height - 0.6)
    .quadraticCurveTo(half, height, half - 0.75, height)
    .lineTo(0.75 - half, height)
    .quadraticCurveTo(-half, height, -half, height - 0.6);
  const shell = new ExtrudeGeometry(section, {
    depth: length,
    bevelEnabled: false,
    curveSegments: 5,
  });
  batch.add(solid, tint(shell, SILVER), [x - length / 2, 0, 0], [0, Math.PI / 2, 0]);
  batch.add(solid, box(length - 1, 0.5, 2.1, 0x30363a), [x, 0.25, 0]);
  batch.add(solid, box(5, 0.3, 1.7, 0xc3cacd), [x - end * 1.5, height + 0.12, 0]);
  for (const side of [-1, 1]) {
    const face = side * (half + 0.012);
    batch.add(solid, box(length - 1.2, 0.95, 0.03, GLASS), [x, 2.25, face]);
    batch.add(solid, box(length, 0.3, 0.03, TEAL), [x, 1.35, face]);
    batch.add(solid, box(length, 0.12, 0.03, BLUE), [x, 1.1, face]);
    // Lit cabin showing through the upper part of the windows.
    batch.add(glow, box(length - 1.6, 0.16, 0.03, 0xffe6b8), [x, 2.56, face + side * 0.01]);
    for (const door of [-5, 0, 5]) {
      batch.add(solid, box(1.5, 2.2, 0.03, 0xf8fafb), [x + door, 1.75, face + side * 0.015]);
      for (const leaf of [-0.36, 0.36])
        batch.add(solid, box(0.5, 0.9, 0.03, GLASS), [x + door + leaf, 2.2, face + side * 0.03]);
    }
  }
  if (end === 0) return;
  // Raked cab: a dark windscreen above a teal chin with bright headlights.
  const nose = x + (end * length) / 2;
  batch.add(solid, box(0.7, 1.5, width - 0.16, GLASS), [nose, 2.4, 0], [0, 0, end * 0.2]);
  batch.add(solid, box(0.75, 0.95, width - 0.06, TEAL), [nose + end * 0.12, 1.05, 0]);
  batch.add(glow, box(0.05, 0.22, 1.5, 0xffb03a), [nose + end * 0.24, 3.02, 0], [0, 0, end * 0.2]);
  for (const side of [-1, 1])
    batch.add(
      glow,
      post(0.17, 0.06, 0xfff6dc, 12),
      [nose + end * 0.51, 1.12, side * 1.02],
      [0, 0, Math.PI / 2],
    );
}
