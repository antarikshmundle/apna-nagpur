import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Frustum,
  Group,
  InstancedMesh,
  Material,
  MathUtils,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type PerspectiveCamera,
  Quaternion,
  Sphere,
  Vector3,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import { approach, clamp } from "@/engine/math";
import type { BoxCollider } from "@/types";
import { SUN_DIRECTION } from "@/world/atmosphere";
import { findContact } from "@/world/collision";
import { seededRandom } from "@/world/context";
import { CIRCUITS } from "@/world/cityPlan";
import type { GoldenHour } from "@/world/GoldenHour";
import { LaneRoute } from "@/world/LaneRoute";
import type { NagpurWorld } from "@/world/NagpurWorld";
import type { SignalArm } from "@/world/signals";
import type { Scooter } from "./Scooter";
import {
  createAutoGeometry,
  createBikeGeometry,
  createWheelGeometry,
  type VehicleGeometry,
} from "./trafficModels";
import type { TrafficSignals } from "./TrafficSignals";

/** One vehicle for this many metres of lane, on average. */
const SPACING = 135;
/** Vehicles further from the camera are lost in the haze. */
const VIEW_DISTANCE = 270;
/** Ball around any vehicle, with some air for rocking and leaning. */
const BODY = { height: 0.9, radius: 2 };
/** Metres from a vehicle to the middle of its shadow on the ground. */
const SHADOW_SHIFT = {
  x: (-SUN_DIRECTION.x / SUN_DIRECTION.y) * BODY.height,
  z: (-SUN_DIRECTION.z / SUN_DIRECTION.y) * BODY.height,
};
/** Ball around a vehicle and its whole shadow, centred between the two. */
const SHADOW_RADIUS = BODY.radius + Math.hypot(SHADOW_SHIFT.x, SHADOW_SHIFT.z);
const HORN_RANGE = 14;
const GIVE_WAY_SECONDS = 2.8;
/** Metres a vehicle pulls to its left for a horn. */
const GIVE_WAY_SHIFT = 1.05;
/** How far a vehicle may leave its lane centre: kerb side, oncoming side. */
const MAX_LEFT = 1.5;
const MAX_RIGHT = 2.2;
const LOOK_AHEAD = 18;
/** Metres before a stop line in which vehicles queue up behind each other. */
const QUEUE_ZONE = 40;
/** Air between vehicles side by side, and how far ahead still counts. */
const BESIDE = { across: 0.08, along: 0.3 };
/** Room left between the first vehicle and the stop line. */
const STOP_GAP = 0.6;
/** Braking for a red light, in m/s²: calmer than for an obstacle. */
const SIGNAL_BRAKING = 4.5;

const AUTO_PAINT = [0x1b1c1e, 0x1f7a3d]; // Petrol black, CNG green.
const BIKE_PAINT = [0xb3202a, 0x1d3f8f, 0x2a2c30, 0xe07b1a, 0x5d6b73];

type Kind = "auto" | "bike";

interface Vehicle {
  kind: Kind;
  model: VehicleGeometry;
  paint: number;
  route: number;
  /** Metres along the route. */
  d: number;
  /** Metres left of the lane centre. */
  lateral: number;
  lateralRate: number;
  speed: number;
  cruise: number;
  phase: number;
  spin: number;
  giveWay: number;
  /** Decaying 1..0 rocking after a horn or a hit. */
  wobble: number;
  /** Seconds left to pass after a horn for it to count as clean. */
  passWindow: number;
  /** Seconds left standing still after a collision. */
  stunned: number;
  height: number;
  /** Drawn in the latest frame, for its picture or just its shadow. */
  shown: boolean;
  collider: BoxCollider;
}

/** Something to steer around or stop for, in one route's coordinates. */
interface Hazard {
  d: number;
  lateral: number;
  /** Speed along the route; negative when oncoming. */
  speed: number;
  halfWidth: number;
  halfLength: number;
}

