import {
  BufferGeometry,
  Float32BufferAttribute,
  MathUtils,
  Path,
} from "three";
import { SampledLoop } from "./SampledLoop";

/** One edge of a ribbon: metres left of the centre line, and height. */
export interface RibbonEdge {
  offset: number | ((s: number) => number);
  y: number;
}

export const FOOTPATH_HEIGHT = 0.15;
const FOOTPATH_WIDTH = 2.6;
const PROMENADE_WIDTH = 5.5;

/** Distance along the loop at which it crosses the Zero Mile roundabout. */
export const ZERO_MILE_S = 90;
/** Radius around the roundabout that belongs to the ring, not the loop. */
const RING_CLEARANCE = 16;

/**
 * The hero loop: Zero Mile -> north through Sitabuldi -> west under the metro
 * -> south along Futala Lake -> back. Everything is placed by distance `s`
 * along it and a sideways offset.
 */
export class RoadPath extends SampledLoop {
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
    const length = path.getLength();
    const count = Math.round(length);
    super(
      path
        .getSpacedPoints(count)
        .slice(0, count)
        .map(({ x, y }) => ({ x, z: y })),
      length,
    );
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
