import {
  BufferGeometry,
  CanvasTexture,
  DoubleSide,
  Float32BufferAttribute,
  MeshLambertMaterial,
  PlaneGeometry,
  RepeatWrapping,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import type { Point, Speedbreaker } from "@/types";
import type { RoadId } from "./cityPlan";
import { toLocal } from "./collision";
import { addGantry, addRoadSign, tint, type WorldContext } from "./context";
import { FOOTPATH_HEIGHT, type RibbonEdge } from "./Road";
import type { CityRoad, Junction, RoadNetwork } from "./RoadNetwork";
import type { SignId } from "./SignageGenerator";

const ROAD_Y = 0.02;
const PAINT_Y = 0.045;
const WHITE = 0xf3ead6;
const YELLOW = 0xf0b323;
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

/** Roads are cut into pieces this long, so map tiles can be culled. */
const PIECE = 40;
/** Zebra crossing: metres from the junction to its near and far edge. */
const ZEBRA = { near: 0.9, far: 3.9 };
/** The same for the edge of the stop line where vehicles wait. */
export const STOP_LINE = ZEBRA.far + 1.1;

const SPEEDBREAKERS: readonly (readonly [RoadId, number])[] = [
  ["marketSouth", 52],
  ["marketNorth", 62],
  ["link", 104],
  ["lakeNorth", 205],
  ["lakeSouth", 70],
  ["whcWest", 52],
  ["ringNorth", 250],
];

/** Overhead boards: [road, distance, direction, front sign, back sign]. */
const GANTRIES: readonly (readonly [RoadId, number, 1 | -1, SignId, SignId])[] = [
  ["marketSouth", 9, 1, "sitabuldi", "zeroMile"],
  ["marketNorth", 26, -1, "zeroMile", "metro"],
  ["lakeNorth", 78, 1, "futala", "sitabuldi"],
  ["whcEast", 12, 1, "dharampeth", "zeroMile"],
  ["whcEast", 110, -1, "zeroMile", "deekshabhoomi"],
  ["whcWest", 12, 1, "futala", "dharampeth"],
  ["avenue", 8, 1, "deekshabhoomi", "dharampeth"],
  ["civilSouth", 140, 1, "zeroMile", "civilLines"],
  ["civilSouth", 40, -1, "samvidhan", "civilLines"],
  ["lakeSouth", 345, 1, "samvidhan", "pce"],
  ["civilEast", 14, 1, "civilLines", "zeroMile"],
  ["ringNorth", 30, -1, "sitabuldi", "civilLines"],
  ["link", 150, 1, "dharampeth", "metro"],
];

/** Kerbside boards: [road, distance, direction of travel, sign, width]. */
const ROAD_SIGNS: readonly (readonly [RoadId, number, 1 | -1, SignId, number])[] = [
  ["marketSouth", 26, 1, "halkeChal", 2.1],
  ["marketNorth", 20, 1, "kaBe", 2.1],
  ["marketSouth", 84, 1, "gali", 1.8],
  ["ringSouth", 330, 1, "rbi", 2.6],
  ["lakeSouth", 300, -1, "pce", 2.8],
  ["civilSouth", 20, 1, "halkeChal", 2.1],
  ["lakeNorth", 150, 1, "halkeChal", 2.1],
  ["ringNorth", 120, 1, "civilLines", 2.4],
  ["whcEast", 60, 1, "kaBe", 2.1],
  ["link", 40, 1, "deekshabhoomi", 2.4],
];

interface RoadMaterials {
  asphalt: MeshLambertMaterial;
  paving: MeshLambertMaterial;
  kerb: MeshLambertMaterial;
}

export function buildRoads(ctx: WorldContext, anisotropy: number): void {
  const materials: RoadMaterials = {
    asphalt: new MeshLambertMaterial({
      map: tile(speckled("#5a5653", 66, 55), 6, 6, anisotropy),
    }),
    paving: new MeshLambertMaterial({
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
    }),
    kerb: new MeshLambertMaterial({
      map: tile(stripes("#e9b91f", "#1f1d1b"), 2, 1),
      side: DoubleSide,
    }),
  };
  const { network } = ctx;
  for (const road of network.roads) {
    addSurface(ctx, materials, road);
    addPaint(ctx, road);
  }
  for (const junction of network.junctions) addJunction(ctx, materials, junction);
  buildSpeedbreakers(ctx);
  for (const [id, s, direction, front, back] of GANTRIES)
    addGantry(ctx, network.road(id), s, direction, front, back);
  for (const [id, s, direction, sign, width] of ROAD_SIGNS)
    addRoadSign(ctx, network.road(id), s, direction, sign, width);
}

function addSurface(
  { flat }: WorldContext,
  { asphalt, paving, kerb }: RoadMaterials,
  road: CityRoad,
): void {
  const { halfWidth, length } = road;
  const pieces = Math.ceil(length / PIECE);
  for (let i = 0; i < pieces; i++) {
    const from = (length * i) / pieces;
    const to = (length * (i + 1)) / pieces;
    const strip = (a: RibbonEdge, b: RibbonEdge) => road.ribbon(from, to, a, b);
    flat.add(
      asphalt,
      strip({ offset: halfWidth, y: ROAD_Y }, { offset: -halfWidth, y: ROAD_Y }),
    );
    for (const side of [1, -1] as const) {
      const inner = side * halfWidth;
      const outer = (s: number) => road.outerEdge(s, side);
      const top = FOOTPATH_HEIGHT;
      // Ribbon edges run left to right, so the two sides mirror each other.
      const pair = (a: RibbonEdge, b: RibbonEdge) =>
        side === 1 ? strip(a, b) : strip(b, a);
      flat.add(paving, pair({ offset: outer, y: top }, { offset: inner, y: top }));
      flat.add(kerb, pair({ offset: inner, y: top }, { offset: inner, y: 0 }));
      flat.add(paving, pair({ offset: outer, y: 0 }, { offset: outer, y: top }));
    }
  }
}

function addPaint(
  { flat, network, solid }: WorldContext,
  road: CityRoad,
): void {
  const { halfWidth, length, id } = road;
  if (id === "gali") return;
  const stripe = (from: number, to: number, offset: number) =>
    road.ribbon(
      from,
      to,
      { offset: offset + 0.07, y: PAINT_Y },
      { offset: offset - 0.07, y: PAINT_Y },
    );
  // The gali's narrow mouths need no crossing over the main road.
  const crossingAt = (end: "from" | "to") => !road[end].startsWith("gali");
  const start = crossingAt("from") ? ZEBRA.far + 1.2 : 0;
  const end = length - (crossingAt("to") ? ZEBRA.far + 1.2 : 0);
  const isMetro = id === "metroEast" || id === "metroWest";
  const isMarket = id === "marketSouth" || id === "marketNorth";
  for (let from = start; from < end; from += PIECE) {
    const to = Math.min(from + PIECE, end);
    flat.add(solid, tint(stripe(from, to, halfWidth - 0.35), WHITE));
    flat.add(solid, tint(stripe(from, to, 0.35 - halfWidth), WHITE));
    // Metro pillars stand between these lines; elsewhere they are a divider.
    if (isMetro || halfWidth >= 8)
      for (const side of [-1, 1])
        flat.add(solid, tint(stripe(from, to, side * (isMetro ? 1.6 : 0.18)), YELLOW));
  }
  if (halfWidth < 8)
    for (let s = start + 3; s < end - 4; s += 8)
      flat.add(solid, tint(stripe(s, s + 3, 0), isMarket ? YELLOW : WHITE));

  for (const which of ["from", "to"] as const) {
    if (!crossingAt(which) || network.junction(road[which]).arms.length < 2)
      continue;
    const inward = (metres: number) => (which === "from" ? metres : length - metres);
    const middle = road.at(inward((ZEBRA.near + ZEBRA.far) / 2));
    const bars = Math.floor((halfWidth * 2 - 0.8) / 1.1);
    for (let i = 0; i < bars; i++) {
      const across = (i - (bars - 1) / 2) * 1.1;
      flat.add(
        solid,
        tint(
          new PlaneGeometry(0.58, ZEBRA.far - ZEBRA.near).rotateX(-Math.PI / 2),
          WHITE,
        ),
        [
          middle.x + Math.cos(middle.heading) * across,
          PAINT_Y,
          middle.z - Math.sin(middle.heading) * across,
        ],
        [0, middle.heading, 0],
      );
    }
    // Stop line across the lane that approaches the junction.
    const [a, b] = [inward(ZEBRA.far + 0.7), inward(STOP_LINE)];
    const approach = which === "to" ? 1 : -1;
    const edges = [approach * 0.3, approach * (halfWidth - 0.4)];
    flat.add(
      solid,
      tint(
        road.ribbon(
          Math.min(a, b),
          Math.max(a, b),
          { offset: Math.max(...edges), y: PAINT_Y },
          { offset: Math.min(...edges), y: PAINT_Y },
        ),
        WHITE,
      ),
    );
  }
}

function addJunction(
  { flat, solid }: WorldContext,
  { asphalt, paving, kerb }: RoadMaterials,
  { x, z, round, arms, corners }: Junction,
): void {
  const outline = corners.flatMap((corner) => corner.kerb);
  outline.push(outline[0]);
  const centre = { x, z };
  flat.add(
    asphalt,
    strip(outline, outline.map(() => centre), ROAD_Y, ROAD_Y),
  );
  for (const { kerb: inner, outer } of corners) {
    const top = FOOTPATH_HEIGHT;
    flat.add(paving, strip(outer, inner, top, top));
    flat.add(kerb, strip(inner, inner, top, 0));
    flat.add(kerb, strip(outer, outer, top, 0));
  }
  if (!round || arms.length < 2) return;
  const dashes = 28;
  for (let i = 0; i < dashes; i++) {
    const angle = (i / dashes) * Math.PI * 2;
    const radius = round * 0.7;
    flat.add(
      solid,
      tint(new PlaneGeometry(0.16, 1.7).rotateX(-Math.PI / 2), WHITE),
      [x + Math.sin(angle) * radius, PAINT_Y, z + Math.cos(angle) * radius],
      [0, angle + Math.PI / 2, 0],
    );
  }
}

/**
 * Surface between two outlines with equally many points, walked with rising
 * heading and `a` on the outside. Vertical strips measure U along the line.
 */
function strip(
  a: readonly Point[],
  b: readonly Point[],
  heightA: number,
  heightB: number,
): BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const isWall = heightA !== heightB;
  let along = 0;
  a.forEach((p, i) => {
    if (i > 0) along += Math.hypot(p.x - a[i - 1].x, p.z - a[i - 1].z);
    const q = b[i];
    positions.push(p.x, heightA, p.z, q.x, heightB, q.z);
    if (isWall) uvs.push(along, heightA, along, heightB);
    else uvs.push(p.x, p.z, q.x, q.z);
    if (i === 0) return;
    const n = i * 2;
    indices.push(n - 2, n, n - 1, n, n + 1, n - 1);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function scaleU(geometry: BufferGeometry, factor: number): void {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * factor);
}

function buildSpeedbreakers(ctx: WorldContext): void {
  const { network, speedbreakers, city } = ctx;
  const paint = new MeshLambertMaterial({
    map: tile(stripes("#f7f3ea", "#171615"), 1.4, 1),
  });
  for (const [id, s] of SPEEDBREAKERS) {
    const road = network.road(id);
    const { x, z, heading } = road.at(s);
    const halfX = road.halfWidth;
    const hump = new PlaneGeometry(halfX * 2, BREAKER_DEPTH, 1, 8);
    hump.rotateX(-Math.PI / 2);
    const position = hump.getAttribute("position");
    for (let i = 0; i < position.count; i++)
      position.setY(i, humpProfile(position.getZ(i)));
    hump.computeVertexNormals();
    scaleU(hump, halfX * 2);
    city.add(paint, hump, [x, ROAD_Y + 0.012, z], [0, heading, 0]);
    speedbreakers.push({
      x,
      z,
      yaw: heading,
      halfX,
      halfZ: BREAKER_DEPTH / 2,
      height: BREAKER_HEIGHT,
    });
    // Warn riders from both sides, far enough ahead to brake.
    addRoadSign(ctx, road, s - 16, 1, "slowDown");
    addRoadSign(ctx, road, s + 16, -1, "slowDown");
  }
}

function humpProfile(along: number): number {
  const t = Math.min(Math.abs(along) / (BREAKER_DEPTH / 2), 1);
  return BREAKER_HEIGHT * Math.cos((t * Math.PI) / 2) ** 2;
}

/** Height of the rideable surface: road, footpath or speedbreaker. */
export function surfaceHeight(
  network: RoadNetwork,
  speedbreakers: readonly Speedbreaker[],
  x: number,
  z: number,
): number {
  const surface = network.surfaceAt(x, z);
  if (surface === "ground") return 0;
  if (surface === "footpath") return FOOTPATH_HEIGHT;
  for (const breaker of speedbreakers) {
    if (Math.abs(x - breaker.x) > 12 || Math.abs(z - breaker.z) > 12) continue;
    const { x: across, z: along } = toLocal(breaker, x, z);
    if (Math.abs(along) < breaker.halfZ && Math.abs(across) < breaker.halfX)
      return ROAD_Y + humpProfile(along);
  }
  return ROAD_Y;
}
