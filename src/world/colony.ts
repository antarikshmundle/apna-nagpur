import {
  CylinderGeometry,
  IcosahedronGeometry,
  MeshLambertMaterial,
  PlaneGeometry,
} from "three";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type { BoxCollider } from "@/types";
import {
  box,
  post,
  setFrame,
  tint,
  type Placement,
  type WorldContext,
} from "./context";
import type { CityRoad } from "./RoadNetwork";

/** Plot and house sizes in metres: half width along the road, half depth. */
const PLOT = { halfX: 4.8, halfZ: 6.5 };
const HOUSE = { halfX: 4.2, halfZ: 4.25 };
/** The house stands this far back from the middle of its plot. */
const HOUSE_BACK = 1.25;

/** Top of the paving. */
const YARD = 0.05;
const PLINTH = 0.45;
const STOREY = 3;
const SLAB = 0.15;
const PARAPET = 0.85;
const WALL_TOP = 1.5;
const WALL_THICKNESS = 0.2;

const CONCRETE = 0xb9b2a6;
const TERRACE = 0xa39c90;
const PAVING = 0xb8a288;
const TIMBER = 0x5c4a3a;
const FRAME = 0xf1ece0;
const STEEL = 0x4a5257;
const RUST = 0x8a4a2b;
const TANK_BLACK = 0x1f2224;
const TANK_BLUE = 0x2a67a8;
const TERRACOTTA = 0xa8573a;
const LEAF = 0x4f7a34;
const RUBBER = 0x1b1c1e;
const BARK = 0x6e5440;

/** Neem trees around the plots, clear of the lanes in between. */
const NEEMS: readonly Placement[] = [
  { x: 283, z: 126, scale: 1 },
  { x: 280, z: 88, scale: 1.1 },
  { x: 272, z: 122, scale: 1.2 },
  { x: 270, z: 104, scale: 1.05 },
  { x: 272, z: 144, scale: 1.15 },
];
/** The old tree behind the porch house. */
const BANYAN = { x: 277, z: 130, radius: 0.9 };

type Face = "front" | "back" | "left" | "right";
type Vec3 = [x: number, y: number, z: number];

interface PlotSpec {
  /** Metres along lakeNorth, and from its centre line to the front wall. */
  s: number;
  front: number;
  /** Colours of the compound wall, its coping and the gate. */
  wall: number;
  coping: number;
  gate: number;
  /** Middle of the gate along the front wall; +X is the way the road runs. */
  gateX: number;
  /** Has a streetlight standing in the front corner of its wall. */
  lit?: boolean;
  build: (kit: HouseKit) => void;
}

/**
 * Four plots facing Futala Lake. They keep every view of the fountains, the
 * water and the stupa open, and leave lanes of 5 m or more in between.
 */
const PLOTS: readonly PlotSpec[] = [
  { s: 212, front: 29.8, wall: 0xe9dcc0, coping: 0x9c5a44, gate: 0x2f4a3c, gateX: 2.4, build: buildCreamHouse },
  { s: 232, front: 17, wall: 0xd3bba8, coping: 0x7d5a4c, gate: 0x26292c, gateX: -2.1, lit: true, build: buildPorchHouse },
  { s: 250, front: 21.8, wall: 0xc9cfcc, coping: 0x6f8492, gate: 0x3b5b77, gateX: 2.2, lit: true, build: buildUnfinishedHouse },
  { s: 264, front: 21, wall: 0xd5dcc4, coping: 0x6f7f5a, gate: 0x5a3a28, gateX: -2.3, build: buildStaircaseHouse },
];

/**
 * A small residential colony on the land side of the lake road. Returns its
 * streetlights, which are part of the walls and so no obstacles themselves.
 */