/** An obstacle's place in every lane, valid until it moves. */
interface LocatedObstacle {
  source: BoxCollider;
  x: number;
  z: number;
  /** One per route, null where it is out of the way. */
  hazards: readonly (Hazard | null)[];
}

/** Traffic lights as met on one route. */
interface StopLine {
  /** Knows the junction and the direction, and so the light. */
  arm: SignalArm;
  /** Metres along the route. */
  d: number;
  /** Amber or red. */
  closed: boolean;
  /** Too close to stop when it turned amber, so they carry on. */
  committed: Set<Vehicle>;
}

/** What happened to the player in one step. */
export interface TrafficReport {
  /** Hardest closing speed, 0 without a hit. */
  impact: number;
  /** Vehicles overtaken cleanly after a horn. */
  passes: number;
}

interface Fleet {
  base: InstancedMesh;
  paint: InstancedMesh;
  lights: InstancedMesh;
}

/**
 * Autos and commuter bikes riding circuits around the city blocks. No two
 * circuits share a lane, so each only minds its own traffic. All vehicles
 * share seven instanced meshes; the driving runs in the fixed physics step.
 */
export class TrafficAI {
  readonly object = new Group();

  private readonly routes: readonly LaneRoute[];
  private readonly vehicles: Vehicle[] = [];
  private readonly fleets: Record<Kind, Fleet>;
  private readonly wheels: InstancedMesh;
  /** Static and player hazards per route, refreshed once per frame. */
  private readonly hazards: Hazard[][];
  /** Cows and carts rarely move, and searching a route for them is slow. */
  private readonly located: LocatedObstacle[] = [];
  private readonly report: TrafficReport = { impact: 0, passes: 0 };
  private time = 0;
  /** Reused for every other vehicle, 120 times a second. */
  private readonly neighbour: Hazard = {
    d: 0,
    lateral: 0,
    speed: 0,
    halfWidth: 0,
    halfLength: 0,
  };
  /** Line and top speed the vehicle being driven has settled on so far. */
  private readonly plan = {
    target: 0,
    limit: 0,
    queueing: false,
    /** How far it can move over before touching whoever is beside it. */
    leftmost: Infinity,
    rightmost: -Infinity,
  };
  /** Per route, so that nobody minds the lights of another. */
  private readonly stopLines: readonly (readonly StopLine[])[];

  private readonly matrix = new Matrix4();
  private readonly wheelMatrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly rotation = new Quaternion();
  private readonly euler = new Euler(0, 0, 0, "YXZ");
  private readonly unit = new Vector3(1, 1, 1);
  private readonly wheelScale = new Vector3();
  private readonly color = new Color();
  private readonly viewProjection = new Matrix4();
  private readonly frustum = new Frustum();
  private readonly ball = new Sphere();
  /** Vehicles to draw this frame, and those among them throwing shadows. */
  private readonly casting: Vehicle[] = [];
  private readonly plain: Vehicle[] = [];

  constructor(
    private readonly world: NagpurWorld,
    private readonly signals: TrafficSignals,
  ) {
    this.routes = CIRCUITS.map((circuit) => new LaneRoute(world.network, circuit));
    this.hazards = this.routes.map(() => []);
    this.stopLines = this.findStopLines();
    const solid = new MeshLambertMaterial({ vertexColors: true });
    const lamp = new MeshBasicMaterial({ vertexColors: true });
    const models = {
      auto: createAutoGeometry(solid),
      bike: createBikeGeometry(solid),
    };
    this.populate(models);

    const count = (kind: Kind) =>
      this.vehicles.filter((v) => v.kind === kind).length;
    const fleet = (kind: Kind): Fleet => ({
      base: this.instances(models[kind].base, solid, count(kind)),
      paint: this.instances(models[kind].paint, solid, count(kind)),
      lights: this.instances(models[kind].lights, lamp, count(kind), false),
    });
    this.fleets = { auto: fleet("auto"), bike: fleet("bike") };
    const wheelCount = this.vehicles.reduce(
      (sum, v) => sum + v.model.wheels.length,
      0,
    );
    this.wheels = this.instances(createWheelGeometry(solid), solid, wheelCount);

  }

