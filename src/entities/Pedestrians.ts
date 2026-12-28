import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  type PerspectiveCamera,
  Quaternion,
  Sphere,
  Vector3,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import { approach, clamp } from "@/engine/math";
import type { CircleCollider, Collider, Point } from "@/types";
import { SUN_DIRECTION } from "@/world/atmosphere";
import type { RoadId } from "@/world/cityPlan";
import { findContact } from "@/world/collision";
import { seededRandom } from "@/world/context";
import { FootpathWalk, WALKS } from "@/world/footpathWalks";
import type { GoldenHour } from "@/world/GoldenHour";
import type { NagpurWorld } from "@/world/NagpurWorld";
import {
  createBodyGeometry,
  createSariGeometry,
  createShirtGeometry,
  STRIDE,
} from "./pedestrianModels";
import type { Scooter } from "./Scooter";

/**
 * Groups chatting on the footpath: [road, distance, side, metres from the kerb
 * to the middle of the group, people]. Pairs hug the outer edge of the narrow
 * footpaths, so that there is room to walk past them.
 */
const GROUPS: readonly (readonly [RoadId, number, 1 | -1, number, 2 | 3])[] = [
  // Sitabuldi market.
  ["marketSouth", 36, -1, 2.1, 2],
  ["marketSouth", 46, 1, 2.1, 2],
  ["marketNorth", 14, -1, 2.1, 2],
  ["marketNorth", 34, 1, 2.1, 2],
  ["marketNorth", 66, -1, 2.1, 2],
  // Around the Zero Mile.
  ["civilSouth", 155, 1, 2.6, 3],
  ["whcEast", 16, -1, 3, 2],
  ["civilEast", 20, -1, 2.6, 3],
  // Futala promenade.
  ["lakeNorth", 192, -1, 3.4, 3],
  ["lakeNorth", 220, -1, 4.2, 2],
  ["lakeNorth", 244, -1, 3.4, 3],
];

const RADIUS = 0.25;
/** Metres from the middle of a group to each of its people. */
const CIRCLE = 0.52;
const HEIGHT = 1.7;
/** Beyond this nobody is drawn; just inside it they grow to full size. */
const VIEW_DISTANCE = 100;
const GROWING = 12;
/** The camera would look through anyone closer than this. */
const CAMERA_ROOM = 0.9;
/** Share of a bump's speed that a person gives way by, so it never jars. */
const YIELD = 0.6;
const STAGGER_SECONDS = 0.6;

/** Metres per second. */
const WALKING_SPEED = 1.25;
const BACKING_SPEED = 1.6;
/** How quickly walkers start and stop, m/s². */
const WALKING_ACCELERATION = 5;
/** Walkers wait for a scooter this close, and step away from a closer one. */
const WAIT_DISTANCE = 2;
const BACKING_DISTANCE = 1.3;
/** Least distance between two walkers, along their way. */
const WALKING_GAP = 0.9;
/** Closer than this, someone stepping away makes their neighbour move too. */
const CROWDED_GAP = WALKING_GAP + 0.1;
/** Below 1, to round off the turning points of a stride. */
const STRIDE_SHARPNESS = 0.98;
/** Makes a planted foot move back as fast as the body moves on. */
const STRIDE_PACE = Math.asin(STRIDE_SHARPNESS) / STRIDE_SHARPNESS / STRIDE;

/** Ball around a person and their whole shadow on the ground. */
const SHADOW = {
  x: (-SUN_DIRECTION.x / SUN_DIRECTION.y) * (HEIGHT / 2),
  z: (-SUN_DIRECTION.z / SUN_DIRECTION.y) * (HEIGHT / 2),
};
const SHADOW_RADIUS = Math.hypot(SHADOW.x, SHADOW.z, HEIGHT) + 0.3;

const SKIN = [0xb97a55, 0xcf9468, 0xa0664a, 0xdda77c];
const SHIRTS = [0xe8e2d4, 0x5b86b5, 0xb5483a, 0x7d9a5c, 0xd9a441, 0x8f93a0];
const SARIS = [0xc2255c, 0xe07b1a, 0x1f7a5c, 0x7a3b9c, 0xd9a520, 0x2166a5];

interface Person extends Point {
  y: number;
  yaw: number;
  size: number;
  inSari: boolean;
  skin: Color;
  clothes: Color;
  /** 1..0 after a bump, leaning along (awayX, awayZ) and back. */
  stagger: number;
  awayX: number;
  awayZ: number;
  /** Shares of the two walking poses, left foot in front first. */
  strides: [number, number];
}

/**
 * People standing together bump the scooter as one solid shape. Between two
 * separate ones it could get wedged, unable to move forward or back.
 */
