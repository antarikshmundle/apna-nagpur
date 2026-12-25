import type { Point } from "@/types";
import {
  JUNCTIONS,
  ROADS,
  type JunctionId,
  type RoadId,
} from "./cityPlan";
import { Road, type Side } from "./Road";
import type { NearestOnPath } from "./SampledPath";

export type CityRoad = Road<RoadId, JunctionId>;
export type Surface = "road" | "footpath" | "ground";

/** Where a road meets a junction, seen from the junction outward. */
interface Arm {
  road: CityRoad;
  /** Which end of the road this is. */
  atStart: boolean;
  /** Outward direction. */
  angle: number;
  halfWidth: number;
  left: number;
  right: number;
  /** Distance from the junction's centre to the end of the road. */
  mouth: number;
}

/** The pavement between two neighbouring arms. */
export interface Corner {
  kerb: readonly Point[];
  outer: readonly Point[];
}

export interface Junction extends Point {
  id: JunctionId;
  round?: number;
  arms: readonly Arm[];
  corners: readonly Corner[];
  /** Everything belonging to it lies within this radius. */
  reach: number;
}

export interface NearestRoad extends NearestOnPath {
  road: CityRoad;
}

/** Room a corner leaves between the crossing footpath and the next road. */
const CORNER_MARGIN = 1.5;
const CORNER_STEPS = 8;
const CELL = 16;

/**
 * All the roads and the junctions joining them, with fast answers to "what
 * is at this spot?" for physics, traffic and placing the scenery.
 */
export class RoadNetwork {
  readonly roads: readonly CityRoad[];
  readonly junctions: readonly Junction[];
  readonly totalLength: number;

  private readonly byId = new Map<RoadId, CityRoad>();
  /** Road samples by grid cell, as flat [road, sample, road, sample, ...]. */
  private readonly cells = new Map<number, number[]>();

  constructor() {
    const mouths = computeMouths();
    this.roads = ROADS.map(
      (spec) =>
        new Road(spec, [
          mouths.get(`${spec.id}:from`) ?? 0,
          mouths.get(`${spec.id}:to`) ?? 0,
        ]),
    );
    this.roads.forEach((road, index) => {
      this.byId.set(road.id, road);
      road.eachSample((x, z, sample) => {
        const key = cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
        const cell = this.cells.get(key);
        if (cell) cell.push(index, sample);
        else this.cells.set(key, [index, sample]);
      });
    });
    this.junctions = (Object.keys(JUNCTIONS) as JunctionId[]).map((id) =>
      this.createJunction(id, mouths),
    );
    this.totalLength = ROADS.reduce((sum, { line }) => sum + line.getLength(), 0);
  }

  road(id: RoadId): CityRoad {
    const road = this.byId.get(id);
    if (!road) throw new Error(`Unknown road: ${id}`);
    return road;
  }

  junction(id: JunctionId): Junction {
    const junction = this.junctions.find((candidate) => candidate.id === id);
    if (!junction) throw new Error(`Unknown junction: ${id}`);
    return junction;
  }

  /** The main road joining two neighbouring junctions. */
  between(a: JunctionId, b: JunctionId): CityRoad {
    const road = this.roads.find(
      ({ from, to }) => (from === a && to === b) || (from === b && to === a),
    );
    if (!road) throw new Error(`No road between ${a} and ${b}`);
    return road;
  }

  /** Closest road within about one cell, or null out in the open. */
  nearest(x: number, z: number): NearestRoad | null {
    const column = Math.floor(x / CELL);
    const row = Math.floor(z / CELL);
    let bestRoad = -1;
    let bestSample = 0;
    let bestSq = Infinity;
    for (let i = column - 1; i <= column + 1; i++)
      for (let j = row - 1; j <= row + 1; j++) {
        const cell = this.cells.get(cellKey(i, j));
        if (!cell) continue;
        for (let k = 0; k < cell.length; k += 2) {
          const sq = this.roads[cell[k]].distanceSq(cell[k + 1], x, z);
          if (sq >= bestSq) continue;
          bestSq = sq;
          bestRoad = cell[k];
          bestSample = cell[k + 1];
        }
      }
    if (bestRoad < 0) return null;
    const road = this.roads[bestRoad];
    const { s, offset } = road.refine(bestSample, x, z);
    return { road, s, offset };
  }

