import { MathUtils, Path } from "three";
import type { RoadSpec } from "./Road";

/**
 * The map of Nagpur, in metres. +X is west and +Z is north, with the Zero Mile
 * Stone at the origin:
 *
 *   futalaNorth ── market corner ── metro road ── varietySquare ── Civil Lines
 *        │              │ link         gali ╲        │ market          │
 *    lakeside ─── dharampeth ── WHC Road ─────── zeroMile ───────── eastCircle
 *        │              │ stupa                      │ Civil Lines      │
 *        └────────── south road ───────────────── samvidhan ────────────┘
 */
export type JunctionId =
  | "zeroMile"
  | "galiMarket"
  | "varietySquare"
  | "galiMetro"
  | "marketCorner"
  | "dharampeth"
  | "lakeside"
  | "stupaPlaza"
  | "samvidhan"
  | "eastCircle";

export type RoadId =
  | "marketSouth"
  | "marketNorth"
  | "metroEast"
  | "metroWest"
  | "gali"
  | "lakeNorth"
  | "lakeSouth"
  | "link"
  | "whcEast"
  | "whcWest"
  | "avenue"
  | "civilSouth"
  | "civilEast"
  | "ringNorth"
  | "ringSouth";

export interface JunctionSpec {
  x: number;
  z: number;
  /** Radius of the ring road, for roundabouts and turning circles. */
  round?: number;
}

export const JUNCTIONS: Record<JunctionId, JunctionSpec> = {
  zeroMile: { x: 0, z: 0, round: 21 },
  galiMarket: { x: 0, z: 118 },
  varietySquare: { x: 0, z: 230 },
  galiMetro: { x: 74, z: 230 },
  marketCorner: { x: 170, z: 230 },
  dharampeth: { x: 170, z: 0 },
  lakeside: { x: 300, z: 0 },
  stupaPlaza: { x: 170, z: -60, round: 13 },
  samvidhan: { x: 0, z: -200 },
  eastCircle: { x: -215, z: 0 },
};

/** The elevated metro runs due east-west above the metro road. */
export const METRO_Z = 230;
/** The lake lies beyond the promenade between these two latitudes. */
export const LAKE = { north: 172, south: -128 };

const PROMENADE = 5.5;
const NARROW = 2.6;
const { smoothstep, lerp } = MathUtils;
const straight = (a: JunctionId, b: JunctionId) =>
  new Path()
    .moveTo(JUNCTIONS[a].x, JUNCTIONS[a].z)
    .lineTo(JUNCTIONS[b].x, JUNCTIONS[b].z);