export function buildColony(ctx: WorldContext): Placement[] {
  const road = ctx.network.road("lakeNorth");
  // Its own material, so that windows can be made to glow after dark.
  const glass = new MeshLambertMaterial({ color: 0x3a5260, emissive: 0x000000 });
  const panes = new MeshBatcher();
  const lights: Placement[] = [];
  for (const spec of PLOTS) {
    const plot = placeBox(road, spec.s, spec.front + PLOT.halfZ, PLOT);
    const house = placeBox(
      road,
      spec.s,
      spec.front + PLOT.halfZ + HOUSE_BACK,
      HOUSE,
    );
    // The whole plot is solid, so nobody can get trapped in a front yard.
    ctx.colliders.push(plot, { ...house, tall: true });

    setFrame(ctx.city, plot.x, plot.z, plot.yaw);
    addCompound(ctx, spec);
    if (spec.lit) lights.push(cornerOf(plot));
    setFrame(ctx.city, house.x, house.z, house.yaw);
    setFrame(panes, house.x, house.z, house.yaw);
    spec.build(new HouseKit(ctx, panes, glass, house));
  }
  ctx.city.frame.identity();
  // One mesh for all panes; the walls behind them already throw the shadow.
  panes.build(ctx.root, false);

  ctx.trees.push(...NEEMS);
  addBanyan(ctx);
  return lights;
}

/** Middle of the wall's front corner, on the side the road comes from. */
function cornerOf({ x, z, yaw, halfX, halfZ }: BoxCollider): Placement {
  const u = WALL_THICKNESS - halfX;
  const v = halfZ - WALL_THICKNESS;
  return {
    x: x + u * Math.cos(yaw) + v * Math.sin(yaw),
    z: z - u * Math.sin(yaw) + v * Math.cos(yaw),
    yaw,
  };
}

/** Broad crown over a thick trunk wrapped in its own hanging roots. */
function addBanyan({ city, solid, colliders }: WorldContext): void {
  const { x, z, radius } = BANYAN;
  setFrame(city, x, z, 0.4);
  city.add(solid, tint(new CylinderGeometry(0.5, 0.72, 4.2, 9), BARK), [0, 2.1, 0]);
  for (let i = 0; i < 7; i++) {
    const angle = i * 0.9;
    const out = 0.62 + (i % 3) * 0.08;
    const at: Vec3 = [Math.sin(angle) * out, 1.9, Math.cos(angle) * out];
    city.add(solid, post(0.1, 3.8, i % 2 ? BARK : 0x836750, 5), at);
  }
  const clumps = [
    [0, 6.1, 0, 3.1, 0x4a6b2e],
    [2.6, 5.3, 0.7, 2.4, 0x55762f],
    [-2.4, 5.4, 1.1, 2.5, 0x44632b],
    [0.6, 5.2, -2.7, 2.3, 0x4f7030],
    [-0.4, 5.1, 2.8, 2.2, 0x5b7c35],
  ] as const;
  for (const [cx, cy, cz, size, color] of clumps) {
    const leaves = tint(new IcosahedronGeometry(size, 1), color);
    leaves.scale(1, 0.72, 1).computeVertexNormals(); // Faceted, like the neems.
    city.add(solid, leaves, [cx, cy, cz], [0, cx, 0]);
  }
  // Aerial roots end above the heads of riders.
  for (const [rx, rz] of [[2.3, 1.2], [-2, 1.8], [1.2, -2.3], [-2.2, -0.6]])
    city.add(solid, post(0.05, 1.4, BARK, 4), [rx, 3.8, rz]);
  city.frame.identity();
  colliders.push({ x, z, radius, tall: true });
}

/** Box beside the road, with its local +Z facing it. */
function placeBox(
  road: CityRoad,
  s: number,
  offset: number,
  { halfX, halfZ }: { halfX: number; halfZ: number },
): BoxCollider {
  const { x, z, heading } = road.at(s, offset);
  return { x, z, yaw: heading - Math.PI / 2, halfX, halfZ };
}

