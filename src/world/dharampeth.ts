import {
  AdditiveBlending,
  BufferGeometry,
  ConeGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Points,
  PointsMaterial,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type { BuildingKit } from "./buildings";
import {
  addCopies,
  addInstances,
  alongRoad,
  box,
  isFree,
  post,
  tint,
  type Placement,
  type WorldContext,
} from "./context";
import type { CityRoad } from "./RoadNetwork";
import { CAFE_SIGNS } from "./SignageGenerator";

const PARASOLS = [0xf4ead6, 0xd8573b, 0x2f8f86, 0xf0b542];

/** Zone D's high street: wide footpaths, cafes, boutiques and warm lights. */
export function buildDharampeth(ctx: WorldContext, kit: BuildingKit): void {
  const { network, lamps, trees, solid, colliders, random } = ctx;
  const street = [network.road("whcEast"), network.road("whcWest")];
  for (const road of street) {
    const boutiques = { setback: 3.4, gaps: 0.06, shops: CAFE_SIGNS } as const;
    kit.row(road, { ...boutiques, side: 1, floors: [1, 2] });
    // North side: slightly taller, lit by the evening sun.
    kit.row(road, { ...boutiques, side: -1, floors: [2, 3] });
    for (const side of [1, -1] as const)
      lamps.push(...alongRoad(road, side, road.halfWidth + 0.5, 24, side === 1 ? 7 : 19));
  }

  const tables: Placement[] = [];
  for (const road of street)
    for (const side of [1, -1] as const)
      for (const { x, z, yaw } of alongRoad(road, side, road.halfWidth + 5.6, 6.5, 6)) {
        if (random() < 0.3 || !isFree(ctx, x, z, 1)) continue;
        if (!network.isOpenGround(x, z, 0.8)) continue;
        tables.push({ x, z, yaw, color: PARASOLS[Math.floor(random() * 4)] });
        colliders.push({ x, z, radius: 0.55 });
      }
  const table = new MeshBatcher()
    .add(solid, post(0.42, 0.05, 0x7a4d2c, 12), [0, 0.74, 0])
    .add(solid, post(0.04, 2.4, 0x3c3a38, 6), [0, 1.2, 0]);
  for (const side of [-1, 1])
    table
      .add(solid, box(0.4, 0.05, 0.4, 0x2f3437), [side * 0.85, 0.45, 0])
      .add(solid, box(0.05, 0.5, 0.4, 0x2f3437), [side * 1.04, 0.68, 0])
      .add(solid, box(0.3, 0.45, 0.3, 0x2f3437), [side * 0.85, 0.22, 0]);
  const plain = tables.map(({ x, z, yaw }) => ({ x, z, yaw }));
  addCopies(ctx, table.merge(), plain);
  const parasol = tint(new ConeGeometry(1.45, 0.6, 8), 0xffffff).translate(0, 2.5, 0);
  addInstances(ctx.root, parasol, solid, tables);

  // The link road is an ordinary residential street.
  const link = network.road("link");
  kit.row(link, { side: 1, floors: [2, 4], gaps: 0.15, setback: 1.5 });
  kit.row(link, { side: -1, floors: [2, 3], gaps: 0.15, setback: 1.5 });
  lamps.push(...alongRoad(link, 1, link.halfWidth + 0.5, 34, 14));
  for (const side of [1, -1] as const)
    for (const { x, z } of alongRoad(link, side, link.halfWidth + 2, 17, 10))
      if (isFree(ctx, x, z, 0.6)) trees.push({ x, z, scale: 0.8 });

  addFestoons(ctx, street);
}

/** Strings of warm bulbs zigzagging above the street. */
function addFestoons(ctx: WorldContext, roads: readonly CityRoad[]): void {
  const wires: number[] = [];
  const bulbs: number[] = [];
  for (const road of roads)
    for (let s = 24, side = 1; s + 12 < road.length - 6; s += 12, side = -side) {
      const reach = road.halfWidth + 3.6;
      const a = road.at(s, side * reach);
      const b = road.at(s + 12, -side * reach);
      const steps = 14;
      const point = (i: number) => {
        const t = i / steps;
        return [
          a.x + (b.x - a.x) * t,
          6.4 - 4 * t * (1 - t) * 1.1,
          a.z + (b.z - a.z) * t,
        ];
      };
      for (let i = 0; i < steps; i++) {
        wires.push(...point(i), ...point(i + 1));
        if (i > 0) bulbs.push(...point(i));
      }
    }
  const geometry = (positions: number[]) => {
    const result = new BufferGeometry();
    result.setAttribute("position", new Float32BufferAttribute(positions, 3));
    return result;
  };
  ctx.root.add(
    new LineSegments(geometry(wires), new LineBasicMaterial({ color: 0x3a302a })),
    new Points(
      geometry(bulbs),
      new PointsMaterial({
        size: 0.55,
        color: 0xffcf85,
        map: createCanvasTexture(32, 32, (c) => {
          const glow = c.createRadialGradient(16, 16, 0, 16, 16, 16);
          glow.addColorStop(0, "rgba(255,255,255,1)");
          glow.addColorStop(0.3, "rgba(255,255,255,0.75)");
          glow.addColorStop(1, "rgba(255,255,255,0)");
          c.fillStyle = glow;
          c.fillRect(0, 0, 32, 32);
        }),
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    ),
  );
}
