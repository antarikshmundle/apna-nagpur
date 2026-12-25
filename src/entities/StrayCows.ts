import {
  BufferGeometry,
  Color,
  Euler,
  Group,
  InstancedMesh,
  MeshLambertMaterial,
  Matrix4,
  Quaternion,
  SphereGeometry,
  ConeGeometry,
  Vector3,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { approach, lerp } from "@/engine/math";
import type { BoxCollider } from "@/types";
import type { RoadId } from "@/world/cityPlan";
import { collideScooter } from "@/world/collision";
import { box, tint } from "@/world/context";
import type { NagpurWorld } from "@/world/NagpurWorld";
import type { Scooter } from "./Scooter";
import { limb } from "./scooterModel";

const HORN_RANGE = 12;
const WALK_SPEED = 1.1;
/** Cows drift back once the player is far away and some time has passed. */
const RETURN_DISTANCE = 55;
const RETURN_SECONDS = 12;
const HIDES = [0xf1ebdf, 0xb98a5c, 0xd9cdbb, 0x7d5a43, 0xe6dccb];
const HIP_HEIGHT = 0.72;

const LEGS = [
  { x: 0.2, z: 0.52 },
  { x: -0.2, z: 0.52 },
  { x: 0.2, z: -0.55 },
  { x: -0.2, z: -0.55 },
];

interface Cow {
  /** Resting place near the edge of the road, and the footpath beside it. */
  home: { x: number; z: number; yaw: number };
  aside: { x: number; z: number; yaw: number };
  restsLying: boolean;
  /** 0 at home, 1 fully out of the way. */
  progress: number;
  wantsAside: boolean;
  /** Honked at by the player and not bumped since. */
  clean: boolean;
  /** 0 standing, 1 lying down. */
  lying: number;
  asideFor: number;
  stride: number;
  phase: number;
  height: number;
  collider: BoxCollider;
}

/** Unbothered cattle. Only a horn at close range gets them moving. */
export class StrayCows {
  readonly object = new Group();
  readonly obstacles: BoxCollider[] = [];

  private readonly cows: Cow[] = [];
  private readonly bodies: InstancedMesh;
  private readonly heads: InstancedMesh;
  private readonly legs: InstancedMesh;
  private time = 0;

  private readonly matrix = new Matrix4();
  private readonly part = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly euler = new Euler();
  private readonly unit = new Vector3(1, 1, 1);
  private readonly legScale = new Vector3();

  constructor(private readonly world: NagpurWorld) {
    this.placeHerd();
    const material = new MeshLambertMaterial({ vertexColors: true });
    const mesh = (geometry: BufferGeometry, count: number) => {
      const instanced = new InstancedMesh(geometry, material, count);
      instanced.castShadow = true;
      instanced.receiveShadow = true;
      instanced.frustumCulled = false;
      this.object.add(instanced);
      return instanced;
    };
    const count = this.cows.length;
    this.bodies = mesh(createBody(material), count);
    this.heads = mesh(createHead(material), count);
    this.legs = mesh(createLeg(material), count * LEGS.length);
    const color = new Color();
    this.cows.forEach((_, i) => {
      color.set(HIDES[i % HIDES.length]);
      this.bodies.setColorAt(i, color);
      this.heads.setColorAt(i, color);
      LEGS.forEach((_, leg) =>
        this.legs.setColorAt(i * LEGS.length + leg, color),
      );
    });
  }

  /** Returns how many cows were close enough to take the hint. */
  honk(x: number, z: number): number {
    let heard = 0;
    for (const cow of this.cows) {
      if (Math.hypot(cow.collider.x - x, cow.collider.z - z) > HORN_RANGE)
        continue;
      if (!cow.wantsAside) {
        heard++;
        cow.clean = true;
      }
      cow.wantsAside = true;
      cow.asideFor = 0;
    }
    return heard;
  }

  /**
   * Cows never budge when bumped; the scooter just bounces off. Returns the
   * closing speed of the hit.
   */
  collide(scooter: Scooter): number {
    const impact = collideScooter(scooter, this.obstacles);
    if (impact > 1) {
      const { x, z } = scooter.position;
      for (const cow of this.cows)
        if (Math.hypot(cow.collider.x - x, cow.collider.z - z) < 3)
          cow.clean = false;
    }
    return impact;
  }

  /** Returns how many cows just finished clearing the road untouched. */
  update(dt: number, scooter: Scooter): number {
    this.time += dt;
    let cleared = 0;
    this.cows.forEach((cow, i) => {
      this.behave(cow, dt, scooter);
      if (cow.clean && cow.progress === 1) {
        cow.clean = false;
        cleared++;
      }
      this.pose(cow, i);
    });
    for (const mesh of [this.bodies, this.heads, this.legs])
      mesh.instanceMatrix.needsUpdate = true;
    return cleared;
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private placeHerd(): void {
    const { network } = this.world;
    const spots: readonly (readonly [RoadId, s: number, side: 1 | -1, lying: boolean])[] = [
      ["marketSouth", 72, 1, true],
      ["marketNorth", 48, -1, false],
      ["metroWest", 40, 1, true],
      ["lakeNorth", 180, 1, false],
      ["lakeSouth", 84, -1, true],
      ["lakeSouth", 90, -1, false],
      ["whcWest", 74, 1, true],
      ["civilSouth", 70, 1, false],
      ["ringNorth", 200, -1, true],
    ];
    for (const [id, wanted, side, lying] of spots) {
      const road = network.road(id);
      // Slide along the road until poles and stalls leave room to step aside.
      for (let s = wanted; s < wanted + 24; s += 1) {
        const kerb = road.halfWidth;
        const home = road.at(s, side * (kerb - 1.2));
        const aside = road.at(s, side * (kerb + 1.25));
        const middle = road.at(s, side * kerb);
        const free = [home, middle, aside].every(
          ({ x, z }) =>
            this.world.isClear(x, z, 1) &&
            this.obstacles.every((o) => Math.hypot(o.x - x, o.z - z) > 2.6),
        );
        if (!free) continue;
        const phase = this.cows.length * 1.7;
        const collider = {
          x: home.x,
          z: home.z,
          yaw: home.heading + Math.sin(phase) * 0.35,
          halfX: 0.4,
          halfZ: 0.95,
        };
        this.obstacles.push(collider);
        this.cows.push({
          home: { x: home.x, z: home.z, yaw: collider.yaw },
          aside: {
            x: aside.x,
            z: aside.z,
            yaw: home.heading + (side * Math.PI) / 2,
          },
          restsLying: lying,
          progress: 0,
          wantsAside: false,
          clean: false,
          lying: lying ? 1 : 0,
          asideFor: 0,
          stride: 0,
          phase,
          height: 0,
          collider,
        });
        break;
      }
    }
  }

  private behave(cow: Cow, dt: number, scooter: Scooter): void {
    const { collider, home, aside } = cow;
    if (cow.wantsAside) {
      cow.asideFor += dt;
      const { x, z } = scooter.position;
      if (
        cow.asideFor > RETURN_SECONDS &&
        Math.hypot(collider.x - x, collider.z - z) > RETURN_DISTANCE
      )
        cow.wantsAside = false;
    }

    const goal = cow.wantsAside ? 1 : 0;
    const settled = cow.progress === goal;
    const shouldLie = cow.restsLying && !cow.wantsAside && settled;
    cow.lying = approach(cow.lying, shouldLie ? 1 : 0, dt / 1.3);

    // On its feet first, then turn toward the footpath, then amble over.
    if (!settled && cow.lying < 0.05) {
      const distance = Math.hypot(aside.x - home.x, aside.z - home.z);
      const facing = cow.wantsAside ? aside.yaw : aside.yaw + Math.PI;
      const off = turnToward(collider, facing, dt * 2.2);
      if (off < 0.6) {
        cow.progress = approach(cow.progress, goal, (WALK_SPEED * dt) / distance);
        cow.stride += dt * 6.5;
        collider.x = lerp(home.x, aside.x, cow.progress);
        collider.z = lerp(home.z, aside.z, cow.progress);
      }
    } else if (settled && !cow.wantsAside) {
      turnToward(collider, home.yaw, dt * 1.2);
    }
  }

  private pose(cow: Cow, index: number): void {
    const { matrix, part, position, rotation, euler, unit, time } = this;
    const { collider, lying, phase } = cow;
    const surface = this.world.surfaceHeight(collider.x, collider.z);
    cow.height = lerp(cow.height, surface, 0.15);
    const breath = Math.sin(time * 1.6 + phase) * 0.008;
    const drop = lying * 0.5;

    matrix.compose(
      position.set(collider.x, cow.height + HIP_HEIGHT - drop + breath, collider.z),
      // Rear end rises first, as cows do.
      rotation.setFromEuler(
        euler.set(Math.sin(lying * Math.PI) * 0.22, collider.yaw, 0, "YXZ"),
      ),
      unit,
    );
    this.bodies.setMatrixAt(index, matrix);

    const chewing = Math.sin(time * 5 + phase) * 0.02;
    part.compose(
      position.set(0, 0.42, 0.72),
      rotation.setFromEuler(
        euler.set(
          0.12 + Math.sin(time * 0.5 + phase) * 0.14 + chewing,
          Math.sin(time * 0.37 + phase * 2) * 0.5,
          0,
          "YXZ",
        ),
      ),
      unit,
    );
    this.heads.setMatrixAt(index, part.premultiply(matrix));

    const walking = cow.progress > 0 && cow.progress < 1 ? 0.42 : 0;
    LEGS.forEach(({ x, z }, leg) => {
      const swing =
        Math.sin(cow.stride + (leg === 0 || leg === 3 ? 0 : Math.PI)) * walking;
      // Lying cows fold their legs forward, half hidden under the belly.
      const tuck = lying * -1.5;
      part.compose(
        position.set(x * (1 + lying * 0.6), lying * -0.1, z - lying * 0.12),
        rotation.setFromEuler(euler.set(swing + tuck, 0, 0, "YXZ")),
        this.legScale.set(1, 1 - lying * 0.45, 1),
      );
      this.legs.setMatrixAt(index * LEGS.length + leg, part.premultiply(matrix));
    });
  }
}

/** Rotates a collider's yaw toward `target`; returns the angle left. */
function turnToward(body: BoxCollider, target: number, maxTurn: number): number {
  const difference = Math.atan2(
    Math.sin(target - body.yaw),
    Math.cos(target - body.yaw),
  );
  body.yaw += Math.sign(difference) * Math.min(Math.abs(difference), maxTurn);
  return Math.max(Math.abs(difference) - maxTurn, 0);
}

const HIDE = 0xffffff;
const DARK = 0x3a332e;

/** Origin at the hips. The shoulder hump marks an Indian zebu. */
function createBody(material: MeshLambertMaterial): BufferGeometry {
  const ball = () => new SphereGeometry(1, 12, 9);
  return new MeshBatcher()
    .add(material, tint(ball(), HIDE), [0, 0.18, 0], [0, 0, 0], [0.36, 0.38, 0.85])
    .add(material, tint(ball(), HIDE), [0, 0.2, -0.5], [0, 0, 0], [0.34, 0.36, 0.42])
    .add(material, tint(ball(), HIDE), [0, 0.54, 0.42], [0.3, 0, 0], [0.15, 0.2, 0.22])
    .add(material, tint(limb([0, 0.22, 0.55], [0, 0.42, 0.78], 0.17), HIDE))
    .add(material, box(0.04, 0.3, 0.3, HIDE), [0, 0.06, 0.74], [0.5, 0, 0])
    .add(material, tint(limb([0, 0.4, -0.88], [0.03, -0.12, -0.96], 0.025), HIDE))
    .add(material, tint(limb([0.03, -0.14, -0.96], [0.03, -0.26, -0.96], 0.05), DARK))
    .merge();
}

function createHead(material: MeshLambertMaterial): BufferGeometry {
  const batch = new MeshBatcher()
    .add(material, tint(new SphereGeometry(1, 10, 8), HIDE), [0, 0.12, 0.16], [0, 0, 0], [0.15, 0.17, 0.2])
    .add(material, tint(limb([0, 0.08, 0.22], [0, -0.06, 0.42], 0.095), HIDE))
    .add(material, tint(new SphereGeometry(0.09, 8, 6), DARK), [0, -0.09, 0.47])
    // Brass bell on a red cord.
    .add(material, box(0.3, 0.05, 0.3, 0xb5261e), [0, -0.06, 0.02], [0.6, 0, 0])
    .add(material, tint(new ConeGeometry(0.06, 0.11, 8), 0xe0a92c), [0, -0.24, 0.12]);
  for (const side of [-1, 1])
    batch
      .add(material, tint(new ConeGeometry(0.035, 0.32, 6), 0x5b5046), [side * 0.13, 0.38, 0.08], [-0.25, 0, side * -0.35])
      .add(material, tint(new SphereGeometry(1, 8, 6), HIDE), [side * 0.24, 0.12, 0.08], [0, 0, side * -0.35], [0.13, 0.045, 0.07])
      .add(material, tint(new SphereGeometry(0.025, 6, 5), 0x0c0a09), [side * 0.125, 0.14, 0.27]);
  return batch.merge();
}

/** Hangs down from the hip. */
function createLeg(material: MeshLambertMaterial): BufferGeometry {
  return new MeshBatcher()
    .add(material, tint(limb([0, 0.02, 0], [0, -0.34, 0.01], 0.085), HIDE))
    .add(material, tint(limb([0, -0.34, 0.01], [0, -0.62, 0], 0.05), HIDE))
    .add(material, box(0.13, 0.1, 0.15, DARK), [0, -0.67, 0.02])
    .merge();
}
