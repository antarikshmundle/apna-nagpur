import {
  AdditiveBlending,
  BufferGeometry,
  Group,
  InstancedMesh,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  Sphere,
  SphereGeometry,
  Float32BufferAttribute,
  Vector3,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { disposeObject3D } from "@/engine/dispose";
import { MeshBatcher } from "@/engine/MeshBatcher";
import type {
  BoxCollider,
  CircleCollider,
  Collider,
  MapData,
  Point,
  Speedbreaker,
  ZoneName,
} from "@/types";
import { BuildingKit } from "./buildings";
import { buildCivilLines } from "./civilLines";
import { METRO_Z } from "./cityPlan";
import { castToTallBoxes, findContact } from "./collision";
import { buildColony } from "./colony";
import {
  addCopies,
  addInstances,
  box,
  isFree,
  post,
  seededRandom,
  setFrame,
  type Placement,
  type WorldContext,
} from "./context";
import { buildDeekshabhoomi, SKYLINE, STUPA } from "./deekshabhoomi";
import { buildDharampeth } from "./dharampeth";
import { addKiosk, addWall, buildFutala, lakeShore, type Lake } from "./futala";
import { RoadNetwork } from "./RoadNetwork";
import { buildRoads, surfaceHeight } from "./roads";
import { SignageGenerator } from "./SignageGenerator";
import { buildSignals, SIGNAL_PLANS, type SignalArm } from "./signals";
import { buildSitabuldi } from "./sitabuldi";
import { buildViaduct } from "./viaduct";
import { buildZeroMile } from "./zeroMile";

/** Compound wall around the rideable area. */
const EDGE = { east: -252, west: 362, south: -264, north: 268 };
/** Ground continues past the wall until the haze hides it. */
const HORIZON = 300;
/** Side of the square map tiles that merged scenery is split into. */
const TILE = 100;
/** Beyond this the haze has swallowed everything, even at a screen corner. */
const VIEW_DISTANCE = 300;
const MAX_TREES = 330;
/** Air kept between a camera and the walls, so none shows from inside. */
const CAMERA_MARGIN = 0.5;
/** Round obstacles below this radius may pass between camera and rider. */
const SLIM_RADIUS = 1.5;
/** Metro deck, train and wire in cross-section: x is up, z is north. */
const DECK: BoxCollider = { x: 11.5, z: METRO_Z, halfX: 3.7, halfZ: 5, yaw: 0 };

/**
 * The playable city: four districts joined by a network of streets. See
 * cityPlan.ts for the map.
 */
export class NagpurWorld {
  readonly object = new Group();
  readonly colliders: Collider[] = [];
  readonly speedbreakers: Speedbreaker[] = [];
  /** Left lane of the royal road, facing the Zero Mile. */
  readonly spawn = { x: 4.4, z: -46, heading: 0 };

  /** Delivery stops, both in a left-hand lane. */
  readonly pickup: Point;
  readonly dropoff: Point;
  /** Roads that end at traffic lights. */
  readonly signalArms: readonly SignalArm[];

  readonly network = new RoadNetwork();
  readonly signs: SignageGenerator;
  private readonly lake: Lake;
  private readonly tallBoxes: BoxCollider[];
  /** The same, grown by the margin that cameras keep. */
  private readonly cameraBoxes: BoxCollider[];
  /** Metro piers: too thin to push the camera about, but not to be inside. */
  private readonly pillars: CircleCollider[];
  /** Scenery that can be skipped once it is lost in the haze. */
  private readonly distant: { object: Object3D; sphere: Sphere }[] = [];

  constructor(maxAnisotropy: number) {
    const anisotropy = Math.min(maxAnisotropy, 8);
    this.signs = new SignageGenerator(anisotropy);
    const ctx: WorldContext = {
      root: this.object,
      network: this.network,
      city: new MeshBatcher(),
      flat: new MeshBatcher(),
      signs: this.signs,
      solid: new MeshLambertMaterial({ vertexColors: true }),
      colliders: this.colliders,
      speedbreakers: this.speedbreakers,
      lamps: [],
      trees: [],
      random: seededRandom(440001), // Nagpur's PIN code.
    };

    this.addGround();
    buildRoads(ctx, anisotropy);
    buildZeroMile(ctx);
    // Landmarks and fixed props come first; rows of houses fill what is left.
    buildViaduct(ctx);
    buildDeekshabhoomi(ctx);
    this.pickup = this.addPickupTapri(ctx);
    const kit = new BuildingKit(ctx);
    this.lake = buildFutala(ctx, kit, EDGE.west);
    buildSitabuldi(ctx, kit);
    buildDharampeth(ctx, kit);
    buildCivilLines(ctx, kit);
    const lakeRoad = this.network.road("lakeNorth");
    this.dropoff = lakeRoad.at(lakeRoad.nearest(326, 140).s, 4);
    this.addCompoundWall(ctx);
    this.scatterTrees(ctx);
    const wallLights = buildColony(ctx);
    this.addTrees(ctx);
    this.addLamps(ctx, wallLights);
    this.signalArms = SIGNAL_PLANS.flatMap((plan) => buildSignals(ctx, plan));
    ctx.city.build(this.object, true, TILE);
    ctx.flat.build(this.object, false, TILE);
    // Every sign has a backing board, which already throws its shadow.
    for (const child of this.object.children)
      if (child instanceof Mesh && child.material === this.signs.material)
        child.castShadow = false;
    this.tallBoxes = this.colliders.filter((c) => c.tall).flatMap(toBoxes);
    this.pillars = this.colliders.filter(isPillar);
    const walls = this.colliders.filter((c) => c.tall && !isPillar(c));
    this.cameraBoxes = walls.flatMap(toBoxes).map((box) => ({
      ...box,
      halfX: box.halfX + CAMERA_MARGIN,
      halfZ: box.halfZ + CAMERA_MARGIN,
    }));
    this.collectDistant();
    // Nothing in here moves by itself, so skip the per-frame matrix pass.
    this.object.updateMatrixWorld(true);
    this.object.matrixWorldAutoUpdate = false;
  }

  /** @param camera Decides which districts are near enough to draw. */
  update(dt: number, camera: Vector3): void {
    this.lake.update(dt);
    for (const { object, sphere } of this.distant)
      object.visible =
        sphere.center.distanceTo(camera) - sphere.radius < VIEW_DISTANCE;
  }

  surfaceHeight(x: number, z: number): number {
    return surfaceHeight(this.network, this.speedbreakers, x, z);
  }

  zoneAt(x: number, z: number): ZoneName {
    if (x > 252) return "FUTALA LAKE";
    if (z > 40) {
      const isLink = x > 130 && z < 212;
      if (isLink) return "DEEKSHABHOOMI";
      return x > -70 ? "SITABULDI MARKET" : "ZERO MILE";
    }
    return x > 44 ? "DEEKSHABHOOMI" : "ZERO MILE";
  }

  /** Whether a circle on the ground touches no static obstacle. */
  isClear(x: number, z: number, radius: number): boolean {
    return !this.colliders.some((c) => findContact(x, z, radius, c));
  }

  isInsideBuilding(x: number, z: number): boolean {
    return this.tallBoxes.some((c) => findContact(x, z, 0.12, c));
  }

  /** Free distance for a camera before it would come too close to a wall. */
  clearance(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    maxDistance: number,
  ): number {
    return castToTallBoxes(this.cameraBoxes, x, z, dirX, dirZ, maxDistance);
  }

  /**
   * Keeps a camera out of the metro piers. One that merely stands between the
   * camera and the rider does not count.
   * @param distance Where the camera wants to be along the ray.
   */
  pillarClearance(
    x: number,
    z: number,
    dirX: number,
    dirZ: number,
    distance: number,
  ): number {
    for (const pillar of this.pillars) {
      const dx = pillar.x - x;
      const dz = pillar.z - z;
      const along = dx * dirX + dz * dirZ;
      const across = dx * dirZ - dz * dirX;
      const radius = pillar.radius + CAMERA_MARGIN;
      const halfChord = Math.sqrt(Math.max(radius * radius - across * across, 0));
      if (Math.abs(distance - along) < halfChord)
        return Math.max(along - halfChord, 0);
    }
    return distance;
  }

  /** The same towards the metro line overhead, which runs along X. */
  deckClearance(
    y: number,
    z: number,
    dirY: number,
    dirZ: number,
    maxDistance: number,
  ): number {
    return castToTallBoxes([DECK], y, z, dirY, dirZ, maxDistance);
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
    this.signs.dispose();
  }

  mapData(): MapData {
    const { roads, junctions } = this.network;
    return {
      roads: roads.map((road) => {
        const { x: ax, z: az } = this.network.junction(road.from);
        const { x: bx, z: bz } = this.network.junction(road.to);
        const steps = Math.ceil(road.length / 8);
        const middle = Array.from({ length: steps + 1 }, (_, i) =>
          road.at((road.length * i) / steps),
        );
        return {
          points: [{ x: ax, z: az }, ...middle, { x: bx, z: bz }],
          width: road.halfWidth * 2,
        };
      }),
      junctions: junctions.map(({ x, z }) => ({ x, z })),
      shore: lakeShore(this.network),
      landmark: STUPA,
      // Initials sit inside the city blocks, clear of the lines.
      labels: [
        { text: "ZM", x: -52, z: -52 },
        { text: "SB", x: -58, z: 178 },
        { text: "FL", x: 240, z: 112 },
        { text: "DB", x: 78, z: -112 },
      ],
    };
  }

  /** Tarri poha stall between Zero Mile and the market; returns its zone. */
  private addPickupTapri(ctx: WorldContext): Point {
    const road = this.network.road("marketSouth");
    const s = 17;
    const stall = road.at(s, road.outerEdge(s, 1) + 1.1);
    setFrame(ctx.city, stall.x, stall.z, stall.heading);
    ctx.city.add(ctx.solid, box(2.4, 0.15, 3.8, 0xb09a83), [0, 0.075, 0]);
    addKiosk(ctx, stall, stall.heading - Math.PI / 2, "tarriPoha", 0xe4572e);
    return road.at(s, 2.6);
  }

  /** Notes which meshes are ordinary scenery, and where they are. */
  private collectDistant(): void {
    for (const object of this.object.children) {
      if (!(object instanceof Mesh) || object.name === SKYLINE) continue;
      const sphere =
        object instanceof InstancedMesh
          ? object.boundingSphere
          : object.geometry.boundingSphere;
      // Large pieces such as the ground are always in view somewhere.
      if (sphere && sphere.radius < 160 && object.matrix.equals(IDENTITY))
        this.distant.push({ object, sphere });
    }
  }

  /** Dusty earth with the lake cut out of its western side. */
  private addGround(): void {
    const shore = lakeShore(this.network);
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
    const shore = lakeShore(this.network);
    const style = { top: 2.3, thickness: 0.5, color: 0xe3cfa9 };
    const batch = ctx.city;
    const corner = (x: number, z: number) => ({ x, z });
    addWall(ctx, batch, corner(east, south), corner(west, south), style);
    addWall(ctx, batch, corner(east, north), corner(west, north), style);
    addWall(ctx, batch, corner(east, south), corner(east, north), style);
    // The western side opens onto the lake, which has its own parapet.
    addWall(ctx, batch, corner(west, south), corner(west, shore[shore.length - 1].z), style);
    addWall(ctx, batch, corner(west, shore[0].z), corner(west, north), style);
  }

  /** Fills open ground with trees, clear of roads and buildings. */
  private scatterTrees(ctx: WorldContext): void {
    const { random, network, trees } = ctx;
    const { east, west, south, north } = EDGE;
    for (let i = 0; i < 900 && trees.length < MAX_TREES; i++) {
      const x = east + 6 + random() * (west - east - 12);
      const z = south + 6 + random() * (north - south - 12);
      // Beyond the promenade is water, and the stupa keeps its open lawn.
      if (x > 300 && z < 190 && z > -145) continue;
      if (x > 108 && x < 232 && z > -182 && z < -74) continue;
      if (!network.isOpenGround(x, z, 3) || !isFree(ctx, x, z, 2.5)) continue;
      trees.push({ x, z });
    }
  }

  private addTrees(ctx: WorldContext): void {
    const { trees, random, colliders } = ctx;
    const crowns = [0x5f7a33, 0x6f8638, 0x4d6b30, 0x86903d];
    const placed = trees.map(({ x, z, scale }) => ({
      x,
      z,
      yaw: random() * Math.PI * 2,
      scale: typeof scale === "number" ? scale : 0.8 + random() * 0.55,
      color: crowns[Math.floor(random() * crowns.length)],
    }));
    const trunk = post(0.17, 2.6, 0x6b4a31, 6).translate(0, 1.3, 0);
    // Without the colour, which would tint the bark as well.
    const trunks = placed.map(({ x, z, yaw, scale }) => ({ x, z, yaw, scale }));
    addCopies(ctx, trunk, trunks);

    const foliage = new MeshLambertMaterial({ flatShading: true });
    const crown = createCrown(foliage);
    addInstances(this.object, crown, foliage, placed);
    for (const { x, z, scale } of placed)
      colliders.push({ x, z, radius: 0.25 * scale });
  }

  /** @param wallLights Built into compound walls, so already solid. */
  private addLamps(ctx: WorldContext, wallLights: readonly Placement[]): void {
    const { solid, colliders } = ctx;
    const posts = ctx.lamps.filter(({ x, z }) => isFree(ctx, x, z, 0.4));
    for (const { x, z } of posts) colliders.push({ x, z, radius: 0.13 });
    const lamps = [...posts, ...wallLights];

    // Local +Z points over the road.
    const headZ = 1.05;
    const headY = 5.05;
    const pole = new MeshBatcher()
      .add(solid, post(0.075, 5.2, 0x33403d), [0, 2.6, 0])
      .add(solid, post(0.16, 0.5, 0x33403d), [0, 0.25, 0])
      .add(solid, box(0.07, 0.07, 1.1, 0x33403d), [0, 5.18, 0.52])
      .merge();
    addCopies(ctx, pole, lamps);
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

const IDENTITY = new Matrix4();

/** Three overlapping clumps of leaves: centre, radius, height, turn. */
const CLUMPS = [
  { at: [0, 3.7, 0], radius: 1.7, squash: 0.8, turn: 0 },
  { at: [1, 3.2, 0.5], radius: 1.15, squash: 0.8, turn: 1 },
  { at: [-0.8, 3.4, -0.7], radius: 1.2, squash: 0.85, turn: 2 },
] as const;

/** Tree crown without the faces buried where its clumps overlap. */
function createCrown(material: MeshLambertMaterial): BufferGeometry {
  const batch = new MeshBatcher();
  for (const { at, radius, squash, turn } of CLUMPS)
    batch.add(
      material,
      new IcosahedronGeometry(radius, 1),
      at,
      [0, turn, 0],
      [1, squash, 1],
    );
  const crown = batch.merge();
  const corner = new Vector3();
  const position = crown.getAttribute("position");
  // The facets of a detail-1 icosahedron dip to 0.93 of its radius, so a
  // face with all corners inside this ellipsoid can never be seen.
  const isBuried = (first: number, clump: (typeof CLUMPS)[number]) => {
    const [x, y, z] = clump.at;
    const radius = clump.radius * 0.93;
    return [0, 1, 2].every((i) => {
      corner.fromBufferAttribute(position, first + i);
      return (
        Math.hypot(corner.x - x, (corner.y - y) / clump.squash, corner.z - z) <
        radius
      );
    });
  };
  const visible: number[] = [];
  const perClump = position.count / CLUMPS.length;
  for (let i = 0; i < position.count; i += 3) {
    const own = CLUMPS[Math.floor(i / perClump)];
    if (!CLUMPS.some((clump) => clump !== own && isBuried(i, clump)))
      visible.push(i, i + 1, i + 2);
  }
  crown.setIndex(visible);
  const compact = crown.toNonIndexed();
  crown.dispose();
  return compact;
}

function isPillar(collider: Collider): collider is CircleCollider {
  return (
    collider.tall === true && "radius" in collider && collider.radius < SLIM_RADIUS
  );
}

/** Sight lines only need rough shapes: a circle becomes a star of squares. */
function toBoxes(collider: Collider): BoxCollider[] {
  if (!("radius" in collider)) return [collider];
  const { x, z, radius } = collider;
  if (radius < 3) return [{ x, z, halfX: radius, halfZ: radius, yaw: 0 }];
  const half = radius * Math.SQRT1_2;
  return [0, Math.PI / 4].map((yaw) => ({ x, z, halfX: half, halfZ: half, yaw }));
}