interface Company {
  collider: Collider;
  members: readonly Person[];
}

/** Moves in the physics step, unlike the figure, which is drawn in between. */
interface Walker extends Person {
  collider: CircleCollider;
  walk: FootpathWalk;
  /** Metres along the walk, and how many of them came with the last step. */
  distance: number;
  moved: number;
  heading: number;
  /** Negative while stepping back. */
  speed: number;
  /** What `speed` is changing towards. */
  wanted: number;
}

/**
 * People standing about on the footpaths or strolling up and down. They have
 * their own seeds and are placed after the city, which therefore stays exactly
 * as it was. Traffic never leaves the road, so it knows nothing of them.
 */
export class Pedestrians {
  readonly object = new Group();
  readonly groups: readonly Company[];

  /** Those on the same walk, each one behind the next. */
  private readonly walks: readonly (readonly Walker[])[];
  private readonly walkers: readonly Walker[];
  private readonly people: readonly Person[];
  /** Skin and hair of everyone, then one mesh for each outfit. */
  private readonly bodies: InstancedMesh;
  private readonly shirts: InstancedMesh;
  private readonly saris: InstancedMesh;

  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly lean = new Quaternion();
  private readonly axis = new Vector3();
  private readonly scale = new Vector3();
  private readonly viewProjection = new Matrix4();
  private readonly frustum = new Frustum();
  private readonly ball = new Sphere();
  /** People to draw this frame, and those among them throwing shadows. */
  private readonly casting: Person[] = [];
  private readonly plain: Person[] = [];
  /** Never drawn: only carries a pose over to an instance. */
  private readonly stance = new Mesh();

  constructor(world: NagpurWorld) {
    const standing = placeGroups(world);
    this.walks = placeWalkers(world);
    this.walkers = this.walks.flat();
    this.groups = [
      ...standing,
      ...this.walkers.map((walker) => ({
        collider: walker.collider,
        members: [walker],
      })),
    ];
    this.people = this.groups.flatMap(({ members }) => members);
    const material = new MeshLambertMaterial({ vertexColors: true });
    const inSaris = this.people.filter(({ inSari }) => inSari).length;
    const count = this.people.length;
    // Outfits include the shape of the head, so bodies need no shadow pass.
    this.bodies = this.instances(createBodyGeometry(material), material, count, false);
    this.shirts = this.instances(
      createShirtGeometry(material),
      material,
      count - inSaris,
    );
    this.saris = this.instances(createSariGeometry(material), material, inSaris);
  }

  /** Moves the walkers on by one fixed physics step. */
  step(dt: number, scooter: Scooter): void {
    for (const walkers of this.walks) {
      for (const walker of walkers)
        walker.wanted = desiredSpeed(walker, scooter.position);
      makeWay(walkers);
      walkers.forEach((walker, i) => {
        const { walk, collider, wanted } = walker;
        const speed = approach(walker.speed, wanted, WALKING_ACCELERATION * dt);
        const count = walkers.length;
        const ahead = walkers[(i + 1) % count];
        const behind = walkers[(i + count - 1) % count];
        const moved = clamp(
          speed * dt,
          Math.min(WALKING_GAP - gapBetween(behind, walker), 0),
          Math.max(gapBetween(walker, ahead) - WALKING_GAP, 0),
        );
        walker.speed = moved / dt;
        walker.moved = moved;
        walker.distance += moved;
        const { x, z, heading } = walk.at(walker.distance);
        collider.x = x;
        collider.z = z;
        walker.heading = heading;
      });
    }
  }

  /**
   * Stops the scooter softly instead of throwing it back. Must run in the
   * physics step, after the scooter has moved.
   */
  collide(scooter: Scooter): void {
    const { position, radius } = scooter;
    for (const { collider, members } of this.groups) {
      // Slimmer than for walls, as with traffic.
      const hit = findContact(position.x, position.z, radius * 0.7, collider);
      if (!hit) continue;
      const { nx, nz, depth } = hit;
      const closing = -(scooter.velocityX * nx + scooter.velocityZ * nz);
      const giving = -Math.max(closing, 0) * YIELD;
      scooter.resolveContact(nx, nz, depth, nx * giving, nz * giving);
      if (closing < 1) continue;
      const person = nearest(members, position);
      person.stagger = 1;
      person.awayX = -nx;
      person.awayZ = -nz;
    }
  }

  update(dt: number): void {
    for (const person of this.people)
      person.stagger = approach(person.stagger, 0, dt / STAGGER_SECONDS);
  }

