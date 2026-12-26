import type { Point } from "@/types";
import type { JunctionId } from "./cityPlan";
import { box, isFree, post, setFrame, type WorldContext } from "./context";
import { STOP_LINE } from "./roads";

/** Arms of a junction that face each other get green together. */
export type SignalGroup = 0 | 1;

/** Timing of one junction. */
export interface SignalPlan {
  junction: JunctionId;
  /** Seconds of green for each group. */
  green: readonly [number, number];
  /** Seconds into its round when the game starts. */
  offset: number;
  /**
   * Metres from the kerb to the posts. Street lamps, gantries and the arches
   * at the lake stand further back, and would hide a post in line with them.
   */
  setback: number;
}

/** Seconds of amber after every green, then of red for everyone. */
export const AMBER = 2.5;
export const ALL_RED = 1.5;

/** Every junction with traffic lights. All rounds last 32 s. */
export const SIGNAL_PLANS: readonly SignalPlan[] = [
  { junction: "dharampeth", green: [12, 12], offset: 0, setback: 0.55 },
  { junction: "eastCircle", green: [14, 10], offset: 12, setback: 0.25 },
  { junction: "samvidhan", green: [10, 14], offset: 24, setback: 0.25 },
  { junction: "lakeside", green: [14, 10], offset: 18, setback: 0.25 },
  { junction: "varietySquare", green: [10, 14], offset: 0, setback: 0.25 },
  { junction: "marketCorner", green: [10, 14], offset: 2, setback: 0.25 },
];

/** One road into a junction with traffic lights. */
export interface SignalArm {
  junction: JunctionId;
  group: SignalGroup;
  /** Middle of the stop line, facing the junction. */
  stop: Point & { heading: number };
  /** Post with the lamps; its yaw looks at the waiting traffic. */
  post: Point & { yaw: number };
}

/** Centre of the red, amber and green lamp on the front of a post. */
export const LAMPS = { heights: [3.9, 3.55, 3.2], front: 0.17 } as const;

/** Where a post may stand, in metres from the mouth of the road. */
const POST_SPOTS = [4.2, 3.6, 4.8, 3, 5.4];
const DARK = 0x1c1e20;

/**
 * Traffic lights for every road into a junction, on the left just past the
 * stop line. Posts join the city's own mesh, so only the lamps get drawn
 * separately. Call it last, as it steers clear of everything else.
 */
export function buildSignals(
  ctx: WorldContext,
  { junction, setback }: SignalPlan,
): SignalArm[] {
  const { city, solid, colliders, network } = ctx;
  return network.junction(junction).arms.flatMap(({ road, atStart, angle, halfWidth }) => {
    const heading = angle + Math.PI;
    const inward = (metres: number) => (atStart ? metres : road.length - metres);
    // Offsets count to the left of the road's own direction.
    const left = atStart ? -1 : 1;
    const foot = POST_SPOTS.map((metres) =>
      road.at(inward(metres), left * (halfWidth + setback)),
    ).find(({ x, z }) => isFree(ctx, x, z, 0.35));
    if (!foot) return [];

    setFrame(city, foot.x, foot.z, angle);
    city.add(solid, post(0.07, 4.2, DARK, 6), [0, 2.1, 0]);
    for (const [i, color] of [0xf0b323, DARK, 0xf0b323].entries())
      city.add(solid, post(0.1, 0.35, color, 6), [0, 0.3 + i * 0.35, 0]);
    city.add(solid, box(0.36, 1.15, 0.24, DARK), [0, LAMPS.heights[1], 0.03]);
    for (const height of LAMPS.heights)
      city.add(solid, box(0.28, 0.03, 0.18, DARK), [0, height + 0.15, 0.23]);
    city.frame.identity();
    colliders.push({ x: foot.x, z: foot.z, radius: 0.13 });

    const { x, z } = road.at(inward(STOP_LINE), left * halfWidth * 0.52);
    return {
      junction,
      group: Math.abs(Math.cos(heading)) > 0.7 ? 0 : 1,
      stop: { x, z, heading },
      post: { x: foot.x, z: foot.z, yaw: angle },
    };
  });
}