/** Paved yard, boundary wall and a closed pair of gates. */
function addCompound(
  { city, solid }: WorldContext,
  { wall, coping, gate, gateX }: PlotSpec,
): void {
  const { halfX, halfZ } = PLOT;
  const block = (w: number, h: number, d: number, color: number, at: Vec3) =>
    city.add(solid, box(w, h, d, color), [at[0], at[1] + h / 2, at[2]]);
  block(halfX * 2 - 0.2, YARD, halfZ * 2 - 0.2, PAVING, [0, 0, 0]);

  // Outer faces lie exactly on the collider's edge.
  const inset = WALL_THICKNESS / 2;
  const body = WALL_TOP - 0.1;
  const stretch = (w: number, d: number, x: number, z: number) => {
    block(w, body, d, wall, [x, 0, z]);
    block(w, 0.1, d, coping, [x, body, z]);
  };
  const side = halfZ * 2 - WALL_THICKNESS * 2;
  for (const sign of [-1, 1])
    stretch(WALL_THICKNESS, side, sign * (halfX - inset), 0);
  stretch(halfX * 2, WALL_THICKNESS, 0, inset - halfZ);

  const front = halfZ - inset;
  const halfGate = 1.35;
  const pillar = 0.36;
  const left = gateX - halfGate - pillar + halfX;
  const right = halfX - (gateX + halfGate + pillar);
  stretch(left, WALL_THICKNESS, left / 2 - halfX, front);
  stretch(right, WALL_THICKNESS, halfX - right / 2, front);
  for (const sign of [-1, 1]) {
    const x = gateX + sign * (halfGate + pillar / 2);
    block(pillar, WALL_TOP + 0.05, pillar, wall, [x, 0, halfZ - pillar / 2]);
    block(pillar, 0.1, pillar, coping, [x, WALL_TOP + 0.05, halfZ - pillar / 2]);
    // One steel leaf with upright ribs and a pale middle rail.
    const leaf = gateX + (sign * halfGate) / 2;
    block(halfGate - 0.04, 1.2, 0.05, gate, [leaf, 0.1, front]);
    for (let i = -1.5; i <= 1.5; i++)
      block(0.05, 1.32, 0.09, STEEL, [leaf + i * 0.32, 0.08, front]);
    block(halfGate - 0.08, 0.07, 0.11, FRAME, [leaf, 0.75, front]);
  }
}

/** Building parts, placed in the frame of one house: +Z is its street side. */
class HouseKit {
  /** Main block of the house, which doors and windows are set into. */
  private x = 0;
  private halfX = 4.1;
  private readonly halfZ = 4.15;

  constructor(
    private readonly ctx: WorldContext,
    private readonly panes: MeshBatcher,
    private readonly glass: MeshLambertMaterial,
    private readonly footprint: BoxCollider,
  ) {}

  /** A box given by its size and the middle of its underside. */
  block(w: number, h: number, d: number, color: number, [x, y, z]: Vec3): void {
    this.ctx.city.add(this.ctx.solid, box(w, h, d, color), [x, y + h / 2, z]);
  }

  /** Plinth, storeys with a slab line, flat roof and parapet. */
  shell(
    storeys: number,
    color: number,
    trim: number,
    { x = 0, width = 8.2, parapet = PARAPET } = {},
  ): number {
    this.x = x;
    this.halfX = width / 2;
    const depth = this.halfZ * 2;
    const roof = PLINTH + storeys * STOREY;
    this.block(width + 0.16, PLINTH, depth + 0.16, CONCRETE, [x, 0, 0]);
    this.block(width, roof - PLINTH, depth, color, [x, PLINTH, 0]);
    for (let floor = 1; floor <= storeys; floor++)
      this.block(width + 0.16, SLAB, depth + 0.16, trim, [
        x,
        PLINTH + floor * STOREY - (floor < storeys ? SLAB : 0),
        0,
      ]);
    const top = roof + SLAB;
    this.block(width - 0.3, 0.02, depth - 0.3, TERRACE, [x, top, 0]);
    for (const sign of [-1, 1]) {
      this.block(0.15, parapet, depth, color, [x + sign * (width / 2 - 0.075), top, 0]);
      this.block(width - 0.3, parapet, 0.15, color, [x, top, sign * (depth / 2 - 0.075)]);
    }
    return top;
  }