  /** Once per frame: locate the player and obstacles relative to each lane. */
  observe(scooter: Scooter, obstacles: readonly BoxCollider[]): void {
    const { located } = this;
    located.length = Math.min(located.length, obstacles.length);
    obstacles.forEach((source, i) => {
      const known = located[i];
      if (known?.source === source && known.x === source.x && known.z === source.z)
        return;
      located[i] = this.locate(source);
    });
    this.routes.forEach((route, i) => {
      const list = this.hazards[i];
      list.length = 0;
      const { x, z } = scooter.position;
      const player = route.nearest(x, z);
      const { heading } = route.at(player.s);
      list.push({
        d: player.s,
        lateral: player.offset,
        speed:
          scooter.velocityX * Math.sin(heading) +
          scooter.velocityZ * Math.cos(heading),
        halfWidth: scooter.radius,
        halfLength: scooter.radius,
      });
      for (const { hazards } of located) {
        const hazard = hazards[i];
        if (hazard) list.push(hazard);
      }
    });
  }

  /** Horn: everyone close by pulls left, flashing and rocking. */
  honk(scooter: Scooter): void {
    const { x, z } = scooter.position;
    for (const vehicle of this.vehicles) {
      const { collider } = vehicle;
      if (Math.hypot(collider.x - x, collider.z - z) > HORN_RANGE) continue;
      vehicle.giveWay = GIVE_WAY_SECONDS;
      vehicle.wobble = Math.max(vehicle.wobble, 0.7);
      const sameWay = Math.cos(collider.yaw - scooter.heading) > 0.5;
      if (sameWay && lead(collider, scooter) < -1) vehicle.passWindow = 5;
    }
  }

  /** Advances driving by one fixed step and collides with the player. */
  step(dt: number, scooter: Scooter): Readonly<TrafficReport> {
    this.time += dt;
    const { report } = this;
    report.impact = 0;
    report.passes = 0;
    this.readSignals();
    for (const vehicle of this.vehicles) {
      this.drive(vehicle, dt);
      const impact = this.collide(vehicle, scooter);
      report.impact = Math.max(report.impact, impact);
      if (vehicle.passWindow <= 0) continue;
      vehicle.passWindow = impact > 0 ? 0 : vehicle.passWindow - dt;
      if (vehicle.passWindow > 0 && lead(vehicle.collider, scooter) > 1.5) {
        vehicle.passWindow = 0;
        report.passes++;
      }
    }
    return report;
  }

  /** Sends vehicles near a respawn point further down their lane. */
  makeRoom(x: number, z: number): void {
    for (const vehicle of this.vehicles) {
      const { collider } = vehicle;
      if (Math.hypot(collider.x - x, collider.z - z) < 10) vehicle.d += 24;
    }
  }

  /**
   * Draws the vehicles in view, and the shadows that fall into it. Call it
   * once camera and sun are in place, or vehicles pop up at the edges.
   * @param alpha Progress from the previous physics step to the latest.
   * @param everything Draws what is out of view too, to warm up the GPU.
   */
  render(
    alpha: number,
    stepSize: number,
    camera: PerspectiveCamera,
    lighting: GoldenHour,
    everything = false,
  ): void {
    this.sortByVisibility(camera, lighting, everything);
    const { casting, plain } = this;
    const drawn: Record<Kind, number> = { auto: 0, bike: 0 };
    // Shadow throwers go first, so the shadow pass can stop after them.
    const wheelsCasting = this.pose(casting, alpha, stepSize, drawn, 0);
    const autosCasting = drawn.auto;
    const bikesCasting = drawn.bike;
    const wheels = this.pose(plain, alpha, stepSize, drawn, wheelsCasting);
    this.commit(this.fleets.auto, drawn.auto, autosCasting);
    this.commit(this.fleets.bike, drawn.bike, bikesCasting);
    setCounts(this.wheels, wheels, wheelsCasting);
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
    this.located.length = 0;
    this.stopLines.flat().forEach(({ committed }) => committed.clear());
    this.hazards.forEach((list) => (list.length = 0));
    this.casting.length = this.plain.length = 0;
  }