export const ROADS: readonly RoadSpec<RoadId, JunctionId>[] = [
  // Sitabuldi.
  {
    id: "marketSouth",
    from: "zeroMile",
    to: "galiMarket",
    line: straight("zeroMile", "galiMarket"),
    halfWidth: 5,
    left: NARROW,
    right: NARROW,
  },
  {
    id: "marketNorth",
    from: "galiMarket",
    to: "varietySquare",
    line: straight("galiMarket", "varietySquare"),
    halfWidth: 5,
    left: NARROW,
    right: NARROW,
  },
  {
    id: "metroEast",
    from: "varietySquare",
    to: "galiMetro",
    line: straight("varietySquare", "galiMetro"),
    halfWidth: 9,
    left: NARROW,
    right: NARROW,
  },
  {
    id: "metroWest",
    from: "galiMetro",
    to: "marketCorner",
    line: straight("galiMetro", "marketCorner"),
    halfWidth: 9,
    left: NARROW,
    right: NARROW,
  },
  {
    id: "gali",
    from: "galiMarket",
    to: "galiMetro",
    line: new Path()
      .moveTo(0, 118)
      .lineTo(26, 118)
      .bezierCurveTo(48, 118, 48, 118, 48, 140)
      .bezierCurveTo(48, 166, 74, 158, 74, 188)
      .lineTo(74, 230),
    halfWidth: 2.4,
    left: 0.6,
    right: 0.6,
  },
  // Futala Lake.
  {
    id: "lakeNorth",
    from: "marketCorner",
    to: "lakeside",
    line: new Path()
      .moveTo(170, 230)
      .lineTo(250, 230)
      .bezierCurveTo(290, 230, 326, 214, 326, 172)
      .bezierCurveTo(326, 116, 300, 98, 300, 40)
      .lineTo(300, 0),
    halfWidth: 8,
    left: NARROW,
    right: (s) => lerp(NARROW, PROMENADE, smoothstep(s, 90, 125)),
  },
  {
    id: "lakeSouth",
    from: "lakeside",
    to: "samvidhan",
    line: new Path()
      .moveTo(300, 0)
      .lineTo(300, -30)
      .bezierCurveTo(300, -72, 326, -86, 326, -128)
      .bezierCurveTo(326, -176, 300, -200, 258, -200)
      .lineTo(0, -200),
    halfWidth: 7,
    left: NARROW,
    right: (s) => lerp(PROMENADE, NARROW, smoothstep(s, 125, 155)),
  },
  // Dharampeth and Deekshabhoomi.
  {
    id: "link",
    from: "marketCorner",
    to: "dharampeth",
    line: straight("marketCorner", "dharampeth"),
    halfWidth: 6,
    left: NARROW,
    right: NARROW,
  },
  {
    id: "whcEast",
    from: "zeroMile",
    to: "dharampeth",
    line: new Path()
      .moveTo(0, 0)
      .lineTo(34, 0)
      .bezierCurveTo(70, 0, 66, 11, 92, 11)
      .bezierCurveTo(118, 11, 112, 0, 142, 0)
      .lineTo(170, 0),
    halfWidth: 8,
    left: 4,
    right: 4,
  },
  {
    id: "whcWest",
    from: "dharampeth",
    to: "lakeside",
    line: straight("dharampeth", "lakeside"),
    halfWidth: 8,
    left: 4,
    right: 4,
  },
  {
    id: "avenue",
    from: "dharampeth",
    to: "stupaPlaza",
    line: straight("dharampeth", "stupaPlaza"),
    halfWidth: 6,
    left: NARROW,
    right: NARROW,
  },
  // Civil Lines.
  {
    id: "civilSouth",
    from: "samvidhan",
    to: "zeroMile",
    line: straight("samvidhan", "zeroMile"),
    halfWidth: 9,
    left: 3.6,
    right: 3.6,
  },
  {
    id: "civilEast",
    from: "zeroMile",
    to: "eastCircle",
    line: straight("zeroMile", "eastCircle"),
    halfWidth: 8,
    left: 3.6,
    right: 3.6,
  },
  {
    id: "ringNorth",
    from: "varietySquare",
    to: "eastCircle",
    line: new Path()
      .moveTo(0, 230)
      .lineTo(-150, 230)
      .bezierCurveTo(-190, 230, -215, 205, -215, 165)
      .lineTo(-215, 0),
    halfWidth: 8,
    left: NARROW,
    right: NARROW,
  },
  {
    id: "ringSouth",
    from: "eastCircle",
    to: "samvidhan",
    line: new Path()
      .moveTo(-215, 0)
      .lineTo(-215, -140)
      .bezierCurveTo(-215, -178, -193, -200, -155, -200)
      .lineTo(0, -200),
    halfWidth: 8,
    left: NARROW,
    right: NARROW,
  },
];

/**
 * Traffic circuits. Each one keeps a single city block on its left, and the
 * last goes round the outside of them all. With left-hand driving that uses
 * every lane at most once, so no two circuits ever share a lane or cross.
 */
export const CIRCUITS: readonly (readonly JunctionId[])[] = [
  ["zeroMile", "galiMarket", "varietySquare", "galiMetro", "marketCorner", "dharampeth"],
  ["dharampeth", "marketCorner", "lakeside"],
  ["samvidhan", "zeroMile", "dharampeth", "lakeside"],
  ["samvidhan", "eastCircle", "zeroMile"],
  ["eastCircle", "varietySquare", "galiMarket", "zeroMile"],
  ["varietySquare", "eastCircle", "samvidhan", "lakeside", "marketCorner", "galiMetro"],
];