  /** Framed window with two panes under a concrete sunshade. */
  window(face: Face, u: number, floor: number, width = 1.4, height = 1.25): void {
    const y = PLINTH + floor * STOREY + 0.95;
    this.attach(face, width + 0.16, height + 0.16, 0.1, FRAME, u, y - 0.08, 0.03);
    this.attach(face, 0.07, height, 0.06, FRAME, u, y, 0.09);
    this.attach(face, width + 0.5, 0.08, 0.5, CONCRETE, u, y + height + 0.14, 0.25);
    this.pane(face, u, y, width, height);
  }

  door(u: number, floor: number, color = TIMBER): void {
    const y = PLINTH + floor * STOREY;
    this.attach("front", 1.2, 2.25, 0.1, FRAME, u, y, 0.03);
    this.attach("front", 0.98, 2.12, 0.06, color, u, y, 0.08);
    if (floor > 0) return;
    this.attach("front", 1.9, 0.08, 0.7, CONCRETE, u, y + 2.4, 0.35);
    this.attach("front", 1.7, PLINTH * 0.66, 0.4, CONCRETE, u, 0, 0.25);
    this.attach("front", 1.7, PLINTH * 0.33, 0.8, CONCRETE, u, 0, 0.45);
  }

  /** Slab with a waist-high front; `open` ones have steel rails instead. */
  balcony(u: number, width: number, depth: number, color: number, open = false): void {
    const y = PLINTH + STOREY - SLAB;
    this.attach("front", width, SLAB, depth, CONCRETE, u, y, depth / 2);
    const floor = y + SLAB;
    if (open) {
      const posts = Math.round(width / 0.9);
      for (let i = 0; i <= posts; i++)
        this.attach("front", 0.05, 0.95, 0.05, STEEL, u + (i / posts - 0.5) * (width - 0.06), floor, depth - 0.05);
      for (const rail of [0.3, 0.6, 0.93])
        this.attach("front", width, 0.05, 0.06, STEEL, u, floor + rail, depth - 0.05);
    } else {
      this.attach("front", width, 0.8, 0.1, color, u, floor, depth - 0.05);
      this.attach("front", width, 0.08, 0.16, CONCRETE, u, floor + 0.8, depth - 0.08);
    }
    for (const sign of [-1, 1])
      this.attach("front", 0.08, 0.88, depth - 0.1, open ? STEEL : color, u + sign * (width / 2 - 0.04), floor, (depth - 0.1) / 2);
  }

  /** Balcony resting on two columns, with room for a car below. */
  porch(u: number, width: number, depth: number, color: number): void {
    this.balcony(u, width, depth, color);
    for (const sign of [-1, 1])
      this.attach("front", 0.28, PLINTH + STOREY - SLAB, 0.28, color, u + sign * (width / 2 - 0.2), 0, depth - 0.2);
    // Riders never get this far, but without it a camera could.
    const { x, z, yaw } = this.footprint;
    const out = this.halfZ + depth / 2;
    this.ctx.colliders.push({
      x: x + u * Math.cos(yaw) + out * Math.sin(yaw),
      z: z - u * Math.sin(yaw) + out * Math.cos(yaw),
      yaw,
      halfX: width / 2,
      halfZ: depth / 2,
      tall: true,
    });
  }

