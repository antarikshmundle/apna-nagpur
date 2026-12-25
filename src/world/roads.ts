import {
  BufferGeometry,
  CanvasTexture,
  CylinderGeometry,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type { Speedbreaker } from "@/types";
import { toLocal } from "./collision";
import { addGantry, addSign, post, setFrame, type WorldContext } from "./context";
import { FOOTPATH_HEIGHT, type RibbonEdge, type RoadPath } from "./RoadPath";
import { ISLAND_RADIUS } from "./zeroMile";

export const RING_RADIUS = 17;
const RING_FOOTPATH = 2.6;
const ROAD_Y = 0.02;
const PAINT_Y = 0.045;
const BREAKER_DEPTH = 1.7;
const BREAKER_HEIGHT = 0.12;

function speckled(base: string, low: number, spread: number): CanvasTexture {
  const map = createCanvasTexture(256, 256, (ctx) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3200; i++) {
      const shade = low + Math.random() * spread;
      ctx.fillStyle = `rgba(${shade + 5},${shade},${shade - 5},0.3)`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
  });
  return map;
}

/** Repeats a texture every `u` x `v` metres on ribbon UVs. */
function tile(map: CanvasTexture, u: number, v: number, anisotropy = 1) {
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.set(1 / u, 1 / v);
  map.anisotropy = anisotropy;
  return map;
}

/** Two-colour stripes, used for kerbs and speedbreakers. */
function stripes(a: string, b: string): CanvasTexture {
  return createCanvasTexture(64, 8, (ctx) => {
    ctx.fillStyle = a;
    ctx.fillRect(0, 0, 32, 8);
    ctx.fillStyle = b;
    ctx.fillRect(32, 0, 32, 8);
  });
}

export function buildRoads(ctx: WorldContext, anisotropy: number): void {
  const { path, root } = ctx;
  const { start, end } = path.open;
  const { halfWidth } = path;

  const asphalt = new MeshLambertMaterial({
    map: tile(speckled("#5a5653", 66, 55), 6, 6, anisotropy),
  });
  const paving = new MeshLambertMaterial({
    map: tile(
      createCanvasTexture(128, 128, (c) => {
        c.fillStyle = "#b09a83";
        c.fillRect(0, 0, 128, 128);
        c.fillStyle = "#a3785f";
        c.fillRect(0, 0, 64, 64);
        c.fillRect(64, 64, 64, 64);
        c.strokeStyle = "rgba(60,45,35,0.45)";
        c.lineWidth = 3;
        c.strokeRect(0, 0, 64, 64);
        c.strokeRect(64, 64, 64, 64);
      }),
      1.6,
      1.6,
      anisotropy,
    ),
  });
  const kerb = new MeshLambertMaterial({
    map: tile(stripes("#e9b91f", "#1f1d1b"), 2, 1),
  });
  const white = new MeshLambertMaterial({ color: 0xf3ead6 });
  const yellow = new MeshLambertMaterial({ color: 0xf0b323 });

  const flat = new MeshBatcher();
  // Chunked, so stretches behind the camera are culled.
  const chunk = (end - start) / 10;
  for (let i = 0; i < 10; i++) {
    const from = start + i * chunk;
    const to = from + chunk;
    const section = new MeshBatcher();
    section.add(
      asphalt,
      path.ribbon(
        from,
        to,
        { offset: halfWidth, y: ROAD_Y },
        { offset: (s) => -halfWidth(s), y: ROAD_Y },
      ),
    );
    for (const side of [1, -1] as const) {
      const inner = (s: number) => side * halfWidth(s);
      const outer = (s: number) => path.outerEdge(s, side);
      const top = FOOTPATH_HEIGHT;
      // Ribbon edges run left to right, so the two sides mirror each other.
      const pair = (a: RibbonEdge, b: RibbonEdge) =>
        side === 1 ? ([a, b] as const) : ([b, a] as const);
      section.add(
        paving,
        path.ribbon(from, to, ...pair({ offset: outer, y: top }, { offset: inner, y: top })),
      );
      section.add(
        kerb,
        path.ribbon(from, to, ...pair({ offset: inner, y: top }, { offset: inner, y: 0 })),
      );
      section.add(
        paving,
        path.ribbon(from, to, ...pair({ offset: outer, y: 0 }, { offset: outer, y: top })),
      );
    }
    section.build(root, false);
  }

  // --- Lane paint ----------------------------------------------------------
  const stripe = (from: number, to: number, offset: (s: number) => number) =>
    path.ribbon(
      from,
      to,
      { offset: (s) => offset(s) + 0.07, y: PAINT_Y },
      { offset: (s) => offset(s) - 0.07, y: PAINT_Y },
    );
  flat.add(white, stripe(start + 2, end - 2, (s) => halfWidth(s) - 0.35));
  flat.add(white, stripe(start + 2, end - 2, (s) => 0.35 - halfWidth(s)));
  // Under the metro the pillars split the road, so mark the median instead.
  const medianStart = path.marks.metroStart - 26;
  const medianEnd = path.marks.metroEnd + 4;
  flat.add(yellow, stripe(medianStart, medianEnd, () => 1.6));
  flat.add(yellow, stripe(medianStart, medianEnd, () => -1.6));
  for (let s = start + 4; s < end - 6; s += 8)
    if (s + 3 < medianStart || s > medianEnd) {
      const isMarket = s < medianStart;
      flat.add(isMarket ? yellow : white, stripe(s, s + 3, () => 0));
    }

  // --- Roundabout ring -----------------------------------------------------
  const ring = new Mesh(
    flatRing(ISLAND_RADIUS - 0.5, RING_RADIUS, 0, Math.PI * 2, 64),
    asphalt,
  );
  ring.position.y = ROAD_Y + 0.01;
  ring.receiveShadow = true;
  root.add(ring);
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    flat.add(
      white,
      new PlaneGeometry(0.16, 1.7).rotateX(-Math.PI / 2),
      [Math.sin(angle) * 12, PAINT_Y, Math.cos(angle) * 12],
      [0, angle + Math.PI / 2, 0],
    );
  }
  // Footpath arcs east and west, leaving the two arms of the loop open.
  const gap = Math.asin(6.2 / RING_RADIUS);
  for (const middle of [0, Math.PI]) {
    const from = middle - Math.PI / 2 + gap;
    const sweep = Math.PI - gap * 2;
    flat.add(
      paving,
      flatRing(RING_RADIUS, RING_RADIUS + RING_FOOTPATH, from, sweep, 32),
      [0, FOOTPATH_HEIGHT - 0.005, 0],
    );
    // CylinderGeometry measures its angle from +Z toward +X.
    const wall = new CylinderGeometry(
      RING_RADIUS,
      RING_RADIUS,
      FOOTPATH_HEIGHT,
      32,
      1,
      true,
      middle + gap,
      sweep,
    );
    flipFaces(wall);
    scaleU(wall, sweep * RING_RADIUS);
    flat.add(kerb, wall, [0, FOOTPATH_HEIGHT / 2, 0]);
  }
  flat.build(root, false);

  buildSpeedbreakers(ctx);
}