  /**
   * Draws the people in view, and the shadows that fall into it. Call it once
   * camera and sun are in place.
   * @param alpha How far time is between the last two physics steps, 0..1.
   * @param everything Draws everyone, to warm up the GPU.
   */
  render(
    alpha: number,
    camera: PerspectiveCamera,
    lighting: GoldenHour,
    everything = false,
  ): void {
    for (const walker of this.walkers) placeFigure(walker, alpha);
    this.sortByVisibility(camera, lighting, everything);
    const { casting, plain, bodies, shirts, saris } = this;
    for (const mesh of [bodies, shirts, saris]) mesh.count = 0;
    // Shadow throwers go first, so the shadow pass can stop after them.
    for (const person of casting) this.pose(person, camera.position, everything);
    for (const mesh of [shirts, saris]) mesh.userData.casting = mesh.count;
    for (const person of plain) this.pose(person, camera.position, everything);
    for (const mesh of [bodies, shirts, saris]) {
      mesh.userData.count = mesh.count;
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      if (mesh.morphTexture) mesh.morphTexture.needsUpdate = true;
    }
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
    this.casting.length = this.plain.length = 0;
  }

  private sortByVisibility(
    camera: PerspectiveCamera,
    lighting: GoldenHour,
    everything: boolean,
  ): void {
    const { casting, plain, frustum, ball } = this;
    casting.length = plain.length = 0;
    if (everything) {
      casting.push(...this.people);
      return;
    }
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    const eye = camera.position;
    for (const person of this.people) {
      const { x, y, z } = person;
      const distance = Math.hypot(x - eye.x, z - eye.z);
      if (distance > VIEW_DISTANCE || distance < CAMERA_ROOM) continue;
      ball.center.set(x, y + HEIGHT / 2, z);
      ball.radius = 1;
      const casts = lighting.reachesShadowMap(ball);
      if (casts) {
        ball.center.set(x + SHADOW.x, y, z + SHADOW.z);
        ball.radius = SHADOW_RADIUS;
      }
      if (frustum.intersectsSphere(ball)) (casts ? casting : plain).push(person);
    }
  }

  /** Puts a person into the next free instance of their two meshes. */
  private pose(person: Person, eye: Vector3, everything: boolean): void {
    const { matrix, position, rotation, lean, axis, scale, bodies } = this;
    const { x, y, z, stagger } = person;
    const distance = Math.hypot(x - eye.x, z - eye.z);
    const grown = everything
      ? 1
      : clamp((VIEW_DISTANCE - distance) / GROWING, 0.01, 1);
    rotation.setFromAxisAngle(axis.set(0, 1, 0), person.yaw);
    if (stagger > 0)
      rotation.premultiply(
        lean.setFromAxisAngle(
          axis.set(person.awayZ, 0, -person.awayX),
          Math.sin(stagger * Math.PI) * 0.2,
        ),
      );
    matrix.compose(
      position.set(x, y, z),
      rotation,
      scale.setScalar(person.size * grown),
    );
    this.stance.morphTargetInfluences = person.strides;
    this.add(bodies, person.skin);
    this.add(person.inSari ? this.saris : this.shirts, person.clothes);
  }

  private add(mesh: InstancedMesh, color: Color): void {
    const slot = mesh.count++;
    mesh.setMatrixAt(slot, this.matrix);
    mesh.setColorAt(slot, color);
    mesh.setMorphAt(slot, this.stance);
  }

  private instances(
    geometry: BufferGeometry,
    material: MeshLambertMaterial,
    count: number,
    castShadow = true,
  ): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    // They stand all over the city, so one bounding sphere is meaningless.
    mesh.frustumCulled = false;
    if (castShadow) {
      mesh.onBeforeShadow = () => (mesh.count = mesh.userData.casting);
      mesh.onAfterShadow = () => (mesh.count = mesh.userData.count);
    }
    // Makes room for the poses of all instances. Later on `count` varies, and
    // three.js would allocate only as many as are being drawn at that moment.
    this.stance.morphTargetInfluences = [0, 0];
    mesh.setMorphAt(0, this.stance);
    this.object.add(mesh);
    return mesh;
  }
}

/** Walks on, unless the scooter is near: then it waits or steps away. */
function desiredSpeed({ collider, heading }: Walker, scooter: Point): number {
  const dx = scooter.x - collider.x;
  const dz = scooter.z - collider.z;
  const distance = Math.hypot(dx, dz);
  if (distance > WAIT_DISTANCE) return WALKING_SPEED;
  if (distance > BACKING_DISTANCE) return 0;
  const isAhead = dx * Math.sin(heading) + dz * Math.cos(heading) >= 0;
  return isAhead ? -BACKING_SPEED : BACKING_SPEED;
}