  /** Plastic water tank on a low brick stand. */
  tank(x: number, z: number, roof: number, color: number): void {
    const { city, solid } = this.ctx;
    this.block(1.2, 0.35, 1.2, RUST, [x, roof, z]);
    const drum = (top: number, bottom: number, height: number, y: number) =>
      city.add(
        solid,
        tint(new CylinderGeometry(top, bottom, height, 12), color),
        [x, roof + y + height / 2, z],
      );
    drum(0.58, 0.58, 0.95, 0.35);
    drum(0.62, 0.62, 0.07, 0.78);
    drum(0.24, 0.58, 0.2, 1.3);
    drum(0.22, 0.22, 0.08, 1.5);
  }

  /** Clay pot with a small plant. */
  pot(x: number, z: number, leaf = LEAF): void {
    const { city, solid } = this.ctx;
    city.add(solid, tint(new CylinderGeometry(0.17, 0.12, 0.26, 6), TERRACOTTA), [x, YARD + 0.13, z]);
    city.add(solid, tint(new IcosahedronGeometry(0.24, 0), leaf), [x, YARD + 0.42, z]);
  }

  /** Raised masonry planter with the household's holy basil. */
  tulsi(x: number, z: number): void {
    const { city, solid } = this.ctx;
    this.block(0.7, 0.15, 0.7, FRAME, [x, YARD, z]);
    this.block(0.46, 0.55, 0.46, TERRACOTTA, [x, YARD + 0.15, z]);
    this.block(0.6, 0.12, 0.6, FRAME, [x, YARD + 0.7, z]);
    this.block(0.16, 0.2, 0.02, RUBBER, [x, YARD + 0.35, z + 0.235]);
    city.add(solid, tint(new IcosahedronGeometry(0.3, 0), 0x3f6b2f), [x, YARD + 1.02, z]);
  }

  /** Washing on a line along the yard, below the eye of a passing camera. */
  clothesline(from: number, to: number, z: number): void {
    const top = 1.58;
    for (const x of [from, to])
      this.block(0.06, top - YARD, 0.06, STEEL, [x, YARD, z]);
    this.block(to - from, 0.02, 0.02, FRAME, [(from + to) / 2, top - 0.05, z]);
    const cloths = [0xe8e2d2, 0xb5474c, 0x3f7fa6, 0xe3a63a];
    const pitch = (to - from) / cloths.length;
    cloths.forEach((color, i) => {
      const drop = i % 2 ? 0.95 : 0.7;
      this.block(pitch * 0.78, drop, 0.03, color, [from + pitch * (i + 0.5), top - 0.04 - drop, z]);
    });
  }

  /** Two-wheeler on its stand. `yaw` 0 points it at the street. */
  parked(x: number, z: number, yaw: number, paint: number, motorcycle = false): void {
    const { city, solid } = this.ctx;
    const bike = new MeshBatcher();
    const part = (w: number, h: number, d: number, color: number, at: Vec3, tilt = 0) =>
      bike.add(solid, box(w, h, d, color), at, [tilt, 0, 0]);
    const wheel = motorcycle ? 0.3 : 0.24;
    for (const along of [-0.62, 0.66])
      bike.add(
        solid,
        tint(new CylinderGeometry(wheel, wheel, 0.11, 10), RUBBER),
        [0, wheel, along],
        [0, 0, Math.PI / 2],
      );
    part(0.62, 0.05, 0.05, RUBBER, [0, 1, 0.42]);
    part(0.07, 0.72, 0.07, STEEL, [0, 0.66, 0.54], -0.3);
    if (motorcycle) {
      part(0.24, 0.34, 0.5, STEEL, [0, 0.42, 0.05]);
      part(0.28, 0.22, 0.5, paint, [0, 0.8, 0.18], -0.1);
      part(0.26, 0.1, 0.72, RUBBER, [0, 0.8, -0.42]);
      part(0.18, 0.16, 0.36, paint, [0, 0.65, -0.5]);
      part(0.1, 0.1, 0.7, 0xa9adb1, [0.16, 0.34, -0.45]);
    } else {
      part(0.34, 0.08, 0.5, paint, [0, 0.32, 0.16]);
      part(0.4, 0.62, 0.1, paint, [0, 0.62, 0.44], -0.2);
      part(0.36, 0.4, 0.82, paint, [0, 0.52, -0.46]);
      part(0.3, 0.12, 0.76, RUBBER, [0, 0.78, -0.42]);
      part(0.16, 0.06, 0.34, paint, [0, 0.53, 0.68]);
    }
    part(0.18, 0.14, 0.08, FRAME, [0, 0.93, 0.56]);
    part(0.14, 0.07, 0.04, 0xb3202a, [0, 0.66, -0.88]);
    part(0.04, 0.3, 0.04, STEEL, [-0.2, 0.15, -0.1]);
    city.add(solid, bike.merge(), [x, YARD, z], [0, yaw, 0]);
  }