  /** Finds an obstacle's place in every lane; slow, hence `located`. */
  private locate(source: BoxCollider): LocatedObstacle {
    const { x, z, halfX, halfZ } = source;
    const hazards = this.routes.map((route) => {
      const { s, offset } = route.nearest(x, z);
      if (Math.abs(offset) > 5) return null;
      return {
        d: s,
        lateral: offset,
        speed: 0,
        halfWidth: Math.min(halfX, halfZ) + 0.15,
        halfLength: Math.max(halfX, halfZ),
      };
    });
    return { source, x, z, hazards };
  }

  /** Splits the vehicles worth drawing into `casting` and `plain`. */
  private sortByVisibility(
    camera: PerspectiveCamera,
    lighting: GoldenHour,
    everything: boolean,
  ): void {
    const { casting, plain, frustum, ball } = this;
    casting.length = plain.length = 0;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      this.viewProjection.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    );
    const eye = camera.position;
    for (const v of this.vehicles) {
      const { x, z } = v.collider;
      const wasShown = v.shown;
      v.shown = false;
      if (Math.hypot(x - eye.x, z - eye.z) > VIEW_DISTANCE) continue;
      ball.center.set(x, BODY.height, z);
      ball.radius = BODY.radius;
      const inView = everything || frustum.intersectsSphere(ball);
      let casts = everything || lighting.reachesShadowMap(ball);
      if (casts && !inView) {
        // Out of sight, but the low sun may still throw its shadow into view.
        ball.center.x += SHADOW_SHIFT.x;
        ball.center.z += SHADOW_SHIFT.z;
        ball.radius = SHADOW_RADIUS;
        casts = frustum.intersectsSphere(ball);
      }
      if (!inView && !casts) continue;
      v.shown = true;
      // Its height was not followed while out of sight.
      if (!wasShown) v.height = this.world.surfaceHeight(x, z);
      (casts ? casting : plain).push(v);
    }
  }

  /**
   * Fills the next free instances with these vehicles.
   * @param drawn Instances used so far, which it counts up.
   * @param wheel First free wheel; returns the next one.
   */
  private pose(
    vehicles: readonly Vehicle[],
    alpha: number,
    stepSize: number,
    drawn: Record<Kind, number>,
    wheel: number,
  ): number {
    const { matrix, wheelMatrix, position, rotation, euler, color } = this;
    for (const v of vehicles) {
      const slot = drawn[v.kind]++;
      const lag = v.speed * (1 - alpha) * stepSize;
      const pose = this.routes[v.route].at(v.d - lag, v.lateral);
      const targetHeight = this.world.surfaceHeight(pose.x, pose.z);
      v.height += (targetHeight - v.height) * 0.35;

      const rocking =
        Math.sin(this.time * 17) * v.wobble * 0.09 +
        Math.sin(this.time * 9 + v.phase) * Math.min(v.speed, 8) * 0.0009;
      const lean = v.kind === "bike" ? -v.lateralRate * 0.09 : 0;
      const yaw = pose.heading + Math.atan2(v.lateralRate, Math.max(v.speed, 3));
      rotation.setFromEuler(euler.set(0, yaw, rocking + lean));
      matrix.compose(
        position.set(pose.x, v.height, pose.z),
        rotation,
        this.unit,
      );
      const { base, paint, lights } = this.fleets[v.kind];
      base.setMatrixAt(slot, matrix);
      paint.setMatrixAt(slot, matrix);
      paint.setColorAt(slot, color.set(v.paint));
      lights.setMatrixAt(slot, matrix);
      const flash = v.giveWay > GIVE_WAY_SECONDS - 1.2;
      const lit = flash && Math.sin(this.time * 28) > 0 ? 3 : 0.9;
      lights.setColorAt(slot, color.setScalar(lit));

      v.model.wheels.forEach(({ x, z, radius }) => {
        wheelMatrix.compose(
          position.set(x, radius, z),
          rotation.setFromEuler(euler.set(v.spin / radius, 0, 0)),
          this.wheelScale.set(radius * 0.62, radius, radius),
        );
        this.wheels.setMatrixAt(wheel++, wheelMatrix.premultiply(matrix));
      });
    }
    return wheel;
  }

  private commit(
    { base, paint, lights }: Fleet,
    count: number,
    casting: number,
  ): void {
    for (const mesh of [base, paint, lights]) setCounts(mesh, count, casting);
  }

  private populate(models: Record<Kind, VehicleGeometry>): void {
    const random = seededRandom(31); // As in MH 31.
    const spawned = { auto: 0, bike: 0 };
    this.routes.forEach((route, routeIndex) => {
      // The first slot starts well ahead of the waiting player.
      const { x, z } = this.world.spawn;
      const origin = route.nearest(x, z).s + 40;
      const count = Math.round(route.length / SPACING);
      const spacing = (route.length - 70) / count;
      for (let i = 0; i < count; i++) {
        const kind: Kind = i % 2 === 0 ? "auto" : "bike";
        const model = models[kind];
        const palette = kind === "auto" ? AUTO_PAINT : BIKE_PAINT;
        const cruise =
          kind === "auto" ? 6.8 + random() * 1.8 : 8.6 + random() * 2.4;
        this.vehicles.push({
          kind,
          model,
          paint: palette[spawned[kind]++ % palette.length],
          route: routeIndex,
          d: origin + i * spacing + random() * 18,
          lateral: 0,
          lateralRate: 0,
          speed: cruise,
          cruise,
          phase: random() * Math.PI * 2,
          spin: 0,
          giveWay: 0,
          wobble: 0,
          passWindow: 0,
          stunned: 0,
          height: 0,
          shown: false,
          collider: {
            x: 0,
            z: 0,
            yaw: 0,
            halfX: model.halfWidth,
            halfZ: model.halfLength,
          },
        });
      }
    });
  }

  private instances(
    geometry: BufferGeometry,
    material: Material,
    count: number,
    castShadow = true,
  ): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = castShadow;
    // Instances roam the whole city, so one bounding sphere is meaningless.
    mesh.frustumCulled = false;
    // See setCounts.
    mesh.onBeforeShadow = () => (mesh.count = mesh.userData.casting);
    mesh.onAfterShadow = () => (mesh.count = mesh.userData.count);
    this.object.add(mesh);
    return mesh;
  }

  /** Pairs every route with the signals it rides up to. */
  private findStopLines(): StopLine[][] {
    return this.routes.map((route) =>
      this.signals.arms.flatMap((arm) => {
        const { stop } = arm;
        const { s, offset } = route.nearest(stop.x, stop.z);
        const turn = angleBetween(route.at(s).heading, stop.heading);
        if (Math.abs(offset) > 1.5 || Math.abs(turn) > 0.6) return [];
        const committed = new Set<Vehicle>();
        return { arm, d: s, closed: false, committed };
      }),
    );
  }

  /** At the start of amber, settles who may still cross. */
  private readSignals(): void {
    for (let route = 0; route < this.stopLines.length; route++)
      for (const line of this.stopLines[route]) {
        const closed = this.signals.light(line.arm) !== "green";
        if (closed && !line.closed) {
          line.committed.clear();
          for (const v of this.vehicles) {
            if (v.route !== route) continue;
            const braking = (v.speed * v.speed) / (2 * SIGNAL_BRAKING);
            if (this.roomBefore(line, v) < braking + STOP_GAP)
              line.committed.add(v);
          }
        }
        line.closed = closed;
      }
  }

  /** From a vehicle's nose to the line; a whole lap once it has passed. */
  private roomBefore(line: StopLine, v: Vehicle): number {
    const { length } = this.routes[v.route];
    return MathUtils.euclideanModulo(line.d - v.d, length) - v.model.halfLength;
  }

  /** Slows the vehicle down for a red or amber light ahead. */
  private obeySignals(v: Vehicle): void {
    const { plan } = this;
    plan.queueing = false;
    for (const line of this.stopLines[v.route]) {
      if (!line.closed) continue;
      const room = this.roomBefore(line, v);
      if (room > QUEUE_ZONE) continue;
      // Held up short of the line, it has to wait after all.
      if (v.speed < 1 && room > 0) line.committed.delete(v);
      if (line.committed.has(v)) continue;
      plan.queueing = true;
      const braking = Math.sqrt(2 * SIGNAL_BRAKING * Math.max(room - STOP_GAP, 0));
      plan.limit = Math.min(plan.limit, braking);
    }
  }

  private drive(v: Vehicle, dt: number): void {
    const route = this.routes[v.route];
    v.giveWay = Math.max(v.giveWay - dt, 0);
    v.stunned = Math.max(v.stunned - dt, 0);
    v.wobble = approach(v.wobble, 0, dt * 0.6);

    const { plan, neighbour } = this;
    plan.target =
      v.giveWay > 0
        ? GIVE_WAY_SHIFT
        : Math.sin(this.time * 0.4 + v.phase) * 0.18;
    // Ease off for the turn at a junction.
    const bend = Math.abs(
      angleBetween(route.at(v.d).heading, route.at(v.d + 7).heading),
    );
    plan.limit = v.stunned > 0 ? 0 : v.cruise * (1 - 0.45 * Math.min(bend, 1));

    this.obeySignals(v);
    plan.leftmost = Infinity;
    plan.rightmost = -Infinity;
    for (const other of this.vehicles) {
      if (other === v || other.route !== v.route) continue;
      neighbour.d = other.d;
      neighbour.lateral = other.lateral;
      neighbour.speed = other.speed;
      neighbour.halfWidth = other.model.halfWidth;
      neighbour.halfLength = other.model.halfLength;
      const ahead = this.consider(
        v,
        neighbour,
        v.kind === "bike" || other.stunned > 0,
      );
      this.keepApart(v, neighbour, ahead);
    }
    plan.queueing = false;
    // Follow a moving player patiently; go around a parked one.
    for (const hazard of this.hazards[v.route])
      this.consider(v, hazard, v.kind === "bike" || hazard.speed < 1.5);

    const { limit } = plan;
    v.speed = approach(v.speed, limit, dt * (limit < v.speed ? 14 : 3.2));
    const target = clamp(plan.target, -MAX_RIGHT, MAX_LEFT);
    // Vehicles need some forward roll to change line.
    const agility = 1.9 * clamp(v.speed / 3, 0.25, 1);
    const before = v.lateral;
    if (v.stunned === 0)
      v.lateral = clamp(
        v.lateral + clamp((target - v.lateral) * 2.5, -agility, agility) * dt,
        plan.rightmost,
        plan.leftmost,
      );
    const rate = (v.lateral - before) / dt;
    v.lateralRate += (rate - v.lateralRate) * (1 - Math.exp(-10 * dt));

    v.d = MathUtils.euclideanModulo(v.d + v.speed * dt, route.length);
    v.spin = (v.spin + v.speed * dt) % (Math.PI * 200);
    const { x, z, heading } = route.at(v.d, v.lateral);
    v.collider.x = x;
    v.collider.z = z;
    v.collider.yaw = heading;
  }

  /** Two bikes passing the same auto must not steer into each other. */
  private keepApart(v: Vehicle, other: Hazard, ahead: number): void {
    const reach = v.model.halfLength + other.halfLength + BESIDE.along;
    if (Math.abs(ahead) > reach) return;
    const { plan } = this;
    const width = v.model.halfWidth + other.halfWidth + BESIDE.across;
    // Never pushes anyone over: staying put is always allowed.
    if (other.lateral > v.lateral)
      plan.leftmost = Math.min(
        plan.leftmost,
        Math.max(other.lateral - width, v.lateral),
      );
    else
      plan.rightmost = Math.max(
        plan.rightmost,
        Math.min(other.lateral + width, v.lateral),
      );
  }

  /**
   * Adjusts the plan for one obstacle in the same lane. Returns how far ahead
   * it is.
   */
  private consider(v: Vehicle, hazard: Hazard, mayOvertake: boolean): number {
    const { plan } = this;
    const { length } = this.routes[v.route];
    const half = length / 2;
    const ahead =
      MathUtils.euclideanModulo(hazard.d - v.d + half, length) - half;
    if (ahead < -4 || ahead > LOOK_AHEAD) return ahead;
    const clearance = v.model.halfWidth + hazard.halfWidth + 0.25;
    // In a queue, bikes finish passing whoever is alongside but start no more.
    const isBeside = ahead < v.model.halfLength + hazard.halfLength;
    const mayPass = mayOvertake && (isBeside || !plan.queueing);
    if (mayPass && Math.abs(hazard.lateral - plan.target) < clearance) {
      // Pass on the right; dodge left only for oncoming riders or no room.
      const right = hazard.lateral - clearance;
      const left = hazard.lateral + clearance;
      const leftFirst = hazard.speed < -1 && left <= MAX_LEFT;
      if (!leftFirst && right >= -MAX_RIGHT) plan.target = right;
      else if (left <= MAX_LEFT) plan.target = left;
    }
    if (ahead > 0 && Math.abs(hazard.lateral - v.lateral) < clearance - 0.15) {
      const gap = ahead - v.model.halfLength - hazard.halfLength - 1.2;
      plan.limit = Math.min(
        plan.limit,
        Math.max(hazard.speed, 0) + Math.max(gap, 0) * 1.3,
      );
    }
    return ahead;
  }

  private collide(v: Vehicle, scooter: Scooter): number {
    const { position, radius } = scooter;
    // Slightly slimmer than the static-wall radius: near misses are the fun.
    const hit = findContact(position.x, position.z, radius * 0.7, v.collider);
    if (!hit) return 0;
    const { nx, nz, depth } = hit;
    const sin = Math.sin(v.collider.yaw);
    const cos = Math.cos(v.collider.yaw);
    const impact = scooter.resolveContact(
      nx,
      nz,
      depth,
      sin * v.speed,
      cos * v.speed,
    );
    if (impact < 1) return impact;
    scooter.triggerBump(clamp(impact / 8, 0.5, 1.4));
    v.stunned = 0.9;
    v.speed *= 0.25;
    v.wobble = 1;
    // Shoved sideways, away from the player.
    const away = -(nx * cos - nz * sin);
    v.lateral = clamp(v.lateral + away * 0.2, -MAX_RIGHT, MAX_LEFT);
    return impact;
  }
}

/**
 * Uploads a mesh's instances. The shadow pass draws only the first `casting`
 * of them, the picture all `count`.
 */
function setCounts(mesh: InstancedMesh, count: number, casting: number): void {
  mesh.count = mesh.userData.count = count;
  mesh.userData.casting = casting;
  mesh.visible = count > 0;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}

/** Smallest signed turn from one heading to another. */
function angleBetween(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/** How far the scooter is ahead of a vehicle, along the vehicle's heading. */
function lead(vehicle: BoxCollider, scooter: Scooter): number {
  const dx = scooter.position.x - vehicle.x;
  const dz = scooter.position.z - vehicle.z;
  return dx * Math.sin(vehicle.yaw) + dz * Math.cos(vehicle.yaw);
}
