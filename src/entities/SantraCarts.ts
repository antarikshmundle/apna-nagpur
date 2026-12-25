import {
  BufferGeometry,
  DynamicDrawUsage,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Material,
  Matrix4,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  TorusGeometry,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { disposeObject3D } from "@/engine/dispose";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { approach, clamp } from "@/engine/math";
import type { BoxCollider } from "@/types";
import { findContact } from "@/world/collision";
import { box, tint } from "@/world/context";
import type { NagpurWorld } from "@/world/NagpurWorld";
import { signAspect } from "@/world/SignageGenerator";
import type { Scooter } from "./Scooter";

const ORANGE_RADIUS = 0.12;
const TRAY_HEIGHT = 0.93;
const SIGN_HEIGHT = 2.15;
/** Closing speed needed to topple the pile, m/s. */
const SPILL_SPEED = 2.5;
const RESPAWN_SECONDS = 17;
const FADE_SECONDS = 0.45;
const GRAVITY = 13;
const SIGN_WIDTH = 1.5;

/** Resting spots of the pile, bottom layer first, in cart space. */
const PILE = createPile();

interface Orange {
  position: Vector3;
  velocity: Vector3;
  rotation: Quaternion;
  asleep: boolean;
}

interface Cart {
  home: { x: number; z: number; yaw: number };
  collider: BoxCollider;
  oranges: Orange[];
  /** Seconds since the spill, or -1 while the pile is intact. */
  spilled: number;
  /** 0..1 size of the oranges while they vanish and reappear. */
  scale: number;
  velocityX: number;
  velocityZ: number;
  wobble: number;
  height: number;
  dirty: boolean;
}

/**
 * Handcarts of Nagpur oranges. A pile's own fruit becomes the burst, so the
 * number of rolling oranges can never exceed what the carts display.
 */
export class SantraCarts {
  readonly object = new Group();
  readonly obstacles: BoxCollider[] = [];

  private readonly carts: Cart[] = [];
  private readonly bodies: InstancedMesh;
  private readonly signs: InstancedMesh;
  private readonly fruit: InstancedMesh;
  private time = 0;

  private readonly matrix = new Matrix4();
  private readonly part = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3(1, 1, 1);
  private readonly rotation = new Quaternion();
  private readonly spin = new Quaternion();
  private readonly axis = new Vector3();
  private readonly euler = new Euler(0, 0, 0, "YXZ");

  constructor(private readonly world: NagpurWorld) {
    this.placeCarts();
    const solid = new MeshLambertMaterial({ vertexColors: true });
    const peel = new MeshLambertMaterial({
      color: 0xff7a0f,
      emissive: 0x6b2300,
      flatShading: true,
    });
    const count = this.carts.length;
    this.bodies = this.instances(createCartGeometry(solid), solid, count);
    this.signs = this.instances(
      createSignGeometry(),
      world.signs.material("santra"),
      count,
    );
    this.fruit = this.instances(
      new IcosahedronGeometry(ORANGE_RADIUS, 1),
      peel,
      count * PILE.length,
    );
  }

  /**
   * Must run in the physics step, right after the scooter moves. Returns true
   * when a pile goes flying.
   */
  collide(scooter: Scooter): boolean {
    let smashed = false;
    for (const cart of this.carts) {
      const { position, radius } = scooter;
      const hit = findContact(position.x, position.z, radius, cart.collider);
      if (!hit) continue;
      const { nx, nz, depth } = hit;
      const vx = scooter.velocityX;
      const vz = scooter.velocityZ;
      const impact = scooter.resolveContact(nx, nz, depth);
      if (impact < 1) continue;
      cart.wobble = 1;
      // The cart gives way a little.
      const shove = Math.min(impact * 0.22, 2.6);
      cart.velocityX -= nx * shove;
      cart.velocityZ -= nz * shove;
      if (impact > SPILL_SPEED && cart.spilled < 0) {
        this.spill(cart, vx, vz);
        smashed = true;
      }
    }
    return smashed;
  }

  /** Restores every disturbed cart at once (the R key). */
  reset(): void {
    for (const cart of this.carts)
      if (cart.spilled >= 0) cart.spilled = Math.max(cart.spilled, RESPAWN_SECONDS);
  }

  update(dt: number, scooter: Scooter): void {
    this.time += dt;
    this.carts.forEach((cart, index) => {
      this.moveCart(cart, dt);
      if (cart.spilled >= 0) this.advanceSpill(cart, dt, scooter);
      if (cart.dirty) this.pose(cart, index);
    });
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private instances(
    geometry: BufferGeometry,
    material: Material,
    count: number,
  ): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    this.object.add(mesh);
    return mesh;
  }

  private placeCarts(): void {
    const { path } = this.world;
    const { marketStart, marketEnd } = path.marks;
    const spots: readonly (readonly [s: number, side: 1 | -1])[] = [
      [66, -1], // Across the road from the spawn point.
      [110, 1], // Just past the roundabout, on the way into the market.
      [marketStart + 68, 1],
      [marketEnd - 14, -1],
    ];
    for (const [wanted, side] of spots)
      for (let s = wanted; s < wanted + 20; s += 1) {
        const { x, z, heading } = path.at(s, side * (path.halfWidth(s) - 0.35));
        if (!this.world.isClear(x, z, 1.25)) continue;
        const collider = { x, z, yaw: heading, halfX: 0.58, halfZ: 0.98 };
        this.obstacles.push(collider);
        this.carts.push({
          home: { x, z, yaw: heading },
          collider,
          oranges: PILE.map(() => ({
            position: new Vector3(),
            velocity: new Vector3(),
            rotation: new Quaternion(),
            asleep: true,
          })),
          spilled: -1,
          scale: 1,
          velocityX: 0,
          velocityZ: 0,
          wobble: 0,
          height: this.world.surfaceHeight(x, z),
          dirty: true,
        });
        break;
      }
  }

  private spill(cart: Cart, vx: number, vz: number): void {
    cart.spilled = 0;
    this.setCartMatrix(cart);
    for (const [i, orange] of cart.oranges.entries()) {
      orange.position.copy(PILE[i]).applyMatrix4(this.matrix);
      orange.asleep = false;
      // Mostly carried along with the hit, partly bursting outward.
      const carry = 0.15 + Math.random() * 0.45;
      const angle = Math.random() * Math.PI * 2;
      const burst = 0.6 + Math.random() * 2.6;
      orange.velocity.set(
        vx * carry + Math.cos(angle) * burst,
        2.2 + Math.random() * 3.6 + PILE[i].y,
        vz * carry + Math.sin(angle) * burst,
      );
    }
  }

  private moveCart(cart: Cart, dt: number): void {
    const { collider } = cart;
    const speed = Math.hypot(cart.velocityX, cart.velocityZ);
    if (speed === 0 && cart.wobble === 0) return;
    cart.dirty = true;
    cart.wobble = approach(cart.wobble, 0, dt * 1.1);
    const slowed = approach(speed, 0, dt * 6);
    const keep = speed > 0 ? slowed / speed : 0;
    cart.velocityX *= keep;
    cart.velocityZ *= keep;
    const x = collider.x + cart.velocityX * dt;
    const z = collider.z + cart.velocityZ * dt;
    if (this.world.isClear(x, z, 0.75)) {
      collider.x = x;
      collider.z = z;
    } else {
      cart.velocityX = cart.velocityZ = 0;
    }
  }

  private advanceSpill(cart: Cart, dt: number, scooter: Scooter): void {
    cart.spilled += dt;
    cart.dirty = true;
    const vanish = cart.spilled - RESPAWN_SECONDS;
    if (vanish < 0) {
      for (const orange of cart.oranges) this.roll(orange, dt, scooter);
      return;
    }
    if (vanish < FADE_SECONDS) {
      cart.scale = 1 - vanish / FADE_SECONDS;
      return;
    }
    // Everything has shrunk away: restack at home, then grow back in.
    const { collider, home } = cart;
    const { x, z } = scooter.position;
    if (Math.hypot(home.x - x, home.z - z) < 2.2) {
      cart.scale = 0; // Wait for the player to move off the spot.
      return;
    }
    Object.assign(collider, home);
    cart.velocityX = cart.velocityZ = 0;
    cart.spilled = -1;
    cart.scale = 0;
    cart.wobble = 0.35;
  }

  private roll(orange: Orange, dt: number, scooter: Scooter): void {
    const { position, velocity } = orange;
    // Riding through the mess kicks fruit aside.
    const dx = position.x - scooter.position.x;
    const dz = position.z - scooter.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 0.55 && position.y < 0.7 && scooter.speed > 1) {
      const kick = 0.6 / Math.max(distance, 0.15);
      velocity.x = scooter.velocityX * 0.75 + dx * kick * 2;
      velocity.z = scooter.velocityZ * 0.75 + dz * kick * 2;
      velocity.y = Math.max(velocity.y, 0.8 + scooter.speed * 0.08);
      orange.asleep = false;
    }
    if (orange.asleep) return;

    // Slow frames are split, so fruit cannot sink through the road.
    const steps = Math.ceil(dt / 0.02);
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      velocity.y -= GRAVITY * h;
      const beforeX = position.x;
      const beforeZ = position.z;
      position.addScaledVector(velocity, h);
      if (this.world.isInsideBuilding(position.x, position.z)) {
        position.x = beforeX;
        position.z = beforeZ;
        velocity.x *= -0.4;
        velocity.z *= -0.4;
      }
      if (position.y > 0.45) continue;
      const floor =
        this.world.surfaceHeight(position.x, position.z) + ORANGE_RADIUS;
      if (position.y > floor) continue;
      position.y = floor;
      if (velocity.y < -0.9) {
        velocity.y *= -0.46;
        velocity.x *= 0.86;
        velocity.z *= 0.86;
      } else {
        velocity.y = 0;
        const friction = Math.exp(-1.05 * h);
        velocity.x *= friction;
        velocity.z *= friction;
      }
    }

    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > 0.01) {
      this.axis.set(velocity.z / speed, 0, -velocity.x / speed);
      this.spin.setFromAxisAngle(this.axis, (speed * dt) / ORANGE_RADIUS);
      orange.rotation.premultiply(this.spin);
    }
    if (velocity.y === 0 && speed < 0.12) orange.asleep = true;
  }

  private setCartMatrix({ collider, height, wobble }: Cart): void {
    const rock = Math.sin(this.time * 19) * wobble * wobble * 0.13;
    this.matrix.compose(
      this.position.set(collider.x, height, collider.z),
      this.rotation.setFromEuler(this.euler.set(0, collider.yaw, rock)),
      this.scale.setScalar(1),
    );
  }

  private pose(cart: Cart, index: number): void {
    if (cart.spilled < 0) cart.scale = approach(cart.scale, 1, 0.06);
    this.setCartMatrix(cart);
    this.bodies.setMatrixAt(index, this.matrix);
    this.signs.setMatrixAt(index, this.matrix);

    const scale = clamp(cart.scale, 0.0001, 1);
    cart.oranges.forEach((orange, i) => {
      const { part, position, rotation } = this;
      if (cart.spilled < 0) {
        part.compose(position.copy(PILE[i]), rotation.identity(), this.scale.setScalar(scale));
        part.premultiply(this.matrix);
      } else {
        part.compose(orange.position, orange.rotation, this.scale.setScalar(scale));
      }
      this.fruit.setMatrixAt(index * PILE.length + i, part);
    });
    for (const mesh of [this.bodies, this.signs, this.fruit])
      mesh.instanceMatrix.needsUpdate = true;
    cart.dirty = cart.spilled < 0 && cart.scale < 1;
  }
}