  /** Box fixed to a wall of the main block, `out` metres in front of it. */
  attach(
    face: Face,
    w: number,
    h: number,
    d: number,
    color: number,
    u: number,
    y: number,
    out: number,
  ): void {
    const { position, yaw } = this.spot(face, u, y + h / 2, out);
    this.ctx.city.add(this.ctx.solid, box(w, h, d, color), position, [0, yaw, 0]);
  }

  private pane(face: Face, u: number, y: number, w: number, h: number): void {
    const { position, yaw } = this.spot(face, u, y + h / 2, 0.1);
    this.panes.add(this.glass, new PlaneGeometry(w, h), position, [0, yaw, 0]);
  }

  /** `u` runs to the right for somebody looking at that wall from outside. */
  private spot(face: Face, u: number, y: number, out: number): { position: Vec3; yaw: number } {
    const { x, halfX, halfZ } = this;
    switch (face) {
      case "front":
        return { position: [x + u, y, halfZ + out], yaw: 0 };
      case "back":
        return { position: [x - u, y, -halfZ - out], yaw: Math.PI };
      case "right":
        return { position: [x + halfX + out, y, -u], yaw: Math.PI / 2 };
      case "left":
        return { position: [x - halfX - out, y, u], yaw: -Math.PI / 2 };
    }
  }
}

/** H1: cream, with a balcony across the whole front. */
function buildCreamHouse(kit: HouseKit): void {
  const roof = kit.shell(2, 0xf0dfb8, 0xa9573c);
  kit.door(2.3, 0);
  kit.window("front", -0.2, 0);
  kit.window("front", -2.6, 0);
  kit.balcony(0, 8, 1.2, 0xe2b98a);
  kit.door(1.2, 1);
  kit.window("front", -1.6, 1, 1.9);
  for (const face of ["left", "right"] as const)
    for (const floor of [0, 1]) {
      kit.window(face, -2, floor);
      kit.window(face, 1.9, floor, 1);
    }
  kit.window("back", 0, 1);
  // Covered head of the staircase.
  kit.block(2.6, 2.1, 2.5, 0xf0dfb8, [-2.6, roof, -2.6]);
  kit.block(2.9, 0.12, 2.8, 0xa9573c, [-2.6, roof + 2.1, -2.6]);
  kit.tank(2.6, -2.4, roof, TANK_BLACK);

  kit.parked(-1.2, 6, 1.35, 0x8f2a30);
  kit.tulsi(-3.7, 6.5);
  for (const x of [-3.5, -2.8, -0.3]) kit.pot(x, 4.65);
}

