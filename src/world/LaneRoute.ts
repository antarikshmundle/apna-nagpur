import { CatmullRomCurve3, Vector3 } from "three";
import type { Point } from "@/types";
import type { JunctionId } from "./cityPlan";
import { intersect, type RoadNetwork } from "./RoadNetwork";
import { SampledPath, type RoadPoint } from "./SampledPath";

const WAYPOINT_SPACING = 6;

/**
 * Closed traffic circuit through a list of junctions, kept to the left as in
 * India. `offset` is positive to the driver's left whichever way a road runs.
 */
export class LaneRoute extends SampledPath {
  constructor(network: RoadNetwork, circuit: readonly JunctionId[]) {
    const legs = circuit.map((from, i) =>
      laneAlong(network, from, circuit[(i + 1) % circuit.length]),
    );
    const waypoints: Vector3[] = [];
    const add = ({ x, z }: Point) => waypoints.push(new Vector3(x, 0, z));
    legs.forEach((leg, i) => {
      leg.forEach(add);
      // Sweep through the junction from this lane into the next one.
      const from = leg[leg.length - 1];
      const to = legs[(i + 1) % legs.length][0];
      const bend = intersect(from, from.heading, to, to.heading);
      for (const t of [0.25, 0.5, 0.75]) {
        const a = (1 - t) * (1 - t);
        const b = 2 * t * (1 - t);
        add({
          x: from.x * a + bend.x * b + to.x * t * t,
          z: from.z * a + bend.z * b + to.z * t * t,
        });
      }
    });
    const curve = new CatmullRomCurve3(waypoints, true, "centripetal");
    curve.arcLengthDivisions = 2400;
    const length = curve.getLength();
    const samples = Math.round(length / 1.5);
    super(curve.getSpacedPoints(samples).slice(0, samples), length, true);
  }
}

/** Points down the left lane from one junction to the next. */
function laneAlong(
  network: RoadNetwork,
  from: JunctionId,
  to: JunctionId,
): RoadPoint[] {
  const road = network.between(from, to);
  const forward = road.from === from;
  const lane = (forward ? 1 : -1) * road.halfWidth * 0.52;
  const count = Math.max(1, Math.round(road.length / WAYPOINT_SPACING));
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = forward ? i / count : 1 - i / count;
    const point = road.at(road.length * t, lane);
    return { ...point, heading: point.heading + (forward ? 0 : Math.PI) };
  });
}
