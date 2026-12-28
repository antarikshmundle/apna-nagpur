import { MathUtils } from "three";
import type { RoadId } from "./cityPlan";
import type { CityRoad, RoadNetwork } from "./RoadNetwork";
import type { Side } from "./Road";
import type { RoadPoint } from "./SampledPath";

/** Where people stroll up and down, always along one side of one road. */
export interface WalkPlan {
  road: RoadId;
  side: Side;
  /** Metres along the road between the two U-turns. */
  from: number;
  to: number;
  /** Metres from the kerb to the nearer lane. */
  fromKerb: number;
  people: number;
}

/** Stays clear of junctions, side lanes, poles, cows, carts and groups. */
export const WALKS: readonly WalkPlan[] = [
  // Sitabuldi market.
  { road: "marketSouth", side: -1, from: 39, to: 85, fromKerb: 1.35, people: 4 },
  { road: "marketNorth", side: 1, from: 37, to: 91, fromKerb: 1.35, people: 4 },
  // Around the Zero Mile. The southern one ends well short of a cart.
  { road: "civilSouth", side: -1, from: 84, to: 138, fromKerb: 1.4, people: 3 },
  { road: "civilEast", side: 1, from: 4, to: 86, fromKerb: 1.4, people: 3 },
  // Futala promenade.
  { road: "lakeNorth", side: -1, from: 140, to: 300, fromKerb: 1.35, people: 6 },
];

/** Metres between the way out and the way back, so that people can pass. */
const LANE_GAP = 0.6;
const TURN_RADIUS = LANE_GAP / 2;
const TURN_LENGTH = Math.PI * TURN_RADIUS;
/** Metres between the points at which a walk gets measured. */
const SAMPLE = 0.1;

/**
 * Closed loop on one footpath: out along the lane nearer the kerb, a U-turn,
 * back along the farther one and another U-turn. It never leaves the footpath.
 */
export class FootpathWalk {
  readonly length: number;
  private readonly road: CityRoad;
  private readonly stretch: number;
  /**
   * Position in the loop as laid out along the road, at evenly spaced walking
   * distances. In a bend, the footpath is longer or shorter than the road.
   */
  private readonly marks: readonly number[];

  constructor(
    network: RoadNetwork,
    private readonly plan: WalkPlan,
  ) {
    this.road = network.road(plan.road);
    this.stretch = plan.to - plan.from;
    const loop = 2 * (this.stretch + TURN_LENGTH);
    const count = Math.round(loop / SAMPLE);
    const walked = [0];
    for (let i = 1; i <= count; i++) {
      const a = this.locate(((i - 1) / count) * loop);
      const b = this.locate((i / count) * loop);
      walked.push(walked[i - 1] + Math.hypot(b.x - a.x, b.z - a.z));
    }
    this.length = walked[count];
    let i = 0;
    this.marks = walked.map((_, k) => {
      const distance = (k / count) * this.length;
      while (i < count - 1 && walked[i + 1] < distance) i++;
      const part = (distance - walked[i]) / (walked[i + 1] - walked[i]);
      return ((i + part) / count) * loop;
    });
  }

  /** Any distance will do: the loop repeats in both directions. */
  at(distance: number): RoadPoint {
    const { marks, length } = this;
    const spot =
      (MathUtils.euclideanModulo(distance, length) / length) * (marks.length - 1);
    const i = Math.min(Math.floor(spot), marks.length - 2);
    return this.locate(MathUtils.lerp(marks[i], marks[i + 1], spot - i));
  }

  /** @param done Metres into the loop, measured along the road. */
  private locate(done: number): RoadPoint {
    const { road, stretch } = this;
    const { side, from, to, fromKerb } = this.plan;
    const half = stretch + TURN_LENGTH;
    const returning = done >= half;
    const leg = returning ? done - half : done;
    /** 0 on the straight, then up to half a circle. */
    const angle = Math.max(leg - stretch, 0) / TURN_RADIUS;
    const along = Math.min(leg, stretch) + Math.sin(angle) * TURN_RADIUS;
    const across = (1 - Math.cos(angle)) * TURN_RADIUS;
    const point = road.at(
      returning ? to - along : from + along,
      side *
        (road.halfWidth + fromKerb + (returning ? LANE_GAP - across : across)),
    );
    point.heading += side * (angle + (returning ? Math.PI : 0));
    return point;
  }
}
