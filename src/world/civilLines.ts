import {
  BoxGeometry,
  BufferGeometry,
  ConeGeometry,
  CylinderGeometry,
  MeshLambertMaterial,
  RepeatWrapping,
  SphereGeometry,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import type { BuildingKit } from "./buildings";
import type { RoadId } from "./cityPlan";
import {
  addSign,
  alongRoad,
  box,
  fits,
  isFree,
  post,
  setFrame,
  tint,
  type WorldContext,
} from "./context";

const WHITE = 0xf6efe2;
const RED = 0xa63a2a;
const ROOF = 0x9c4630;
const LAWN = 0x71803a;
const FLOOR = 4.6;
const BAY = 4;

interface Heritage {
  x: number;
  z: number;
  /** Direction the entrance faces. */
  yaw: number;
  bays: number;
  depth: number;
  floors: number;
}

/** Bungalows and offices: [road, distance, side, bays, floors]. */
const PLOTS: readonly (readonly [RoadId, number, 1 | -1, number, number])[] = [
  ["civilSouth", 28, 1, 6, 2],
  ["civilSouth", 28, -1, 6, 2],
  ["civilSouth", 72, 1, 8, 2],
  ["civilSouth", 72, -1, 6, 2],
  ["civilSouth", 116, 1, 6, 2],
  ["civilSouth", 116, -1, 8, 2],
  ["civilEast", 45, 1, 6, 2],
  ["civilEast", 45, -1, 8, 2],
  ["civilEast", 100, 1, 8, 2],
  ["civilEast", 100, -1, 6, 2],
  ["civilEast", 145, 1, 6, 2],
  ["civilEast", 150, -1, 6, 2],
  ["ringNorth", 215, 1, 6, 2],
  ["ringNorth", 265, 1, 8, 2],
  ["ringNorth", 310, 1, 6, 2],
  ["ringSouth", 40, 1, 6, 2],
  ["ringSouth", 95, 1, 8, 2],
  ["ringSouth", 235, 1, 6, 2],
  ["ringSouth", 285, 1, 8, 2],
];

/** Zone A beyond the roundabout: royal roads and colonial offices. */
export function buildCivilLines(ctx: WorldContext, kit: BuildingKit): void {
  const { network, trees, lamps } = ctx;
  const facade = createHeritageFacade();

  // The bank closes the view down the royal road from Zero Mile.
  addHeritage(ctx, facade, { x: 0, z: -230, yaw: 0, bays: 12, depth: 13, floors: 3 });
  addMonument(ctx);
  for (const [id, s, side, bays, floors] of PLOTS) {
    const road = network.road(id);
    const depth = 11;
    const offset = Math.abs(road.outerEdge(s, side)) + 6.5 + depth / 2;
    const { x, z, heading } = road.at(s, side * offset);
    const yaw = heading - side * (Math.PI / 2);
    addHeritage(ctx, facade, { x, z, yaw, bays, depth, floors });
  }
  // Plain houses fill the outer side of the ring road.
  kit.row(network.road("ringNorth"), { side: -1, from: 140, floors: [1, 3], gaps: 0.3, setback: 2 });
  kit.row(network.road("ringSouth"), { side: -1, floors: [1, 3], gaps: 0.35, setback: 2, to: 300 });

  // Old trees meet overhead along the royal roads.
  const avenues = [
    ["civilSouth", 13],
    ["civilEast", 14],
    ["ringSouth", 19],
    ["ringNorth", 21],
  ] as const;
  for (const [id, spacing] of avenues) {
    const road = network.road(id);
    for (const side of [1, -1] as const) {
      const edge = Math.abs(road.outerEdge(road.length / 2, side));
      const from = id === "ringNorth" ? 150 : 8;
      for (const { x, z } of alongRoad(road, side, edge + 1.6, spacing, from))
        if (isFree(ctx, x, z, 1)) trees.push({ x, z, scale: 1.25 + ctx.random() * 0.35 });
      lamps.push(
        ...alongRoad(road, side, road.halfWidth + 0.5, side === 1 ? 32 : 36, 12),
      );
    }
  }
}

/** Two bays wide and one storey high: red brick with white arches. */
function createHeritageFacade(): MeshLambertMaterial {
  const map = createCanvasTexture(512, 256, (c) => {
    c.fillStyle = "#a8402e";
    c.fillRect(0, 0, 512, 256);
    for (let y = 0; y < 256; y += 8) {
      c.fillStyle = `rgba(${90 + ((y * 7) % 60)},30,20,0.28)`;
      c.fillRect(0, y, 512, 2);
      for (let x = (y / 8) % 2 ? 0 : 12; x < 512; x += 24) c.fillRect(x, y, 2, 8);
    }
    const arch = (x: number, y: number, radius: number, bottom: number) => {
      c.beginPath();
      c.arc(x, y, radius, Math.PI, 0);
      c.lineTo(x + radius, bottom);
      c.lineTo(x - radius, bottom);
      c.closePath();
      c.fill();
    };
    for (const x of [128, 384]) {
      c.fillStyle = "#f7f0e3";
      arch(x, 104, 70, 226);
      c.fillStyle = "#c98b4a"; // Late light on the verandah behind.
      arch(x, 104, 52, 220);
      c.fillStyle = "#2e3d42";
      arch(x, 116, 36, 220);
      c.fillStyle = "#f7f0e3";
      c.fillRect(x - 3, 84, 6, 136);
      c.fillRect(x - 36, 146, 72, 5);
    }
    c.fillStyle = "#f7f0e3"; // Pilasters and string courses.
    c.fillRect(0, 0, 20, 256);
    c.fillRect(246, 0, 20, 256);
    c.fillRect(492, 0, 20, 256);
    c.fillRect(0, 0, 512, 16);
    c.fillRect(0, 236, 512, 20);
  });
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 4;
  return new MeshLambertMaterial({ map });
}

/** Repeats the facade so every storey and bay comes out whole. */
function heritageBlock(
  width: number,
  height: number,
  depth: number,
  floors: number,
): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const run = Math.floor(i / 4) < 2 ? depth : width;
    const bays = Math.max(1, Math.round(run / BAY));
    uv.setXY(i, (uv.getX(i) * bays) / 2, uv.getY(i) * floors);
  }
  return geometry;
}

