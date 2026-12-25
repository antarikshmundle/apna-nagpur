import { MathUtils } from "three";

export interface RoadPoint {
  x: number;
  z: number;
  /** Direction of travel; also the yaw that points a model along the road. */
  heading: number;
}

export interface NearestRoad {
  /** Metres along the loop, 0 <= s < length. */
  s: number;
  /** Metres from the centre line, positive to the left. */
  offset: number;
}

/** Closed curve stored as evenly spaced points, addressed by distance `s`. */
export class SampledLoop {
  private readonly xs: number[];
  private readonly zs: number[];
  private readonly step: number;

  /** @param points Evenly spaced, without repeating the first at the end. */
  constructor(
    points: readonly { x: number; z: number }[],
    readonly length: number,
  ) {
    this.xs = points.map((point) => point.x);
    this.zs = points.map((point) => point.z);
    this.step = length / points.length;
  }

  at(s: number, offset = 0): RoadPoint {
    const n = this.xs.length;
    const position = MathUtils.euclideanModulo(s / this.step, n);
    const i = Math.floor(position) % n;
    const j = (i + 1) % n;
    const k = (i + 2) % n;
    const h = (i + n - 1) % n;
    const t = position - Math.floor(position);
    // Central differences at both ends keep normals continuous.
    const tx = MathUtils.lerp(this.xs[j] - this.xs[h], this.xs[k] - this.xs[i], t);
    const tz = MathUtils.lerp(this.zs[j] - this.zs[h], this.zs[k] - this.zs[i], t);
    const heading = Math.atan2(tx, tz);
    return {
      x: MathUtils.lerp(this.xs[i], this.xs[j], t) + Math.cos(heading) * offset,
      z: MathUtils.lerp(this.zs[i], this.zs[j], t) - Math.sin(heading) * offset,
      heading,
    };
  }

  nearest(x: number, z: number): NearestRoad {
    const { xs, zs } = this;
    let best = 0;
    let bestSq = Infinity;
    for (let i = 0; i < xs.length; i++) {
      const dx = x - xs[i];
      const dz = z - zs[i];
      const sq = dx * dx + dz * dz;
      if (sq < bestSq) {
        bestSq = sq;
        best = i;
      }
    }
    // Refine from the closest sample to the true foot of the perpendicular.
    const s = best * this.step;
    const point = this.at(s);
    const dx = x - point.x;
    const dz = z - point.z;
    const sin = Math.sin(point.heading);
    const cos = Math.cos(point.heading);
    const along = MathUtils.clamp(dx * sin + dz * cos, -this.step, this.step);
    return {
      s: MathUtils.euclideanModulo(s + along, this.length),
      offset: dx * cos - dz * sin,
    };
  }
}
