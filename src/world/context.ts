import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  MeshLambertMaterial,
  Quaternion,
  Vector3,
} from "three";
import type { MeshBatcher } from "@/engine/MeshBatcher";
import type { BoxCollider, Collider, Point, Speedbreaker } from "@/types";
import { findContact } from "./collision";
import type { CityRoad, RoadNetwork } from "./RoadNetwork";
import { SIGN_ASPECT, type SignageGenerator, type SignId } from "./SignageGenerator";

export interface Placement {
  x: number;
  z: number;
  y?: number;
  yaw?: number;
  scale?: number | readonly [number, number, number];
  color?: number;
}

/** What each zone builder reads from and contributes to. */
export interface WorldContext {
  root: Group;
  network: RoadNetwork;
  /** Everything upright, merged into map tiles once all zones are built. */
  city: MeshBatcher;
  /** Road surfaces and paint, which cast no shadows. */
  flat: MeshBatcher;
  signs: SignageGenerator;
  /** Plain vertex-coloured material shared by all untextured props. */
  solid: MeshLambertMaterial;
  colliders: Collider[];
  speedbreakers: Speedbreaker[];
  /** Collected from every zone, then drawn as single instanced meshes. */
  lamps: Placement[];
  trees: Placement[];
  /** Seeded, so the city is identical on every visit. */
  random: () => number;
}

export function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Paints a whole geometry one colour through vertex colours. */
export function tint<T extends BufferGeometry>(geometry: T, hex: number): T {
  const { r, g, b } = new Color(hex);
  const { count } = geometry.getAttribute("position");
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([r, g, b], i * 3);
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  return geometry;
}

export const box = (w: number, h: number, d: number, color: number) =>
  tint(new BoxGeometry(w, h, d), color);

export const post = (radius: number, height: number, color: number, sides = 8) =>
  tint(new CylinderGeometry(radius, radius, height, sides), color);

export function setFrame(
  batch: MeshBatcher,
  x: number,
  z: number,
  yaw: number,
): void {
  batch.frame.makeRotationY(yaw).setPosition(x, 0, z);
}

/** Adds a sign facing +Z of the batch's frame, turned by `yaw`. */
export function addSign(
  ctx: WorldContext,
  batch: MeshBatcher,
  id: SignId,
  width: number,
  [x, y, z]: readonly [number, number, number],
  yaw = 0,
): void {
  const height = width / SIGN_ASPECT;
  const back = 0.05;
  batch.add(
    ctx.solid,
    box(width + 0.12, height + 0.12, 0.08, 0x2c2a28),
    [x - Math.sin(yaw) * back, y, z - Math.cos(yaw) * back],
    [0, yaw, 0],
  );
  batch.add(
    ctx.signs.material,
    ctx.signs.board(id, width),
    [x, y, z],
    [0, yaw, 0],
  );
}

/**
 * Overhead signs spanning the road, one for each way of travelling.
 * @param direction 1 shows `front` to riders going along the road, -1 to
 * those going against it. The others see `back`.
 */
export function addGantry(
  ctx: WorldContext,
  road: CityRoad,
  s: number,
  direction: 1 | -1,
  front: SignId,
  back: SignId,
): void {
  const batch = ctx.city;
  const { x, z, heading } = road.at(s);
  const reach = road.halfWidth + 0.9;
  setFrame(batch, x, z, heading + (direction === 1 ? Math.PI : 0));
  for (const side of [-1, 1]) {
    batch.add(ctx.solid, post(0.14, 7.2, 0x5d6468), [side * reach, 3.6, 0]);
    const foot = road.at(s, side * reach);
    ctx.colliders.push({ x: foot.x, z: foot.z, radius: 0.2 });
  }
  batch.add(ctx.solid, box(reach * 2, 0.16, 0.16, 0x5d6468), [0, 7.1, 0]);
  addSign(ctx, batch, front, 6, [0, 6.1, 0.15]);
  addSign(ctx, batch, back, 6, [0, 6.1, -0.15], Math.PI);
  batch.frame.identity();
}