function addHeritage(
  ctx: WorldContext,
  facade: MeshLambertMaterial,
  { x, z, yaw, bays, depth, floors }: Heritage,
): void {
  const { city, flat, solid, colliders } = ctx;
  const width = bays * BAY;
  const plot = { x, z, yaw, halfX: width / 2 + 1, halfZ: depth / 2 + 0.5, tall: true };
  if (!fits(ctx, plot)) return;
  const height = floors * FLOOR;
  const front = depth / 2;

  setFrame(flat, x, z, yaw);
  flat.add(solid, box(width + 10, 0.04, depth + 11, LAWN), [0, 0.012, 0]);
  flat.add(solid, box(5, 0.04, 5.6, 0xc9ab84), [0, 0.03, front + 3]);
  flat.frame.identity();

  setFrame(city, x, z, yaw);
  city.add(facade, heritageBlock(width, height, depth, floors), [0, height / 2, 0]);
  city.add(solid, box(width + 0.9, 0.4, depth + 0.9, WHITE), [0, height + 0.1, 0]);
  city.add(solid, box(width + 0.5, 0.6, depth + 0.5, 0xcabda6), [0, 0.3, 0]);
  // Four-sided cones are hipped roofs once turned 45 degrees.
  const roof = tint(new CylinderGeometry(0.42, 0.72, 1, 4, 1), ROOF).rotateY(Math.PI / 4);
  city.add(solid, roof, [0, height + 1.6, 0], [0, 0, 0], [width, 2.7, depth]);

  // Corner turrets with little domes.
  for (const side of [-1, 1]) {
    const tx = side * (width / 2 - 0.6);
    const tz = front - 0.6;
    city.add(solid, box(3, height + 2.2, 3, RED), [tx, height / 2 + 1.1, tz]);
    for (const y of [FLOOR, height, height + 2.1])
      city.add(solid, box(3.3, 0.28, 3.3, WHITE), [tx, y, tz]);
    for (const cx of [-1.45, 1.45])
      city.add(solid, box(0.32, height + 2, 0.32, WHITE), [tx + cx, height / 2 + 1, tz + 1.45]);
    city.add(solid, box(1.1, 2.1, 0.1, 0x2e3d42), [tx, height - 2, tz + 1.5]);
    const dome = new SphereGeometry(1.45, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    city.add(solid, tint(dome, WHITE), [tx, height + 2.25, tz]);
    city.add(solid, tint(new ConeGeometry(0.12, 1.2, 6), 0xd9a52e), [tx, height + 4.1, tz]);
  }

  // Columned porch with a pediment.
  for (let i = 0; i < 4; i++)
    city.add(solid, post(0.26, FLOOR, WHITE, 10), [(i - 1.5) * 2, FLOOR / 2, front + 2]);
  city.add(solid, box(7.4, 0.5, 2.9, WHITE), [0, FLOOR + 0.2, front + 1.2]);
  city.add(
    solid,
    tint(new CylinderGeometry(1, 1, 2.7, 3), RED),
    [0, FLOOR + 1.1, front + 1.2],
    [Math.PI / 2, 0, 0],
    [4, 1, 1.3],
  );
  colliders.push(plot);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  colliders.push({
    x: x + sin * (front + 1.6),
    z: z + cos * (front + 1.6),
    yaw,
    halfX: 3.4,
    halfZ: 0.8,
  });
  if (floors > 2) {
    // The big office: clock gable, flag and name board.
    city.add(solid, box(8, 4.4, 1.2, RED), [0, height + 2.2, front - 0.4]);
    city.add(solid, box(8.5, 0.4, 1.5, WHITE), [0, height + 4.4, front - 0.4]);
    city.add(
      solid,
      tint(new CylinderGeometry(1.35, 1.35, 0.12, 24), WHITE),
      [0, height + 2.5, front + 0.24],
      [Math.PI / 2, 0, 0],
    );
    city.add(solid, box(0.1, 1, 0.05, 0x1f1d1b), [0, height + 2.9, front + 0.33]);
    city.add(solid, box(0.7, 0.1, 0.05, 0x1f1d1b), [0.3, height + 2.5, front + 0.33]);
    city.add(solid, post(0.09, 9, 0xe8e6e0), [0, height + 8.8, front - 0.4]);
    [0xff8a1f, 0xffffff, 0x1c8a3c].forEach((color, i) =>
      city.add(solid, box(4, 0.85, 0.05, color), [2.1, height + 12.7 - i * 0.85, front - 0.4]),
    );
    addSign(ctx, city, "rbi", 6.4, [0, FLOOR + 3.4, front + 2.75]);
  }
  city.frame.identity();
}

/** The Constitution of India as an open book, facing Samvidhan Square. */
function addMonument(ctx: WorldContext): void {
  const { city, solid, colliders } = ctx;
  setFrame(city, 14.5, -215.5, -0.5);
  city.add(solid, box(5, 0.4, 3.4, 0xcabda6), [0, 0.2, 0]);
  city.add(solid, box(4, 1.5, 2.2, WHITE), [0, 1.1, 0]);
  city.add(
    solid,
    tint(new CylinderGeometry(0.5, 0.5, 0.06, 24), 0x1d4fa0),
    [0, 1.15, 1.12],
    [Math.PI / 2, 0, 0],
  );
  for (const side of [-1, 1]) {
    city.add(solid, box(1.9, 0.12, 2.2, 0x7a2f1c), [side * 0.92, 2.62, 0], [0.55, 0, side * 0.2]);
    city.add(solid, box(1.75, 0.14, 2, 0xfff9ea), [side * 0.9, 2.72, 0.04], [0.55, 0, side * 0.2]);
  }
  addSign(ctx, city, "samvidhan", 3.6, [0, 4.6, -0.4]);
  for (const side of [-1.5, 1.5]) city.add(solid, post(0.06, 4.4, 0x4a4f52), [side, 2.2, -0.5]);
  city.frame.identity();
  colliders.push({ x: 14.5, z: -215.5, yaw: -0.5, halfX: 2.5, halfZ: 1.7 });
}
