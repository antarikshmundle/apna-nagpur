import { CatmullRomCurve3, Vector3 } from "three";
import { ZERO_MILE_S, type RoadPath } from "./RoadPath";
import { SampledLoop } from "./SampledLoop";

/** Radius at which traffic circulates around Zero Mile. */
const CIRCLE_RADIUS = 12;
/** Where lanes leave the straight road for the roundabout, in metres. */
const MERGE_DISTANCE = 23;
const WAYPOINT_SPACING = 6;

/**
 * Waypoints for one direction of traffic, kept to the left as in India and
 * passing clockwise around the roundabout. `offset` is positive to the
 * driver's left whichever way the route runs.
 */
export class LaneRoute extends SampledLoop {
  /** @param direction 1 follows the loop (north from Zero Mile), -1 opposes. */
  constructor(path: RoadPath, direction: 1 | -1) {
    const waypoints: Vector3[] = [];
    const from = ZERO_MILE_S + MERGE_DISTANCE;
    const span = path.length - MERGE_DISTANCE * 2;
    const count = Math.round(span / WAYPOINT_SPACING);
    for (let i = 0; i <= count; i++) {
      const t = direction === 1 ? i / count : 1 - i / count;
      const s = from + span * t;
      const lane = direction * path.halfWidth(s) * 0.52;
      const { x, z } = path.at(s, lane);
      waypoints.push(new Vector3(x, 0, z));
    }
    // Northbound riders pass west (+X) of the island, southbound riders east.
    for (const angle of [2.45, 2, 1.57, 1.14, 0.69]) {
      const a = direction === 1 ? angle : angle - Math.PI;
      waypoints.push(
        new Vector3(Math.sin(a) * CIRCLE_RADIUS, 0, Math.cos(a) * CIRCLE_RADIUS),
      );
    }
    const curve = new CatmullRomCurve3(waypoints, true, "centripetal");
    curve.arcLengthDivisions = 2400;
    const length = curve.getLength();
    const samples = Math.round(length / 1.5);
    super(curve.getSpacedPoints(samples).slice(0, samples), length);
  }
}
