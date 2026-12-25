import {
  CylinderGeometry,
  MeshBasicMaterial,
  SphereGeometry,
  TorusGeometry,
} from "three";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type { Point } from "@/types";
import type { BuildingKit } from "./buildings";
import { LAKE } from "./cityPlan";
import {
  addCopies,
  addInstances,
  addSign,
  alongRoad,
  box,
  isFree,
  post,
  setFrame,
  tint,
  type Placement,
  type WorldContext,
} from "./context";
import { LakeFountains } from "./LakeFountains";
import { LakeWater } from "./LakeWater";
import type { CityRoad, RoadNetwork } from "./RoadNetwork";
import { SHOP_SIGNS, type SignId } from "./SignageGenerator";

const WATER_LEVEL = -0.4;

interface LakeStretch {
  road: CityRoad;
  from: number;
  to: number;
}

/** The two roads along the water, and which part of each is lakefront. */
function lakefront(network: RoadNetwork): [LakeStretch, LakeStretch] {
  const north = network.road("lakeNorth");
  const south = network.road("lakeSouth");
  return [
    { road: north, from: north.nearest(326, LAKE.north).s, to: north.length },
    { road: south, from: 0, to: south.nearest(326, LAKE.south).s },
  ];
}

/** The lake's shore from north to south, following the promenade's edge. */
export function lakeShore(network: RoadNetwork): Point[] {
  return lakefront(network).flatMap(({ road, from, to }) => {
    const steps = Math.round((to - from) / 5);
    return Array.from({ length: steps + 1 }, (_, i) => {
      const s = from + ((to - from) * i) / steps;
      const { x, z } = road.at(s, road.outerEdge(s, -1) - 0.2);
      return { x, z };
    });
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

/** Moving parts of the lake. */
export interface Lake {
  update(dt: number): void;
}

/** Zone C: the lake, its fountains and the promenade. */
export function buildFutala(
  ctx: WorldContext,
  kit: BuildingKit,
  westEdge: number,
): Lake {
  const { network, root, solid, city } = ctx;
  const shore = lakeShore(network);
  const north = shore[0];
  const south = shore[shore.length - 1];

  // Reaches from under the promenade to well inside the haze.
  const water = new LakeWater(560, north.z - south.z + 2);
  water.object.position.set(290 + 280, WATER_LEVEL, (north.z + south.z) / 2);
  root.add(water.object);
  const jets = [105, 78, 51, 24, 0, -24, -51, -78].map((z, i) => ({
    x: 352 + Math.sin(i * 1.1) * 4,
    z,
    height: z === 0 ? 17 : 9 + (i % 2) * 3,
  }));
  const fountains = new LakeFountains(jets, WATER_LEVEL, ctx.random);
  root.add(fountains.object);
  const float = new MeshBatcher()
    .add(solid, tint(new TorusGeometry(1.3, 0.16, 6, 20), 0x3d474c), [0, 0, 0], [Math.PI / 2, 0, 0])
    .add(solid, post(0.22, 0.7, 0xc9ced1), [0, 0.2, 0])
    .merge();
  addCopies(ctx, float, jets.map(({ x, z }) => ({ x, z, y: WATER_LEVEL })));

  const parapet = { top: 0.68, bottom: -1.2 };
  const line = [{ x: westEdge, z: north.z }, ...shore, { x: westEdge, z: south.z }];
  for (let i = 1; i < line.length; i++)
    addWall(ctx, city, line[i - 1], line[i], parapet);

  const stalls: readonly (readonly [0 | 1, number, SignId, number])[] = [
    [0, 0.12, "tarriPoha", 0xe4572e],
    [0, 0.5, "iceCream", 0xe77a9b],
    [0, 0.82, "chai", 0x1f8a83],
    [1, 0.3, "barfi", 0xf2b01e],
    [1, 0.62, "saoji", 0x8c2a1c],
    [1, 0.9, "paan", 0x4a8f3c],
  ];
  const stretches = lakefront(network);
  for (const [which, fraction, sign, color] of stalls) {
    const { road, from, to } = stretches[which];
    const s = from + (to - from) * fraction;
    const spot = road.at(s, road.outerEdge(s, -1) + 1.7);
    addKiosk(ctx, spot, spot.heading + Math.PI / 2, sign, color);
  }
  for (const stretch of stretches) furnish(ctx, stretch);

  // The road curves away from the water toward Samvidhan Square.
  const inland = network.road("lakeSouth");
  const row = { floors: [1, 3], gaps: 0.2, shops: SHOP_SIGNS } as const;
  kit.row(inland, { ...row, side: -1, from: 205, setback: 1 });
  kit.row(inland, { ...row, side: 1, from: 318, setback: 1 });
  ctx.lamps.push(...alongRoad(inland, 1, inland.halfWidth + 0.5, 30, 170));

  return {
    update(dt) {
      water.update(dt);
      fountains.update(dt);
    },
  };
}

/** Benches, stepped seating, trees and light arches along one stretch. */
function furnish(ctx: WorldContext, { road, from, to }: LakeStretch): void {
  const { solid, colliders, trees } = ctx;
  const benches: Placement[] = [];
  const steps: Placement[] = [];
  const arches: Placement[] = [];
  const edge = Math.abs(road.outerEdge(to, 1));
  for (let s = from + 6; s < to - 4; s += 12) {
    const seat = road.at(s, road.outerEdge(s, -1) + 1.1);
    const yaw = seat.heading - Math.PI / 2;
    if (!isFree(ctx, seat.x, seat.z, 1.2)) continue;
    benches.push({ x: seat.x, y: 0.15, z: seat.z, yaw });
    colliders.push({ x: seat.x, z: seat.z, yaw, halfX: 0.9, halfZ: 0.3 });
  }
  // Ghat-style steps on the land side, facing the sunset.
  for (let s = from + 14; s < to - 14; s += 6.1) {
    const { x, z, heading } = road.at(s, edge + 1.8);
    if (Math.floor(s / 40) % 3 === 2) {
      trees.push({ x, z, scale: 1 });
      continue;
    }
    const yaw = heading - Math.PI / 2;
    steps.push({ x, z, yaw });
    colliders.push({ x, z, yaw, halfX: 3, halfZ: 1.4 });
    const tree = road.at(s, edge + 6 + ctx.random() * 3);
    trees.push({ x: tree.x, z: tree.z });
  }
  for (let s = from + 16; s < to - 6; s += 34) {
    const { x, z, heading } = road.at(s);
    arches.push({ x, z, yaw: heading });
    for (const side of [1, -1]) {
      const foot = road.at(s, side * (road.halfWidth + 0.6));
      colliders.push({ x: foot.x, z: foot.z, radius: 0.2 });
    }
  }

  const bench = new MeshBatcher()
    .add(solid, box(1.8, 0.08, 0.5, 0x8a5433), [0, 0.46, 0])
    .add(solid, box(1.8, 0.5, 0.07, 0x8a5433), [0, 0.76, -0.27], [-0.15, 0, 0])
    .add(solid, box(0.1, 0.46, 0.46, 0x4a4b4c), [-0.7, 0.23, 0])
    .add(solid, box(0.1, 0.46, 0.46, 0x4a4b4c), [0.7, 0.23, 0])
    .merge();
  addCopies(ctx, bench, benches);

  const flight = new MeshBatcher();
  [0xd9b48a, 0xcfa377, 0xc59468].forEach((color, i) =>
    flight.add(solid, box(6, 0.42 * (i + 1), 0.95, color), [0, 0.21 * (i + 1), 0.95 - i * 0.95]),
  );
  addCopies(ctx, flight.merge(), steps);
  addArches(ctx, arches, road.halfWidth + 0.6);
}

/** Slim steel arches over the road, with a glowing strip underneath. */
function addArches(
  ctx: WorldContext,
  arches: readonly Placement[],
  radius: number,
): void {
  const { root, solid } = ctx;
  const rise = 6.4;
  const hoop = (tube: number, size: number, color: number) =>
    tint(new TorusGeometry(size, tube, 5, 28, Math.PI), color)
      .scale(1, rise / radius, 1)
      .translate(0, 1.2, 0);
  const frame = new MeshBatcher().add(solid, hoop(0.13, radius, 0xdfe5e8));
  for (const side of [-1, 1])
    frame.add(solid, post(0.14, 1.2, 0xdfe5e8), [side * radius, 0.6, 0]);
  addCopies(ctx, frame.merge(), arches);
  addInstances(
    root,
    hoop(0.06, radius - 0.2, 0xffffff),
    new MeshBasicMaterial({ color: 0xaef4ff }),
    arches,
    { castShadow: false, receiveShadow: false },
  );
  addInstances(
    root,
    hoop(0.05, radius + 0.17, 0xffffff),
    new MeshBasicMaterial({ color: 0xffb35c }),
    arches,
    { castShadow: false, receiveShadow: false },
  );
}

/** Food stall whose counter faces local +Z; stands at footpath height. */
export function addKiosk(
  ctx: WorldContext,
  { x, z }: Point,
  yaw: number,
  sign: SignId,
  color: number,
): void {
  const { solid, city: batch } = ctx;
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