  surfaceAt(x: number, z: number): Surface {
    for (const junction of this.junctions) {
      const dx = x - junction.x;
      const dz = z - junction.z;
      if (dx * dx + dz * dz > junction.reach * junction.reach) continue;
      const surface = junctionSurface(junction, x, z);
      if (surface !== "ground") return surface;
    }
    const nearest = this.nearest(x, z);
    if (!nearest) return "ground";
    const { road, s, offset } = nearest;
    // Past the end of a road only its junction decides.
    const end = road.at(s);
    if ((s === 0 || s === road.length) && isBeyond(road, s, x - end.x, z - end.z))
      return "ground";
    const distance = Math.abs(offset);
    if (distance <= road.halfWidth) return "road";
    const side: Side = offset > 0 ? 1 : -1;
    return distance <= Math.abs(road.outerEdge(s, side)) ? "footpath" : "ground";
  }

  /** Whether a circle lies entirely off roads and footpaths. */
  isOpenGround(x: number, z: number, radius: number): boolean {
    if (this.surfaceAt(x, z) !== "ground") return false;
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const px = x + Math.sin(angle) * radius;
      const pz = z + Math.cos(angle) * radius;
      if (this.surfaceAt(px, pz) !== "ground") return false;
    }
    return true;
  }

  private createJunction(
    id: JunctionId,
    mouths: ReadonlyMap<string, number>,
  ): Junction {
    const { x, z, round } = JUNCTIONS[id];
    const arms: Arm[] = [];
    for (const road of this.roads)
      for (const atStart of [true, false]) {
        if ((atStart ? road.from : road.to) !== id) continue;
        const s = atStart ? 0 : road.length;
        const heading = road.at(s).heading;
        // Seen from a road's far end, its sides swap.
        const outward: Side = atStart ? 1 : -1;
        arms.push({
          road,
          atStart,
          angle: normalize(atStart ? heading : heading + Math.PI),
          halfWidth: road.halfWidth,
          left: road.footpathWidth(s, outward),
          right: road.footpathWidth(s, -outward as Side),
          mouth: mouths.get(`${road.id}:${atStart ? "from" : "to"}`) ?? 0,
        });
      }
    arms.sort((a, b) => a.angle - b.angle);
    const corners = arms.map((arm, i) => {
      const next = arms[(i + 1) % arms.length];
      const turn = normalize(next.angle - arm.angle) || Math.PI * 2;
      return createCorner({ x, z }, arm, next, turn, round);
    });
    const reach = Math.max(
      ...corners.flatMap(({ outer }) =>
        outer.map((point) => Math.hypot(point.x - x, point.z - z)),
      ),
    );
    return { id, x, z, round, arms, corners, reach: reach + 0.1 };
  }
}

const cellKey = (column: number, row: number) => (column + 512) * 1024 + row + 512;

const normalize = (angle: number) => {
  const turn = Math.PI * 2;
  const wrapped = ((angle % turn) + turn) % turn;
  return turn - wrapped < 1e-6 ? 0 : wrapped;
};

/** Every road ends clear of the footpaths of the roads it meets. */
function computeMouths(): Map<string, number> {
  const mouths = new Map<string, number>();
  for (const spec of ROADS)
    for (const end of ["from", "to"] as const) {
      const { round } = JUNCTIONS[spec[end]];
      let mouth = 0;
      if (round) mouth = round + 5;
      else
        for (const other of ROADS) {
          if (other === spec) continue;
          if (other.from !== spec[end] && other.to !== spec[end]) continue;
          // A road running straight on needs no room, only crossing ones do.
          const mine = spec.line.getTangentAt(end === "from" ? 0 : 1);
          const theirs = other.line.getTangentAt(other.from === spec[end] ? 0 : 1);
          if (Math.abs(mine.dot(theirs)) > 0.9) continue;
          const length = other.line.getLength();
          const s = other.from === spec[end] ? 0 : length;
          const footpath = Math.max(
            ...[other.left, other.right].map((width) =>
              typeof width === "number" ? width : width(s, length),
            ),
          );
          mouth = Math.max(mouth, other.halfWidth + footpath + CORNER_MARGIN);
        }
      mouths.set(`${spec.id}:${end}`, mouth);
    }
  return mouths;
}

