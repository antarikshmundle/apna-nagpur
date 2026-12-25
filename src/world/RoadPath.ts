import {
  BufferGeometry,
  Float32BufferAttribute,
  MathUtils,
  Path,
} from "three";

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

/** One edge of a ribbon: metres left of the centre line, and height. */
export interface RibbonEdge {
  offset: number | ((s: number) => number);
  y: number;
}

export const FOOTPATH_HEIGHT = 0.15;
const FOOTPATH_WIDTH = 2.6;
const PROMENADE_WIDTH = 5.5;

/** Distance along the loop at which it crosses the Zero Mile roundabout. */
const ZERO_MILE_S = 90;
/** Radius around the roundabout that belongs to the ring, not the loop. */
const RING_CLEARANCE = 16;

/**
 * The hero loop: Zero Mile -> north through Sitabuldi -> west under the metro
 * -> south along Futala Lake -> back. Everything is placed by distance `s`
 * along it and a sideways offset.
 */
export class RoadPath {
  readonly length: number;
  /** Straights and landmarks other modules lay things out against. */
  readonly marks: {
    marketStart: number;
    marketEnd: number;
    metroStart: number;
    metroEnd: number;
    lakeStart: number;
    lakeEnd: number;
    southStart: number;
    southEnd: number;
  };
  /** Loop range excluding the roundabout; `end` may exceed `length`. */
  readonly open: { start: number; end: number };

  private readonly xs: number[] = [];
  private readonly zs: number[] = [];
  private readonly step: number;

  constructor() {
    const path = new Path()
      .moveTo(0, -90)
      .lineTo(0, 200)
      .bezierCurveTo(0, 220, 12, 232, 32, 232)
      .lineTo(150, 232)
      .bezierCurveTo(178, 232, 195, 215, 195, 187)
      .bezierCurveTo(195, 135, 170, 115, 170, 65)
      .bezierCurveTo(170, 15, 192, -35, 192, -85)
      .bezierCurveTo(192, -113, 175, -130, 147, -130)
      .lineTo(38, -130)
      .bezierCurveTo(14, -130, 0, -114, 0, -90);
    path.arcLengthDivisions = 1200;
    this.length = path.getLength();
    const count = Math.round(this.length);
    this.step = this.length / count;
    for (const point of path.getSpacedPoints(count).slice(0, count)) {
      this.xs.push(point.x);
      this.zs.push(point.y);
    }
    const near = (x: number, z: number) => this.nearest(x, z).s;
    this.marks = {
      marketStart: near(0, 32),
      marketEnd: near(0, 194),
      metroStart: near(38, 232),
      metroEnd: near(148, 232),
      lakeStart: near(195, 187),
      lakeEnd: near(192, -85),
      southStart: near(142, -130),
      southEnd: near(40, -130),
    };
    this.open = {
      start: ZERO_MILE_S + RING_CLEARANCE,
      end: this.length + ZERO_MILE_S - RING_CLEARANCE,
    };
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

  /** Half the asphalt width: tight in the market, wide under the metro. */
  readonly halfWidth = (s: number): number => {
    const { marketStart, marketEnd, metroStart, metroEnd } = this.marks;
    const t = this.unwrap(s);
    const { smoothstep } = MathUtils;
    return (
      6 -
      smoothstep(t, marketStart - 14, marketStart) +
      3.5 * smoothstep(t, marketEnd - 8, metroStart - 14) -
      2.5 * smoothstep(t, metroEnd + 6, metroEnd + 50)
    );
  };

  /** Footpath width; the lake side (right) opens into a promenade. */
  footpathWidth(s: number, side: 1 | -1): number {
    if (side === 1) return FOOTPATH_WIDTH;
    const { lakeStart, lakeEnd } = this.marks;
    const t = this.unwrap(s);
    const { smoothstep } = MathUtils;
    const lake =
      smoothstep(t, lakeStart - 25, lakeStart) -
      smoothstep(t, lakeEnd, lakeEnd + 25);
    return MathUtils.lerp(FOOTPATH_WIDTH, PROMENADE_WIDTH, lake);
  }

  /** Offset of the footpath's outer edge on the given side. */
  outerEdge(s: number, side: 1 | -1): number {
    return side * (this.halfWidth(s) + this.footpathWidth(s, side));
  }

  /** Measures from the roundabout, so ranges across s = 0 stay ordered. */
  unwrap(s: number): number {
    const wrapped = MathUtils.euclideanModulo(s, this.length);
    return wrapped < ZERO_MILE_S ? wrapped + this.length : wrapped;
  }

  /**
   * Strip of road surface between two edges, following the curve. `left` must
   * be the edge further left (or higher, for a wall facing the road's right).
   * UVs are in metres: u along the road, v across it.
   */
  ribbon(
    from: number,
    to: number,
    left: RibbonEdge,
    right: RibbonEdge,
    spacing = 2,
  ): BufferGeometry {
    const rows = Math.max(1, Math.ceil((to - from) / spacing));
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const s = MathUtils.lerp(from, to, i / rows);
      for (const { offset, y } of [left, right]) {
        const across = typeof offset === "number" ? offset : offset(s);
        const point = this.at(s, across);
        positions.push(point.x, y, point.z);
        uvs.push(s, across + y);
      }
      if (i < rows) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }
}