/** H2: terracotta, with a terrace on top of its car porch. */
function buildPorchHouse(kit: HouseKit): void {
  const roof = kit.shell(2, 0xc79a84, 0xf0e2cc);
  kit.porch(-1.9, 3.9, 2.9, 0xf0e2cc);
  kit.door(-0.9, 0);
  kit.window("front", -2.8, 0, 1.1);
  kit.window("front", 2.3, 0, 1.9);
  kit.door(-1.9, 1, 0x64503d);
  kit.window("front", 2.3, 1, 1.9);
  // Raised strip up the front, as on many colony houses.
  kit.attach("front", 0.5, STOREY * 2 + PARAPET, 0.14, 0xf0e2cc, 0.6, PLINTH, 0.07);
  for (const face of ["left", "right"] as const)
    for (const floor of [0, 1]) {
      kit.window(face, -2.1, floor);
      kit.window(face, 1.6, floor);
    }
  kit.window("back", 0, 0);
  kit.tank(2.5, -2.5, roof, TANK_BLUE);

  kit.parked(-2.95, 5.6, 0.08, 0x27418a, true);
  for (const x of [1.3, 2, 2.7, 3.4]) kit.pot(x, 4.6, x > 2.5 ? 0xb8506a : LEAF);
}

/** H3: one storey, with column stubs waiting for the next. */
function buildUnfinishedHouse(kit: HouseKit): void {
  const roof = kit.shell(1, 0x9dbccb, 0xe8e4d8, { parapet: 0.55 });
  kit.door(0.4, 0, 0x3f6f7d);
  kit.window("front", -2.2, 0, 1.8);
  kit.window("front", 2.7, 0);
  for (const face of ["left", "right"] as const) {
    kit.window(face, -2, 0);
    kit.window(face, 1.8, 0);
  }
  kit.window("back", 1.5, 0);
  for (const x of [-3.75, 0, 3.75])
    for (const z of [-3.8, 3.8]) {
      kit.block(0.3, 1.05, 0.3, CONCRETE, [x, roof, z]);
      for (const bar of [-0.08, 0.08])
        kit.block(0.03, 0.55, 0.03, RUST, [x + bar, roof + 1.05, z + bar]);
    }
  kit.tank(-2.2, -2.2, roof, TANK_BLACK);

  kit.clothesline(-4.1, -0.8, 6.2);
  for (const x of [1.7, 3.6]) kit.pot(x, 4.65);
}

/** H4: pale green, with a staircase up the outside. */
function buildStaircaseHouse(kit: HouseKit): void {
  const wall = 0xb9cfa4;
  const roof = kit.shell(2, wall, 0x5f7d57, { x: -0.55, width: 7.1 });
  kit.balcony(-1.4, 3.8, 1.2, 0, true);
  kit.door(1.9, 0);
  kit.window("front", -1.5, 0, 1.9);
  kit.door(-0.7, 1);
  kit.window("front", -2.3, 1, 1.1);
  kit.window("front", 2, 1);
  for (const floor of [0, 1]) {
    kit.window("left", -2, floor);
    kit.window("left", 1.8, floor);
  }
  kit.window("back", 0, 1);
  kit.window("right", -1.4, 1);
  // Solid steps from the yard to a landing at the first floor.
  const steps = 14;
  const rise = (PLINTH + STOREY) / steps;
  const width = 1.05;
  const x = 3.63;
  for (let i = 0; i < steps; i++)
    kit.block(width, rise * (i + 1), 0.36, CONCRETE, [x, 0, 3.6 - i * 0.36]);
  kit.block(width, PLINTH + STOREY, 1.9, CONCRETE, [x, 0, -2.4]);
  kit.attach("right", 0.95, 2.1, 0.06, TIMBER, 2.4, PLINTH + STOREY, 0.03);
  for (const z of [-3.3, -1.5, 0.3, 2.1, 3.7]) {
    const step = Math.min(Math.max(Math.round((3.6 - z) / 0.36) + 1, 1), steps);
    kit.block(0.06, 0.9, 0.06, STEEL, [4.1, step * rise, z]);
  }
  kit.tank(-2.6, -2.5, roof, TANK_BLACK);
  kit.tank(-1, -2.5, roof, TANK_BLUE);

  kit.parked(0.6, 6.3, -1.4, 0xd8d3c6);
  for (const x of [-3.7, -3, 0.6]) kit.pot(x, 4.65, x < -3.5 ? 0xd0a03a : LEAF);
}