function createCorner(
  centre: Point,
  arm: Arm,
  next: Arm,
  turn: number,
  round: number | undefined,
): Corner {
  const on = (angle: number, along: number, left: number): Point => ({
    x: centre.x + Math.sin(angle) * along + Math.cos(angle) * left,
    z: centre.z + Math.cos(angle) * along - Math.sin(angle) * left,
  });
  const line = (fromWidth: number, toWidth: number, radius?: number) => {
    const start = on(arm.angle, arm.mouth, fromWidth);
    const end = on(next.angle, next.mouth, -toWidth);
    if (radius) {
      const from = arm.angle + Math.asin(fromWidth / radius);
      const to = arm.angle + turn - Math.asin(toWidth / radius);
      const steps = Math.ceil(turn * 9);
      const arc = Array.from({ length: steps + 1 }, (_, i) =>
        on(from + ((to - from) * i) / steps, radius, 0),
      );
      return [start, ...arc, end];
    }
    // Where the two edges meet; for a road running straight on, halfway.
    const isStraight = Math.abs(turn - Math.PI) < 0.5;
    const bend = isStraight
      ? { x: (start.x + end.x) / 2, z: (start.z + end.z) / 2 }
      : intersect(start, arm.angle, end, next.angle);
    return Array.from({ length: CORNER_STEPS + 1 }, (_, i) => {
      const t = i / CORNER_STEPS;
      const a = (1 - t) * (1 - t);
      const b = 2 * t * (1 - t);
      return {
        x: start.x * a + bend.x * b + end.x * t * t,
        z: start.z * a + bend.z * b + end.z * t * t,
      };
    });
  };
  const footpath = Math.min(arm.left, next.right);
  return {
    kerb: line(arm.halfWidth, next.halfWidth, round),
    outer: line(
      arm.halfWidth + arm.left,
      next.halfWidth + next.right,
      round && round + footpath,
    ),
  };
}

/** Crossing point of two lines given by a point and a heading each. */
export function intersect(
  a: Point,
  headingA: number,
  b: Point,
  headingB: number,
): Point {
  const ax = Math.sin(headingA);
  const az = Math.cos(headingA);
  const bx = Math.sin(headingB);
  const bz = Math.cos(headingB);
  const cross = ax * bz - az * bx;
  if (Math.abs(cross) < 0.05) return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
  const t = ((b.x - a.x) * bz - (b.z - a.z) * bx) / cross;
  return { x: a.x + ax * t, z: a.z + az * t };
}

function isBeyond(road: CityRoad, s: number, dx: number, dz: number): boolean {
  const { heading } = road.at(s);
  const along = dx * Math.sin(heading) + dz * Math.cos(heading);
  return s === 0 ? along < -0.01 : along > 0.01;
}

function junctionSurface(junction: Junction, x: number, z: number): Surface {
  // Ray casting over the outline made of all kerbs.
  let inside = false;
  const { corners } = junction;
  let previous = corners[corners.length - 1].kerb.at(-1);
  for (const { kerb } of corners)
    for (const point of kerb) {
      if (previous && crosses(previous, point, x, z)) inside = !inside;
      previous = point;
    }
  if (inside) return "road";
  for (const { kerb, outer } of corners) {
    let covered = false;
    let last = outer[0];
    for (const point of kerb) {
      if (crosses(last, point, x, z)) covered = !covered;
      last = point;
    }
    for (let i = outer.length - 1; i >= 0; i--) {
      if (crosses(last, outer[i], x, z)) covered = !covered;
      last = outer[i];
    }
    if (covered) return "footpath";
  }
  return "ground";
}

const crosses = (a: Point, b: Point, x: number, z: number): boolean =>
  a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x;
