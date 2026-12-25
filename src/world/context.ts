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
  PlaneGeometry,
  Quaternion,
  Vector3,
} from "three";
import type { MeshBatcher } from "@/engine/MeshBatcher";
import type { Collider, Speedbreaker } from "@/types";
import type { RoadPath } from "./RoadPath";
import { signAspect, type SignageGenerator, type SignId } from "./SignageGenerator";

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
  path: RoadPath;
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
  const height = width / signAspect(id);
  const back = 0.05;
  batch.add(
    ctx.solid,
    box(width + 0.12, height + 0.12, 0.08, 0x2c2a28),
    [x - Math.sin(yaw) * back, y, z - Math.cos(yaw) * back],
    [0, yaw, 0],
  );
  batch.add(
    ctx.signs.material(id),
    new PlaneGeometry(width, height),
    [x, y, z],
    [0, yaw, 0],
  );
}

/** Overhead sign spanning the road, read by riders travelling the loop. */
export function addGantry(
  ctx: WorldContext,
  batch: MeshBatcher,
  s: number,
  id: SignId,
): void {
  const { x, z, heading } = ctx.path.at(s);
  const reach = ctx.path.halfWidth(s) + 0.9;
  setFrame(batch, x, z, heading + Math.PI);
  for (const side of [-1, 1]) {
    batch.add(ctx.solid, post(0.14, 7.2, 0x5d6468), [side * reach, 3.6, 0]);
    const foot = ctx.path.at(s, side * reach);
    ctx.colliders.push({ x: foot.x, z: foot.z, radius: 0.2 });
  }
  batch.add(ctx.solid, box(reach * 2, 0.16, 0.16, 0x5d6468), [0, 7.1, 0]);
  addSign(ctx, batch, id, 6, [0, 6.1, 0.15]);
  batch.frame.identity();
}

const UP = new Vector3(0, 1, 0);

/** One draw call for any number of copies. */
export function addInstances(
  parent: Group,
  geometry: BufferGeometry,
  material: Material,
  placements: readonly Placement[],
  { castShadow = true, receiveShadow = true } = {},
): InstancedMesh {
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
  parent.add(mesh);
  return mesh;
}
