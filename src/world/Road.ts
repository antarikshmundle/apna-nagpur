import {
  BufferGeometry,
  Float32BufferAttribute,
  MathUtils,
  Path,
} from "three";
import { SampledPath } from "./SampledPath";

/** One edge of a ribbon: metres left of the centre line, and height. */
export interface RibbonEdge {
  offset: number | ((s: number) => number);
  y: number;
}

export type Side = 1 | -1;

/** Fixed for the whole road, or varying with the distance along it. */
type Width = number | ((s: number, length: number) => number);

export interface RoadSpec<Id extends string, Node extends string> {
  id: Id;
  from: Node;
  to: Node;
  /** Centre line from junction centre to junction centre. */
  line: Path;
  halfWidth: number;
  /** Footpath widths to the left and right of the direction of travel. */
  left: Width;
  right: Width;
}

export const FOOTPATH_HEIGHT = 0.15;

/**
 * One stretch of road between two junctions. `s` runs from the edge of the
 * first junction (0) to the edge of the next (`length`).
 */
export class Road<Id extends string = string, Node extends string = string>
  extends SampledPath {
  readonly id: Id;
  readonly from: Node;
  readonly to: Node;
  readonly halfWidth: number;
  private readonly widths: Record<Side, Width>;

  /** @param trim Metres at either end that belong to the junctions. */
  constructor(spec: RoadSpec<Id, Node>, trim: readonly [number, number]) {
    const { line } = spec;
    line.arcLengthDivisions = 600;
    const full = line.getLength();
    const length = full - trim[0] - trim[1];
    const count = Math.max(Math.round(length), 2);
    super(
      Array.from({ length: count + 1 }, (_, i) => {
        const point = line.getPointAt((trim[0] + (length * i) / count) / full);
        return { x: point.x, z: point.y };
      }),
      length,
      false,
    );
    this.id = spec.id;
    this.from = spec.from;
    this.to = spec.to;
    this.halfWidth = spec.halfWidth;
    this.widths = { 1: spec.left, [-1]: spec.right } as Record<Side, Width>;
  }

  footpathWidth(s: number, side: Side): number {
    const width = this.widths[side];
    return typeof width === "number" ? width : width(s, this.length);
  }

  /** Offset of the footpath's outer edge on the given side. */
  outerEdge(s: number, side: Side): number {
    return side * (this.halfWidth + this.footpathWidth(s, side));
  }

  /**
   * Strip of surface between two edges, following the curve. `left` must be
   * the edge further left (or higher, for a wall facing the road's right).
   * UVs are in metres: u along the road, v across it.
   */
  ribbon(
    from: number,
    to: number,
    left: RibbonEdge,
    right: RibbonEdge,
    spacing = 3,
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