function createPile(): readonly Vector3[] {
  const spots: Vector3[] = [];
  const gap = ORANGE_RADIUS * 1.95;
  const layers = [
    [4, 7],
    [3, 6],
    [2, 5],
  ];
  layers.forEach(([across, along], layer) => {
    for (let i = 0; i < across; i++)
      for (let j = 0; j < along; j++)
        spots.push(
          new Vector3(
            (i - (across - 1) / 2) * gap,
            TRAY_HEIGHT + 0.04 + ORANGE_RADIUS + layer * gap * 0.74,
            (j - (along - 1) / 2) * gap,
          ),
        );
  });
  return spots;
}

/** Two faces, so riders read the board from either direction. */
function createSignGeometry(): BufferGeometry {
  const height = SIGN_WIDTH / signAspect("santra");
  const face = () =>
    new PlaneGeometry(SIGN_WIDTH, height).translate(0, 0, 0.05);
  const merged = mergeGeometries([face(), face().rotateY(Math.PI)]);
  return merged.translate(0, SIGN_HEIGHT, 0);
}

/** Wooden handcart, long side along Z, with a name board on two posts. */
function createCartGeometry(material: Material): BufferGeometry {
  const wood = 0x8f5b34;
  const darkWood = 0x5f3a20;
  const batch = new MeshBatcher();
  batch.add(material, box(1.12, 0.07, 1.9, wood), [0, TRAY_HEIGHT, 0]);
  for (const side of [-1, 1]) {
    batch.add(material, box(0.05, 0.18, 1.9, 0x2f7d4a), [side * 0.55, TRAY_HEIGHT + 0.07, 0]);
    batch.add(material, box(1.12, 0.18, 0.05, 0x2f7d4a), [0, TRAY_HEIGHT + 0.07, side * 0.93]);
    batch.add(material, box(0.08, 0.08, 1.7, darkWood), [side * 0.38, TRAY_HEIGHT - 0.08, 0]);
    batch.add(material, box(0.05, 1.5, 0.05, darkWood), [side * 0.52, 1.65, 0]);
    for (const end of [-0.6, 0.6]) {
      batch.add(material, box(0.07, 0.5, 0.07, darkWood), [side * 0.42, 0.62, end]);
      batch.add(
        material,
        tint(new TorusGeometry(0.29, 0.035, 5, 16), 0x2a2623),
        [side * 0.5, 0.325, end],
        [0, Math.PI / 2, 0],
      );
      for (const turn of [0, Math.PI / 3, (Math.PI * 2) / 3])
        batch.add(material, box(0.03, 0.56, 0.03, wood), [side * 0.5, 0.325, end], [turn, 0, 0]);
    }
  }
  batch.add(
    material,
    box(SIGN_WIDTH + 0.08, SIGN_WIDTH / signAspect("santra") + 0.08, 0.08, darkWood),
    [0, SIGN_HEIGHT, 0],
  );
  return batch.merge();
}
