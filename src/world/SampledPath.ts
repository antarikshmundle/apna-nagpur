import { MathUtils } from "three";
import type { Point } from "@/types";

export interface RoadPoint extends Point {
  /** Direction of travel; also the yaw that points a model along the road. */
  heading: number;
}

export interface NearestOnPath {
  /** Metres along the path. */
  s: number;
  /** Metres from the centre line, positive to the left. */
  offset: number;
}

/** Curve stored as evenly spaced points, addressed by distance `s`. */
export class SampledPath {
  private readonly xs: number[];
  private readonly zs: number[];
  /** Distance between samples. */
  private readonly step: number;

  /**
   * @param points Evenly spaced. A closed path does not repeat its first
   * point; an open one includes both ends.
   */
  constructor(
    points: readonly Point[],
    readonly length: number,
    readonly closed: boolean,
  ) {
    this.xs = points.map((point) => point.x);
    this.zs = points.map((point) => point.z);
    this.step = length / (closed ? points.length : points.length - 1);
  }

  /** Past the ends an open path carries straight on. */
  at(s: number, offset = 0): RoadPoint {
    const { xs, zs, closed } = this;
    const n = xs.length;
    const position = closed
      ? MathUtils.euclideanModulo(s / this.step, n)
      : s / this.step;
    const i = closed
      ? Math.floor(position) % n
      : MathUtils.clamp(Math.floor(position), 0, n - 2);
    const t = closed ? position - Math.floor(position) : position - i;
    const wrap = (k: number) =>
      closed ? (k + n) % n : MathUtils.clamp(k, 0, n - 1);
    const j = wrap(i + 1);
    const k = wrap(i + 2);
    const h = wrap(i - 1);
    // Central differences at both ends keep normals continuous.
    const blend = MathUtils.clamp(t, 0, 1);
    const tx = MathUtils.lerp(xs[j] - xs[h], xs[k] - xs[i], blend);
    const tz = MathUtils.lerp(zs[j] - zs[h], zs[k] - zs[i], blend);
    const heading = Math.atan2(tx, tz);
    return {
      x: MathUtils.lerp(xs[i], xs[j], t) + Math.cos(heading) * offset,
      z: MathUtils.lerp(zs[i], zs[j], t) - Math.sin(heading) * offset,
      heading,
    };
  }

  nearest(x: number, z: number): NearestOnPath {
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
    return this.refine(best, x, z);
  }

  /** From the closest sample to the true foot of the perpendicular. */
  refine(sample: number, x: number, z: number): NearestOnPath {
    const { step, length, closed } = this;
    const s = sample * step;
    const point = this.at(s);
    const dx = x - point.x;
    const dz = z - point.z;
    const sin = Math.sin(point.heading);
    const cos = Math.cos(point.heading);
    const along = s + MathUtils.clamp(dx * sin + dz * cos, -step, step);
    return {
      s: closed
        ? MathUtils.euclideanModulo(along, length)
        : MathUtils.clamp(along, 0, length),
      offset: dx * cos - dz * sin,
    };
  }

  distanceSq(sample: number, x: number, z: number): number {
    const dx = x - this.xs[sample];
    const dz = z - this.zs[sample];
    return dx * dx + dz * dz;
  }

  /** Visits every stored point with its sample index. */
  eachSample(visit: (x: number, z: number, sample: number) => void): void {
    for (let i = 0; i < this.xs.length; i++) visit(this.xs[i], this.zs[i], i);
  }
}
