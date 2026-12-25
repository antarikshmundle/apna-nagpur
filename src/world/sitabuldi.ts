import {
  BufferGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
} from "three";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type { Point } from "@/types";
import type { BuildingKit } from "./buildings";
import { METRO_Z } from "./cityPlan";
import {
  addCopies,
  addSign,
  box,
  isFree,
  post,
  type Placement,
  type WorldContext,
} from "./context";
import type { CityRoad } from "./RoadNetwork";
import { SHOP_SIGNS } from "./SignageGenerator";

/** Zone B: the crowded main market, its shortcut gali and the metro road. */
export function buildSitabuldi(ctx: WorldContext, kit: BuildingKit): void {
  const { network } = ctx;
  const south = network.road("marketSouth");
  const north = network.road("marketNorth");
  const shops = SHOP_SIGNS;

  // The gali claims its plots first, so that it stays walled in.
  const gali = network.road("gali");
  const lane = { floors: [2, 3], depth: [5, 6.5], shops } as const;
  kit.row(gali, { ...lane, side: 1, from: 6 });
  kit.row(gali, { ...lane, side: -1, from: 6 });

  // The west side stays lower so late sun still reaches the street.
  kit.row(south, { side: 1, from: 22, floors: [2, 3], gaps: 0.05, shops });
  kit.row(south, { side: -1, from: 14, floors: [2, 4], gaps: 0.05, shops });
  kit.row(north, { side: 1, floors: [2, 3], gaps: 0.05, shops });
  kit.row(north, { side: -1, floors: [2, 4], gaps: 0.05, shops });
  for (const road of [south, north])
    kit.row(road, { side: -1, setback: 14, floors: [4, 6], gaps: 0.35, from: 30 });

  for (const id of ["metroEast", "metroWest"] as const) {
    const road = network.road(id);
    kit.row(road, { side: 1, floors: [2, 4], gaps: 0.08, shops });
    kit.row(road, { side: -1, floors: [3, 5], gaps: 0.08, shops });
  }
  const corner = { floors: [2, 4], gaps: 0.1, shops } as const;
  kit.row(network.road("lakeNorth"), { ...corner, side: 1, to: 85 });
  kit.row(network.road("lakeNorth"), { ...corner, side: -1, to: 78 });
  const ring = network.road("ringNorth");
  kit.row(ring, { ...corner, side: 1, to: 120 });
  kit.row(ring, { ...corner, side: -1, to: 130 });

  buildStreetPoles(ctx, [south, north]);
  // Closes the view at the top of the market street.
  addSign(ctx, ctx.city, "metro", 5.4, [3, 11.4, METRO_Z - 4.45], Math.PI);
}

/** Electricity poles with the inevitable sagging cables. */
function buildStreetPoles(ctx: WorldContext, roads: readonly CityRoad[]): void {
  const { root } = ctx;
  const spacing = 22;
  const poles: Placement[] = [];
  const wires: number[] = [];
  const hang = (a: Point, b: Point, height: number, sag: number) => {
    for (let i = 0; i < 6; i++)
      for (const t of [i / 6, (i + 1) / 6])
        wires.push(
          a.x + (b.x - a.x) * t,
          height - sag * 4 * t * (1 - t),
          a.z + (b.z - a.z) * t,
        );
  };
  for (const side of [1, -1] as const) {
    let previous: Point | null = null;
    for (const road of roads)
      for (let s = side === 1 ? 12 : 21; s < road.length - 4; s += spacing) {
        const { x, z, heading } = road.at(s, side * (road.halfWidth + 0.45));
        if (!isFree(ctx, x, z, 0.5)) continue;
        poles.push({ x, z, yaw: heading });
        ctx.colliders.push({ x, z, radius: 0.14 });
        // One more cable crosses the street to the houses opposite.
        hang({ x, z }, road.at(s + 5, -side * (road.halfWidth + 3)), 6.9, 0.8);
        if (previous)
          for (const [height, sag] of [[7.1, 0.9], [6.8, 1.3], [6.5, 0.7]])
            hang(previous, { x, z }, height, sag);
        previous = { x, z };
      }
  }
  const model = new MeshBatcher()
    .add(ctx.solid, post(0.11, 7.4, 0x7b766e), [0, 3.7, 0])
    .add(ctx.solid, box(1.3, 0.1, 0.1, 0x4d4a45), [0, 7, 0])
    .add(ctx.solid, box(0.5, 0.7, 0.35, 0x6b7378), [0, 5.2, 0.2])
    .merge();
  addCopies(ctx, model, poles);

  const cable = new BufferGeometry();
  cable.setAttribute("position", new Float32BufferAttribute(wires, 3));
  root.add(new LineSegments(cable, new LineBasicMaterial({ color: 0x26211d })));
}
