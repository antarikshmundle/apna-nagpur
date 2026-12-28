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
];

/** Metres between the way out and the way back, so that people can pass. */
const LANE_GAP = 0.6;
const TURN_RADIUS = LANE_GAP / 2;
const TURN_LENGTH = Math.PI * TURN_RADIUS;

/**
 * Closed loop on one footpath: out along the lane nearer the kerb, a U-turn,
 * back along the farther one and another U-turn. It never leaves the footpath.
 */
export class FootpathWalk {
  readonly length: number;
  private readonly road: CityRoad;
  private readonly stretch: number;

  constructor(
    network: RoadNetwork,
    private readonly plan: WalkPlan,
  ) {
    this.road = network.road(plan.road);
    this.stretch = plan.to - plan.from;
    this.length = 2 * (this.stretch + TURN_LENGTH);
  }

  /** Any distance will do: the loop repeats in both directions. */
  at(distance: number): RoadPoint {
    const { road, stretch, length } = this;
    const { side, from, to, fromKerb } = this.plan;
    const done = MathUtils.euclideanModulo(distance, length);
    const returning = done >= length / 2;
    const leg = returning ? done - length / 2 : done;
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
