import { CylinderGeometry, SphereGeometry } from "three";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type { Point } from "@/types";
import {
  addInstances,
  addSign,
  box,
  post,
  setFrame,
  tint,
  type Placement,
  type WorldContext,
} from "./context";
import { LakeWater } from "./LakeWater";
import type { SignId } from "./SignageGenerator";

const WATER_LEVEL = -0.4;

/** The lake's shore from north to south, following the promenade's edge. */
export function lakeShore(ctx: Pick<WorldContext, "path">): Point[] {
  const { path } = ctx;
  const { lakeStart, lakeEnd } = path.marks;
  const steps = Math.round((lakeEnd - lakeStart) / 5);
  return Array.from({ length: steps + 1 }, (_, i) => {
    const s = lakeStart + ((lakeEnd - lakeStart) * i) / steps;
    const { x, z } = path.at(s, path.outerEdge(s, -1) - 0.2);
    return { x, z };
  });
}

interface WallStyle {
  top: number;
  bottom?: number;
  thickness?: number;
  color?: number;
}

/** Adds a straight wall with a matching collider. */
export function addWall(
  ctx: WorldContext,
  batch: MeshBatcher,
  a: Point,
  b: Point,
  { top, bottom = 0, thickness = 0.35, color = 0xd9c3a0 }: WallStyle,
): void {
  const length = Math.hypot(b.x - a.x, b.z - a.z);
  const x = (a.x + b.x) / 2;
  const z = (a.z + b.z) / 2;
  const yaw = Math.atan2(b.x - a.x, b.z - a.z);
  const height = top - bottom;
  // Slight overlap closes the wedge between segments on the curve.
  batch.add(
    ctx.solid,
    box(thickness, height, length + 0.12, color),
    [x, bottom + height / 2, z],
    [0, yaw, 0],
  );
  batch.add(
    ctx.solid,
    box(thickness + 0.14, 0.12, length + 0.16, 0xb5654a),
    [x, top, z],
    [0, yaw, 0],
  );
  ctx.colliders.push({ x, z, yaw, halfX: thickness / 2, halfZ: length / 2 });
}

/** Zone 3: water, parapet, benches, kiosks and lamps along the lake. */
export function buildFutala(ctx: WorldContext, westEdge: number): LakeWater {
  const { path, root } = ctx;
  const { lakeStart, lakeEnd } = path.marks;
  const shore = lakeShore(ctx);
  const north = shore[0];
  const south = shore[shore.length - 1];

  // Reaches from under the promenade to well inside the haze.
  const water = new LakeWater(560, north.z - south.z + 2);
  water.object.position.set(160 + 280, WATER_LEVEL, (north.z + south.z) / 2);
  root.add(water.object);

  const walls = new MeshBatcher();
  const parapet = { top: 0.68, bottom: -1.2 };
  const line = [{ x: westEdge, z: north.z }, ...shore, { x: westEdge, z: south.z }];
  for (let i = 1; i < line.length; i++)
    addWall(ctx, walls, line[i - 1], line[i], parapet);
  walls.build(root);

  // Benches look out over the water; lamps line the kerb between them.
  const benches: Placement[] = [];
  for (let s = lakeStart + 12; s < lakeEnd - 8; s += 18) {
    const seat = path.at(s, path.outerEdge(s, -1) + 1.1);
    benches.push({ x: seat.x, y: 0.15, z: seat.z, yaw: seat.heading - Math.PI / 2 });
    ctx.colliders.push({
      x: seat.x,
      z: seat.z,
      yaw: seat.heading - Math.PI / 2,
      halfX: 0.9,
      halfZ: 0.3,
    });
  }
  for (let s = lakeStart; s < lakeEnd; s += 18) {
    const { x, z, heading } = path.at(s, -(path.halfWidth(s) + 0.5));
    ctx.lamps.push({ x, z, yaw: heading + Math.PI / 2 });
  }
  for (let s = lakeStart + 5; s < lakeEnd; s += 13) {
    const { x, z } = path.at(s, path.outerEdge(s, 1) + 2 + ctx.random() * 3);
    ctx.trees.push({ x, z });
  }
  const bench = new MeshBatcher()
    .add(ctx.solid, box(1.8, 0.08, 0.5, 0x8a5433), [0, 0.46, 0])
    .add(ctx.solid, box(1.8, 0.5, 0.07, 0x8a5433), [0, 0.76, -0.27], [-0.15, 0, 0])
    .add(ctx.solid, box(0.1, 0.46, 0.46, 0x4a4b4c), [-0.7, 0.23, 0])
    .add(ctx.solid, box(0.1, 0.46, 0.46, 0x4a4b4c), [0.7, 0.23, 0])
    .merge();
  addInstances(root, bench, ctx.solid, benches);

  const kiosks = new MeshBatcher();
  const span = lakeEnd - lakeStart;
  const stalls: readonly (readonly [number, SignId, number])[] = [
    [0.17, "tarriPoha", 0xe4572e],
    [0.44, "chai", 0x1f8a83],
    [0.68, "barfi", 0xf2b01e],
    [0.88, "paan", 0x4a8f3c],
  ];
  for (const [fraction, sign, color] of stalls) {
    const s = lakeStart + span * fraction;
    const spot = path.at(s, path.outerEdge(s, -1) + 1.7);
    addKiosk(ctx, kiosks, spot, spot.heading + Math.PI / 2, sign, color);
  }
  kiosks.build(root);
  return water;
}

/** Food stall whose counter faces local +Z; stands at footpath height. */
export function addKiosk(
  ctx: WorldContext,
  batch: MeshBatcher,
  { x, z }: Point,
  yaw: number,
  sign: SignId,
  color: number,
): void {
  const { solid } = ctx;
  setFrame(batch, x, z, yaw);
  batch.add(solid, box(3, 1.05, 1.5, color), [0, 0.68, 0]);
  batch.add(solid, box(3.2, 0.08, 1.8, 0xd8d4cc), [0, 1.24, 0.05]);
  for (const px of [-1.45, 1.45])
    for (const pz of [-0.7, 0.8])
      batch.add(solid, post(0.04, 2.6, 0x6b6f72, 6), [px, 1.45, pz]);
  batch.add(solid, box(3.6, 0.08, 2.5, color), [0, 2.75, 0.2], [0.12, 0, 0]);
  batch.add(solid, box(2.9, 1.4, 0.06, 0x5b3b24), [0, 1.95, -0.7]);
  // Steel pot, kettle and glasses on the counter.
  batch.add(solid, tint(new CylinderGeometry(0.3, 0.24, 0.32, 12), 0xc6cacd), [-0.8, 1.44, 0]);
  batch.add(solid, tint(new CylinderGeometry(0.26, 0.26, 0.05, 12), 0xc2401c), [-0.8, 1.61, 0]);
  batch.add(solid, tint(new SphereGeometry(0.19, 10, 8), 0x9aa0a3), [0.1, 1.44, -0.1]);
  for (let i = 0; i < 4; i++)
    batch.add(solid, post(0.045, 0.13, 0xc98a45, 8), [0.6 + i * 0.16, 1.35, 0.3]);
  addSign(ctx, batch, sign, 3, [0, 3.35, 1.1]);
  batch.frame.identity();
  ctx.colliders.push({ x, z, yaw, halfX: 1.55, halfZ: 0.85 });
}
