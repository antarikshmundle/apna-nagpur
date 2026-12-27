import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedMesh,
  Matrix4,
  MeshLambertMaterial,
  type PerspectiveCamera,
  Quaternion,
  Sphere,
  Vector3,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import { approach, clamp } from "@/engine/math";
import type { Collider, Point } from "@/types";
import { SUN_DIRECTION } from "@/world/atmosphere";
import type { RoadId } from "@/world/cityPlan";
import { findContact } from "@/world/collision";
import { seededRandom } from "@/world/context";
import type { GoldenHour } from "@/world/GoldenHour";
import type { NagpurWorld } from "@/world/NagpurWorld";
import {
  createBodyGeometry,
  createSariGeometry,
  createShirtGeometry,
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
}

/**
 * People standing together bump the scooter as one solid shape. Between two
 * separate ones it could get wedged, unable to move forward or back.
 */
interface Company {
  collider: Collider;
  members: readonly Person[];
}

/**
 * People standing about on the footpaths. They have their own seed and are
 * placed after the city, which therefore stays exactly as it was. Traffic
 * never leaves the road, so it knows nothing of them.
 */
export class Pedestrians {
  readonly object = new Group();
  readonly groups: readonly Company[];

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

  constructor(world: NagpurWorld) {
    this.groups = placeGroups(world);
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
   * @param everything Draws everyone, to warm up the GPU.
   */
  render(
    camera: PerspectiveCamera,
    lighting: GoldenHour,
    everything = false,
  ): void {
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
    add(bodies, matrix, person.skin);
    add(person.inSari ? this.saris : this.shirts, matrix, person.clothes);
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
    this.object.add(mesh);
    return mesh;
  }
}

function add(mesh: InstancedMesh, matrix: Matrix4, color: Color): void {
  const slot = mesh.count++;
  mesh.setMatrixAt(slot, matrix);
  mesh.setColorAt(slot, color);
}

function nearest(people: readonly Person[], { x, z }: Point): Person {
  const distance = (p: Person) => Math.hypot(p.x - x, p.z - z);
  return people.reduce((a, b) => (distance(b) < distance(a) ? b : a));
}

function placeGroups(world: NagpurWorld): Company[] {
  const random = seededRandom(440012);
  const pick = (palette: readonly number[]) =>
    new Color(palette[Math.floor(random() * palette.length)]);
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
      const inSari = count++ % 2 === 1;
      return {
        ...spot,
        y: world.surfaceHeight(spot.x, spot.z),
        yaw: angle + Math.PI + (random() - 0.5) * 0.5,
        size: (inSari ? 0.94 : 1.02) + (random() - 0.5) * 0.08,
        inSari,
        skin: pick(SKIN),
        clothes: pick(inSari ? SARIS : SHIRTS),
        stagger: 0,
        awayX: 0,
        awayZ: 0,
      };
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