/** Flat ring sector on the ground; angles from +X toward -Z. UVs in metres. */
function flatRing(
  inner: number,
  outer: number,
  start: number,
  sweep: number,
  segments: number,
): BufferGeometry {
  const geometry = new RingGeometry(inner, outer, segments, 1, start, sweep);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < position.count; i++)
    uv.setXY(i, position.getX(i), position.getY(i));
  return geometry.rotateX(-Math.PI / 2);
}

/** Turns a surface inside out: the ring kerb is seen from its centre. */
function flipFaces(geometry: BufferGeometry): void {
  const index = geometry.getIndex();
  if (!index) return;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  const normal = geometry.getAttribute("normal");
  for (let i = 0; i < normal.count; i++)
    normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
}

function scaleU(geometry: BufferGeometry, factor: number): void {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * factor);
}

function buildSpeedbreakers(ctx: WorldContext): void {
  const { path, speedbreakers, root } = ctx;
  const { marks } = path;
  const paint = new MeshLambertMaterial({
    map: tile(stripes("#f7f3ea", "#171615"), 1.4, 1),
  });
  const batch = new MeshBatcher();
  const spots = [
    marks.marketStart + 34,
    marks.marketEnd - 34,
    marks.metroEnd - 30,
    marks.lakeStart + 70,
    marks.lakeEnd - 60,
    (marks.southStart + marks.southEnd) / 2,
  ];
  for (const s of spots) {
    const { x, z, heading } = path.at(s);
    const halfX = path.halfWidth(s);
    const hump = new PlaneGeometry(halfX * 2, BREAKER_DEPTH, 1, 8);
    hump.rotateX(-Math.PI / 2);
    const position = hump.getAttribute("position");
    for (let i = 0; i < position.count; i++)
      position.setY(i, humpProfile(position.getZ(i)));
    hump.computeVertexNormals();
    scaleU(hump, halfX * 2);
    batch.add(paint, hump, [x, ROAD_Y + 0.012, z], [0, heading, 0]);
    speedbreakers.push({
      x,
      z,
      yaw: heading,
      halfX,
      halfZ: BREAKER_DEPTH / 2,
      height: BREAKER_HEIGHT,
    });

    // Warn riders on their left, far enough ahead to brake.
    const signS = s - 16;
    const offset = path.halfWidth(signS) + 0.9;
    const foot = path.at(signS, offset);
    setFrame(batch, foot.x, foot.z, foot.heading + Math.PI);
    batch.add(ctx.solid, post(0.06, 2.6, 0x70777a), [0, 1.3, -0.08]);
    addSign(ctx, batch, "slowDown", 2.1, [0, 2.6, 0]);
    batch.frame.identity();
    ctx.colliders.push({ x: foot.x, z: foot.z, radius: 0.12 });
  }

  addGantry(ctx, batch, marks.marketStart + 4, "sitabuldi");
  addGantry(ctx, batch, marks.lakeStart - 16, "futala");
  addGantry(ctx, batch, marks.southEnd - 12, "zeroMile");
  batch.build(root);
}

function humpProfile(along: number): number {
  const t = Math.min(Math.abs(along) / (BREAKER_DEPTH / 2), 1);
  return BREAKER_HEIGHT * Math.cos((t * Math.PI) / 2) ** 2;
}

/** Height of the rideable surface: road, footpath or speedbreaker. */
export function surfaceHeight(
  path: RoadPath,
  speedbreakers: readonly Speedbreaker[],
  x: number,
  z: number,
): number {
  const radius = Math.hypot(x, z);
  if (radius < RING_RADIUS) return ROAD_Y;
  for (const breaker of speedbreakers) {
    if (Math.abs(x - breaker.x) > 12 || Math.abs(z - breaker.z) > 12) continue;
    const { x: across, z: along } = toLocal(breaker, x, z);
    if (Math.abs(along) < breaker.halfZ && Math.abs(across) < breaker.halfX)
      return ROAD_Y + humpProfile(along);
  }
  const { s, offset } = path.nearest(x, z);
  if (Math.abs(offset) <= path.halfWidth(s)) return ROAD_Y;
  const edge = path.outerEdge(s, offset > 0 ? 1 : -1);
  const onFootpath =
    Math.abs(offset) <= Math.abs(edge) || radius < RING_RADIUS + RING_FOOTPATH;
  return onFootpath ? FOOTPATH_HEIGHT : 0;
}