/** Sign on a post at the kerb, for riders keeping left in `direction`. */
export function addRoadSign(
  ctx: WorldContext,
  road: CityRoad,
  s: number,
  direction: 1 | -1,
  id: SignId,
  width = 2.1,
): void {
  const { city, solid, colliders } = ctx;
  const foot = road.at(s, direction * (road.halfWidth + 0.9));
  if (!isFree(ctx, foot.x, foot.z, 0.3)) return;
  setFrame(city, foot.x, foot.z, foot.heading + (direction === 1 ? Math.PI : 0));
  city.add(solid, post(0.06, 2.6, 0x70777a), [0, 1.3, -0.08]);
  addSign(ctx, city, id, width, [0, 2.6, 0]);
  city.frame.identity();
  colliders.push({ x: foot.x, z: foot.z, radius: 0.12 });
}

/** Whether a circle touches nothing solid placed so far. */
export function isFree(
  { colliders }: Pick<WorldContext, "colliders">,
  x: number,
  z: number,
  radius: number,
): boolean {
  return !colliders.some((collider) => findContact(x, z, radius, collider));
}

/** Whether a box stands clear of all roads, footpaths and obstacles. */
export function fits(ctx: WorldContext, box: BoxCollider, margin = 0.1): boolean {
  const columns = Math.ceil(box.halfX);
  const rows = Math.ceil(box.halfZ);
  const sin = Math.sin(box.yaw);
  const cos = Math.cos(box.yaw);
  for (let i = -columns; i <= columns; i++)
    for (let j = -rows; j <= rows; j++) {
      const lx = (i / columns) * box.halfX;
      const lz = (j / rows) * box.halfZ;
      const x = box.x + lx * cos + lz * sin;
      const z = box.z - lx * sin + lz * cos;
      if (ctx.network.surfaceAt(x, z) !== "ground") return false;
      if (!isFree(ctx, x, z, margin)) return false;
    }
  return true;
}

/** Evenly spaced spots beside a road, facing it. */
export function alongRoad(
  road: CityRoad,
  side: 1 | -1,
  offset: number,
  spacing: number,
  from = 0,
  to = road.length,
): (Point & { yaw: number })[] {
  const spots = [];
  for (let s = from; s <= to; s += spacing) {
    const { x, z, heading } = road.at(s, side * offset);
    spots.push({ x, z, yaw: heading - side * (Math.PI / 2) });
  }
  return spots;
}

/**
 * Bakes copies of a small prop into the city's own tiles. Costs a little
 * memory but no draw calls; `addInstances` suits heavier or special props.
 */
export function addCopies(
  { city, solid }: WorldContext,
  geometry: BufferGeometry,
  placements: readonly Placement[],
): void {
  for (const { x, y = 0, z, yaw = 0, scale = 1 } of placements) {
    const size = typeof scale === "number" ? ([scale, scale, scale] as const) : scale;
    city.add(solid, geometry.clone(), [x, y, z], [0, yaw, 0], size);
  }
  geometry.dispose();
}

const UP = new Vector3(0, 1, 0);
/** Copies are grouped by district, so far-off groups can be culled. */
const INSTANCE_TILE = 150;

/** One draw call per district for any number of copies. */
export function addInstances(
  parent: Group,
  geometry: BufferGeometry,
  material: Material,
  placements: readonly Placement[],
  options: { castShadow?: boolean; receiveShadow?: boolean } = {},
): void {
  const tiles = new Map<string, Placement[]>();
  for (const placement of placements) {
    const { x, z } = placement;
    const key = `${Math.floor(x / INSTANCE_TILE)},${Math.floor(z / INSTANCE_TILE)}`;
    const tile = tiles.get(key);
    if (tile) tile.push(placement);
    else tiles.set(key, [placement]);
  }
  for (const tile of tiles.values())
    addInstancedTile(parent, geometry, material, tile, options);
}

function addInstancedTile(
  parent: Group,
  geometry: BufferGeometry,
  material: Material,
  placements: readonly Placement[],
  {
    castShadow = true,
    receiveShadow = true,
  }: { castShadow?: boolean; receiveShadow?: boolean },
): void {
  const mesh = new InstancedMesh(geometry, material, placements.length);
  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const position = new Vector3();
  const scale = new Vector3();
  const color = new Color();
  placements.forEach((p, i) => {
    if (typeof p.scale === "object") scale.set(...p.scale);
    else scale.setScalar(p.scale ?? 1);
    matrix.compose(
      position.set(p.x, p.y ?? 0, p.z),
      rotation.setFromAxisAngle(UP, p.yaw ?? 0),
      scale,
    );
    mesh.setMatrixAt(i, matrix);
    if (p.color !== undefined) mesh.setColorAt(i, color.set(p.color));
  });
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  mesh.computeBoundingSphere();
  parent.add(mesh);
}
