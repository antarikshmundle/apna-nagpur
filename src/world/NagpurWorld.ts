import {
  AdditiveBlending,
  BufferGeometry,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  Float32BufferAttribute,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { disposeObject3D } from "@/engine/dispose";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type {
  BoxCollider,
  Collider,
  MapData,
  Point,
  Speedbreaker,
  ZoneName,
} from "@/types";
import { castToTallBoxes, findContact } from "./collision";
import {
  addInstances,
  box,
  post,
  seededRandom,
  type WorldContext,
} from "./context";
import { addKiosk, addWall, buildFutala, lakeShore } from "./futala";
import type { LakeWater } from "./LakeWater";
import { RoadPath } from "./RoadPath";
import { buildRoads, RING_RADIUS, surfaceHeight } from "./roads";
import { SignageGenerator } from "./SignageGenerator";
import { buildSitabuldi } from "./sitabuldi";
import { buildZeroMile } from "./zeroMile";

/** Compound wall around the rideable area. */
const EDGE = { east: -85, west: 325, south: -178, north: 280 };
/** Ground continues past the wall until the haze hides it. */
const HORIZON = 300;

/** The playable city: Zero Mile -> Sitabuldi -> Futala Lake and back. */
export class NagpurWorld {
  readonly object = new Group();
  readonly colliders: Collider[] = [];
  readonly speedbreakers: Speedbreaker[] = [];
  /** Left lane south of the roundabout, facing the Zero Mile. */
  readonly spawn = { x: 2.6, z: -28, heading: 0 };

  /** Delivery stops, both in the left lane of the loop. */
  readonly pickup: Point;
  readonly dropoff: Point;

  readonly path = new RoadPath();
  readonly signs: SignageGenerator;
  private readonly water: LakeWater;
  private readonly tallBoxes: BoxCollider[];

  constructor(maxAnisotropy: number) {
    const anisotropy = Math.min(maxAnisotropy, 8);
    this.signs = new SignageGenerator(anisotropy);
    const ctx: WorldContext = {
      root: this.object,
      path: this.path,
      signs: this.signs,
      solid: new MeshLambertMaterial({ vertexColors: true }),
      colliders: this.colliders,
      speedbreakers: this.speedbreakers,
      lamps: [],
      trees: [],
      random: seededRandom(440001), // Nagpur's PIN code.
    };

    this.addGround(ctx);
    buildRoads(ctx, anisotropy);
    buildZeroMile(ctx);
    buildSitabuldi(ctx);
    this.water = buildFutala(ctx, EDGE.west);
    this.pickup = this.addPickupTapri(ctx);
    const dropS = this.path.marks.lakeEnd - 42;
    this.dropoff = this.path.at(dropS, 2.4);
    this.addCompoundWall(ctx);
    this.scatterTrees(ctx);
    this.addTrees(ctx);
    this.addLamps(ctx);
    // Round metro pillars are close enough to square for sight lines.
    this.tallBoxes = this.colliders
      .filter((c) => c.tall)
      .map((c) =>
        "radius" in c
          ? { x: c.x, z: c.z, halfX: c.radius, halfZ: c.radius, yaw: 0 }
          : c,
      );
  }

  update(dt: number): void {
    this.water.update(dt);
  }

  surfaceHeight(x: number, z: number): number {
    return surfaceHeight(this.path, this.speedbreakers, x, z);
  }

  zoneAt(x: number, z: number): ZoneName {
    if (Math.hypot(x, z) < 38) return "ZERO MILE";
    const { lakeStart, lakeEnd } = this.path.marks;
    const s = this.path.unwrap(this.path.nearest(x, z).s);
    if (s < lakeStart - 30) return "SITABULDI MARKET";
    if (s < lakeEnd + 30) return "FUTALA LAKE";
    return "ZERO MILE";
  }

  /** Whether a circle on the ground touches no static obstacle. */
  isClear(x: number, z: number, radius: number): boolean {
    return !this.colliders.some((c) => findContact(x, z, radius, c));
  }

  isInsideBuilding(x: number, z: number): boolean {
    return this.tallBoxes.some((c) => findContact(x, z, 0.12, c));
  }

  /** Free distance for the chase camera before it would enter a building. */
  clearance(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    maxDistance: number,
  ): number {
    return castToTallBoxes(this.tallBoxes, x, z, dirX, dirZ, maxDistance);
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
    this.signs.dispose();
  }

  mapData(): MapData {
    const { path } = this;
    const { marketStart, marketEnd, lakeStart, lakeEnd } = path.marks;
    const outline: Point[] = [];
    for (let s = 0; s < path.length; s += 6) outline.push(path.at(s));
    // Initials sit inside the loop, clear of the line.
    return {
      outline,
      labels: [
        { text: "ZM", ...path.at(90, 50) },
        { text: "SB", ...path.at((marketStart + marketEnd) / 2, 50) },
        { text: "FL", ...path.at((lakeStart + lakeEnd) / 2, 50) },
      ],
    };
  }

  /** Tarri poha stall between Zero Mile and the market; returns its zone. */
  private addPickupTapri(ctx: WorldContext): Point {
    const { path } = this;
    const s = path.marks.marketStart - 4;
    const stall = path.at(s, path.outerEdge(s, 1) + 1.1);
    const yaw = stall.heading - Math.PI / 2;
    const batch = new MeshBatcher();
    batch.add(
      ctx.solid,
      box(2.4, 0.15, 3.8, 0xb09a83),
      [stall.x, 0.075, stall.z],
      [0, stall.heading, 0],
    );
    addKiosk(ctx, batch, stall, yaw, "tarriPoha", 0xe4572e);
    batch.build(this.object);
    return path.at(s, 2.6);
  }

  /** Dusty earth with the lake cut out of its western side. */
  private addGround(ctx: WorldContext): void {
    const shore = lakeShore(ctx);
    const west = EDGE.west + HORIZON;
    const east = EDGE.east - HORIZON;
    const outline = new Shape();
    outline.moveTo(east, EDGE.south - HORIZON);
    outline.lineTo(west, EDGE.south - HORIZON);
    outline.lineTo(west, shore[shore.length - 1].z);
    for (const { x, z } of [...shore].reverse()) outline.lineTo(x, z);
    outline.lineTo(west, shore[0].z);
    outline.lineTo(west, EDGE.north + HORIZON);
    outline.lineTo(east, EDGE.north + HORIZON);
    outline.closePath();

    // Mapping shape Y onto world Z mirrors it, so reverse the triangles too.
    const geometry = new ShapeGeometry(outline).rotateX(Math.PI / 2);
    const index = geometry.getIndex();
    if (index)
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 1));
        index.setX(i + 1, a);
      }
    geometry.computeVertexNormals();

    const map = createCanvasTexture(512, 512, (c) => {
      c.fillStyle = "#a07c58";
      c.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 5200; i++) {
        const grass = Math.random() < 0.42;
        c.fillStyle = grass
          ? `rgba(${92 + Math.random() * 40},${104 + Math.random() * 28},52,0.5)`
          : `rgba(${140 + Math.random() * 50},${104 + Math.random() * 38},74,0.4)`;
        const size = 2 + Math.random() * 5;
        c.fillRect(Math.random() * 512, Math.random() * 512, size, size);
      }
    });
    map.wrapS = map.wrapT = RepeatWrapping;
    map.repeat.setScalar(1 / 14); // Shape UVs are in metres.
    map.anisotropy = 4;
    const ground = new Mesh(geometry, new MeshLambertMaterial({ map }));
    ground.receiveShadow = true;
    this.object.add(ground);
  }

  private addCompoundWall(ctx: WorldContext): void {
    const { east, west, south, north } = EDGE;
    const shore = lakeShore(ctx);
    const style = { top: 2.3, thickness: 0.5, color: 0xe3cfa9 };
    const batch = new MeshBatcher();
    const corner = (x: number, z: number) => ({ x, z });
    addWall(ctx, batch, corner(east, south), corner(west, south), style);
    addWall(ctx, batch, corner(east, north), corner(west, north), style);
    addWall(ctx, batch, corner(east, south), corner(east, north), style);
    // The western side opens onto the lake, which has its own parapet.
    addWall(ctx, batch, corner(west, south), corner(west, shore[shore.length - 1].z), style);
    addWall(ctx, batch, corner(west, shore[0].z), corner(west, north), style);
    batch.build(this.object);
  }

  /** Fills open ground with trees, clear of roads and buildings. */
  private scatterTrees(ctx: WorldContext): void {
    const { random, path, trees } = ctx;
    for (let i = 0; i < 260 && trees.length < 105; i++) {
      const x = EDGE.east + 6 + random() * (210 - EDGE.east);
      const z = EDGE.south + 6 + random() * (EDGE.north - EDGE.south - 12);
      const { s, offset } = path.nearest(x, z);
      const side = offset > 0 ? 1 : -1;
      if (Math.abs(offset) < Math.abs(path.outerEdge(s, side)) + 2.5) continue;
      if (Math.hypot(x, z) < RING_RADIUS + 5) continue;
      // Right of the road along the lake is water.
      const t = path.unwrap(s);
      if (side < 0 && t > path.marks.lakeStart - 8 && t < path.marks.lakeEnd + 8)
        continue;
      const blocked = this.colliders.some((c) => {
        const reach = "radius" in c ? c.radius : Math.min(Math.hypot(c.halfX, c.halfZ), 9);
        return Math.hypot(c.x - x, c.z - z) < reach + 2.5;
      });
      if (!blocked) trees.push({ x, z });
    }
  }

  private addTrees({ trees, random, solid, colliders }: WorldContext): void {
    const crowns = [0x5f7a33, 0x6f8638, 0x4d6b30, 0x86903d];
    const placed = trees.map(({ x, z }) => ({
      x,
      z,
      yaw: random() * Math.PI * 2,
      scale: 0.8 + random() * 0.55,
      color: crowns[Math.floor(random() * crowns.length)],
    }));
    const trunk = post(0.17, 2.6, 0x6b4a31, 6).translate(0, 1.3, 0);
    // Without the colour, which would tint the bark as well.
    const trunks = placed.map(({ x, z, yaw, scale }) => ({ x, z, yaw, scale }));
    addInstances(this.object, trunk, solid, trunks);

    const foliage = new MeshLambertMaterial({ flatShading: true });
    const crown = new MeshBatcher()
      .add(foliage, new IcosahedronGeometry(1.7, 1), [0, 3.7, 0], [0, 0, 0], [1, 0.8, 1])
      .add(foliage, new IcosahedronGeometry(1.15, 1), [1, 3.2, 0.5], [0, 1, 0], [1, 0.8, 1])
      .add(foliage, new IcosahedronGeometry(1.2, 1), [-0.8, 3.4, -0.7], [0, 2, 0], [1, 0.85, 1])
      .merge();
    addInstances(this.object, crown, foliage, placed);
    for (const { x, z, scale } of placed)
      colliders.push({ x, z, radius: 0.25 * scale });
  }

  private addLamps(ctx: WorldContext): void {
    const { path, lamps, solid, colliders } = ctx;
    const { southStart, southEnd, lakeEnd } = path.marks;
    for (let s = southStart; s < southEnd; s += 28) {
      const { x, z, heading } = path.at(s, path.halfWidth(s) + 0.5);
      lamps.push({ x, z, yaw: heading - Math.PI / 2 });
    }
    for (const s of [lakeEnd + 26, southEnd + 46, southEnd + 72]) {
      const { x, z, heading } = path.at(s, path.halfWidth(s) + 0.5);
      lamps.push({ x, z, yaw: heading - Math.PI / 2 });
    }
    for (const { x, z } of lamps) colliders.push({ x, z, radius: 0.13 });

    // Local +Z points over the road.
    const headZ = 1.05;
    const headY = 5.05;
    const pole = new MeshBatcher()
      .add(solid, post(0.075, 5.2, 0x33403d), [0, 2.6, 0])
      .add(solid, post(0.16, 0.5, 0x33403d), [0, 0.25, 0])
      .add(solid, box(0.07, 0.07, 1.1, 0x33403d), [0, 5.18, 0.52])
      .merge();
    addInstances(this.object, pole, solid, lamps);
    addInstances(
      this.object,
      new SphereGeometry(0.19, 10, 8).translate(0, headY, headZ),
      new MeshBasicMaterial({ color: 0xffe2a6 }),
      lamps,
      { castShadow: false, receiveShadow: false },
    );

    const glowMap = createCanvasTexture(64, 64, (c) => {
      const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, "rgba(255,214,140,0.85)");
      gradient.addColorStop(0.35, "rgba(255,180,90,0.25)");
      gradient.addColorStop(1, "rgba(255,160,70,0)");
      c.fillStyle = gradient;
      c.fillRect(0, 0, 64, 64);
    });
    // Halos and pools of light are additive sprites, not real lights.
    const heads = lamps.flatMap(({ x, z, yaw = 0 }) => [
      x + Math.sin(yaw) * headZ,
      headY,
      z + Math.cos(yaw) * headZ,
    ]);
    const halo = new BufferGeometry();
    halo.setAttribute("position", new Float32BufferAttribute(heads, 3));
    const additive = {
      map: glowMap,
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      fog: false,
    };
    this.object.add(new Points(halo, new PointsMaterial({ ...additive, size: 2.4 })));
    addInstances(
      this.object,
      new PlaneGeometry(7, 7).rotateX(-Math.PI / 2).translate(0, 0.17, headZ),
      new MeshBasicMaterial({ ...additive, opacity: 0.3 }),
      lamps,
      { castShadow: false, receiveShadow: false },
    );
  }
}