/** Metres along the walk from one walker to the next one ahead. */
function gapBetween(behind: Walker, ahead: Walker): number {
  return MathUtils.euclideanModulo(
    ahead.distance - behind.distance,
    behind.walk.length,
  );
}

/**
 * Passes stepping away on down a crowded line. Otherwise those standing next
 * in line would hold everyone in place, with the scooter stuck among them.
 */
function makeWay(walkers: readonly Walker[]): void {
  const count = walkers.length;
  for (let round = 1; round < count; round++)
    walkers.forEach((walker, i) => {
      const { wanted } = walker;
      if (wanted < 0) {
        const behind = walkers[(i + count - 1) % count];
        if (gapBetween(behind, walker) < CROWDED_GAP)
          behind.wanted = Math.min(behind.wanted, wanted);
      } else if (wanted > WALKING_SPEED) {
        const ahead = walkers[(i + 1) % count];
        if (gapBetween(walker, ahead) < CROWDED_GAP)
          ahead.wanted = Math.max(ahead.wanted, wanted);
      }
    });
}

/** Puts a walker's figure between its last two steps, legs and all. */
function placeFigure(walker: Walker, alpha: number): void {
  const { walk, moved, speed, size, strides } = walker;
  const distance = walker.distance - moved * (1 - alpha);
  const { x, z, heading } = walk.at(distance);
  walker.x = x;
  walker.z = z;
  walker.yaw = heading;
  const phase = (distance / size) * STRIDE_PACE;
  const swing =
    Math.asin(STRIDE_SHARPNESS * Math.sin(phase)) / Math.asin(STRIDE_SHARPNESS);
  const left = 0.5 + 0.5 * swing * Math.min(Math.abs(speed) / WALKING_SPEED, 1);
  strides[0] = left;
  strides[1] = 1 - left;
}

function nearest(people: readonly Person[], { x, z }: Point): Person {
  const distance = (p: Person) => Math.hypot(p.x - x, p.z - z);
  return people.reduce((a, b) => (distance(b) < distance(a) ? b : a));
}

function createPerson(
  world: NagpurWorld,
  { x, z }: Point,
  yaw: number,
  inSari: boolean,
  random: () => number,
): Person {
  const pick = (palette: readonly number[]) =>
    new Color(palette[Math.floor(random() * palette.length)]);
  return {
    x,
    y: world.surfaceHeight(x, z),
    z,
    yaw,
    size: (inSari ? 0.94 : 1.02) + (random() - 0.5) * 0.08,
    inSari,
    skin: pick(SKIN),
    clothes: pick(inSari ? SARIS : SHIRTS),
    stagger: 0,
    awayX: 0,
    awayZ: 0,
    strides: [0, 0],
  };
}

function placeGroups(world: NagpurWorld): Company[] {
  const random = seededRandom(440012);
  let count = 0;
  const groups = GROUPS.map(([id, s, side, fromKerb, size]): Company => {
    const road = world.network.road(id);
    const { x, z, heading } = road.at(s, side * (road.halfWidth + fromKerb));
    const members = Array.from({ length: size }, (_, i): Person => {
      // Evenly round a circle; pairs face each other along the road.
      const angle = heading + (i / size) * Math.PI * 2;
      const spot = {
        x: x + Math.sin(angle) * CIRCLE,
        z: z + Math.cos(angle) * CIRCLE,
      };
      const yaw = angle + Math.PI + (random() - 0.5) * 0.5;
      return createPerson(world, spot, yaw, count++ % 2 === 1, random);
    });
    const reach = CIRCLE + RADIUS;
    const collider: Collider =
      size === 2
        ? { x, z, halfX: RADIUS, halfZ: reach, yaw: heading }
        : { x, z, radius: reach };
    return { collider, members };
  });
  // Nobody stands inside a pole that a later change puts there.
  return groups.filter(({ members }) =>
    members.every(({ x, z }) => world.isClear(x, z, RADIUS)),
  );
}

function placeWalkers(world: NagpurWorld): Walker[][] {
  const random = seededRandom(440022);
  return WALKS.map((plan) => {
    const walk = new FootpathWalk(world.network, plan);
    const spacing = walk.length / plan.people;
    return Array.from({ length: plan.people }, (_, i): Walker => {
      const distance = (i + random() * 0.5) * spacing;
      const spot = walk.at(distance);
      const { x, z, heading } = spot;
      return {
        ...createPerson(world, spot, heading, i % 2 === 1, random),
        collider: { x, z, radius: RADIUS },
        walk,
        distance,
        moved: 0,
        heading,
        speed: WALKING_SPEED,
        wanted: WALKING_SPEED,
      };
    });
  });
}
