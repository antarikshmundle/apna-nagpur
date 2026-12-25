import {
  AdditiveBlending,
  BufferGeometry,
  CapsuleGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Shape,
  SphereGeometry,
  SpotLight,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";

export const WHEEL_RADIUS = 0.24;
const FRONT_AXLE_Z = 0.7;
const REAR_AXLE_Z = -0.6;

/**
 * Model space: +Z forward, +Y up, +X is the rider's left, origin on the ground.
 *
 * root (position + heading)
 * └─ lean (roll about the tyre contact line)
 *    ├─ frontFork (steers) ─ frontWheel (spins)
 *    ├─ rearWheel (spins)
 *    └─ sprung (suspension bob + pitch): body, handlebar (steers), rider
 */
export interface ScooterModel {
  root: Group;
  lean: Group;
  sprung: Group;
  frontFork: Group;
  handlebar: Group;
  frontWheel: Group;
  rearWheel: Group;
  rider: Group;
  tailLight: MeshStandardMaterial;
  /** Steel poha dabba on the rear rack, shown during deliveries. */
  cargo: Group;
}

/** Extrudes a side-view outline of [z, y] points across the scooter's width. */
function sideProfile(
  points: readonly (readonly [number, number])[],
  width: number,
  bevel = 0.03,
): BufferGeometry {
  const shape = new Shape();
  points.forEach(([z, y], i) =>
    i === 0 ? shape.moveTo(z, y) : shape.lineTo(z, y),
  );
  const depth = width - bevel * 2;
  return new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel,
    bevelSegments: 2,
  })
    .rotateY(-Math.PI / 2)
    .translate(depth / 2, 0, 0);
}

/** A capsule spanning two points: limbs, stalks and bars. */
export function limb(
  from: readonly [number, number, number],
  to: readonly [number, number, number],
  radius: number,
): BufferGeometry {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const direction = b.clone().sub(a);
  const length = direction.length();
  const rotation = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    direction.normalize(),
  );
  return new CapsuleGeometry(radius, length, 3, 8)
    .applyQuaternion(rotation)
    .translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

function createWheel(
  tyre: MeshStandardMaterial,
  metal: MeshStandardMaterial,
): Group {
  const wheel = new Group();
  const batch = new MeshBatcher();
  const across: [number, number, number] = [0, 0, Math.PI / 2];
  batch.add(
    tyre,
    new TorusGeometry(WHEEL_RADIUS - 0.06, 0.06, 8, 24),
    [0, 0, 0],
    [0, Math.PI / 2, 0],
  );
  batch.add(metal, new CylinderGeometry(0.05, 0.05, 0.13, 12), [0, 0, 0], across);
  // Five chunky spokes make the spin readable from the chase camera.
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2;
    batch.add(
      metal,
      new RoundedBoxGeometry(0.07, 0.14, 0.035, 1, 0.01),
      [0, Math.cos(angle) * 0.085, Math.sin(angle) * 0.085],
      [angle, 0, 0],
    );
  }
  batch.build(wheel);
  return wheel;
}

function createNumberPlate(): MeshStandardMaterial {
  const map = createCanvasTexture(256, 96, (ctx) => {
    ctx.fillStyle = "#f4f1e6";
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = ctx.fillStyle = "#151515";
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 246, 86);
    ctx.font = "bold 40px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // MH 31 is Nagpur's RTO code.
    ctx.fillText("MH31 AN 0001", 128, 50, 226);
  });
  return new MeshStandardMaterial({ map, roughness: 0.6 });
}

export function createScooterModel(): ScooterModel {
  const paint = new MeshStandardMaterial({
    color: 0xb3202a,
    roughness: 0.32,
    metalness: 0.15,
  });
  const plastic = new MeshStandardMaterial({ color: 0x24262b, roughness: 0.75 });
  const seatVinyl = new MeshStandardMaterial({ color: 0x3a2419, roughness: 0.85 });
  const metal = new MeshStandardMaterial({
    color: 0xc4c7cc,
    roughness: 0.35,
    metalness: 0.6,
  });
  const tyre = new MeshStandardMaterial({ color: 0x17181a, roughness: 0.95 });
  const fenderPaint = paint.clone();
  fenderPaint.side = DoubleSide;
  const amber = new MeshStandardMaterial({
    color: 0xff9a2e,
    emissive: 0xff7a00,
    emissiveIntensity: 0.5,
  });
  const headLens = new MeshStandardMaterial({
    color: 0xfff6df,
    emissive: 0xffe2a8,
    emissiveIntensity: 2.2,
  });
  const tailLight = new MeshStandardMaterial({
    color: 0xc01418,
    emissive: 0xff1a12,
    emissiveIntensity: 0.8,
  });
  const plate = createNumberPlate();
  const shirt = new MeshStandardMaterial({ color: 0xe8dcc0, roughness: 0.9 });
  const denim = new MeshStandardMaterial({ color: 0x2c3d5c, roughness: 0.9 });
  const skin = new MeshStandardMaterial({ color: 0x8d5a3a, roughness: 0.8 });
  const helmet = new MeshStandardMaterial({ color: 0xf08a1c, roughness: 0.3 });

  const root = new Group();
  const lean = new Group();
  const sprung = new Group();
  const frontFork = new Group();
  const handlebar = new Group();
  const rider = new Group();
  root.add(lean);
  lean.add(sprung, frontFork);

  // --- Wheels and front fender -------------------------------------------
  frontFork.position.set(0, WHEEL_RADIUS, FRONT_AXLE_Z);
  const frontWheel = createWheel(tyre, metal);
  const rearWheel = createWheel(tyre, metal);
  rearWheel.position.set(0, WHEEL_RADIUS, REAR_AXLE_Z);
  frontFork.add(frontWheel);
  lean.add(rearWheel);

  const fork = new MeshBatcher();
  fork.add(
    fenderPaint,
    new CylinderGeometry(0.29, 0.29, 0.17, 16, 1, true, -0.35, 2.3),
    [0, 0, 0],
    [0, 0, Math.PI / 2],
  );
  for (const x of [-0.095, 0.095])
    fork.add(metal, limb([x, 0, 0], [x * 0.8, 0.42, -0.2], 0.018));
  fork.build(frontFork);

  // --- Bodywork ----------------------------------------------------------
  const body = new MeshBatcher();
  body.add(
    paint,
    sideProfile(
      [
        [-0.9, 0.62],
        [-0.84, 0.75],
        [-0.12, 0.7],
        [-0.03, 0.58],
        [-0.02, 0.3],
        [-0.26, 0.29],
        [-0.38, 0.46],
        [-0.72, 0.53],
      ],
      0.4,
      0.05,
    ),
  );
  // Leg shield, with a dark inner panel facing the rider.
  body.add(
    paint,
    sideProfile(
      [
        [0.36, 0.27],
        [0.44, 0.27],
        [0.56, 0.6],
        [0.44, 0.92],
        [0.35, 0.94],
        [0.42, 0.6],
      ],
      0.44,
      0.04,
    ),
  );
  body.add(
    plastic,
    new RoundedBoxGeometry(0.34, 0.42, 0.05, 2, 0.02),
    [0, 0.66, 0.36],
    [-0.08, 0, 0],
  );
  body.add(plastic, new RoundedBoxGeometry(0.4, 0.08, 0.56, 2, 0.03), [0, 0.28, 0.17]);
  body.add(metal, new RoundedBoxGeometry(0.43, 0.025, 0.5, 1, 0.01), [0, 0.265, 0.17]);
  // Chrome chevron and side strips.
  body.add(metal, new RoundedBoxGeometry(0.16, 0.03, 0.02, 1, 0.008), [0, 0.74, 0.565], [-0.38, 0, 0]);
  for (const x of [-0.205, 0.205])
    body.add(metal, new RoundedBoxGeometry(0.012, 0.022, 0.5, 1, 0.005), [x, 0.6, -0.45], [0.06, 0, 0]);
  // Seat, rear grab rail, engine case and exhaust.
  body.add(
    seatVinyl,
    sideProfile(
      [
        [-0.82, 0.78],
        [-0.8, 0.85],
        [-0.46, 0.85],
        [-0.38, 0.81],
        [-0.1, 0.81],
        [-0.06, 0.74],
      ],
      0.32,
      0.04,
    ),
  );
  body.add(metal, limb([-0.15, 0.82, -0.8], [-0.12, 0.88, -0.97], 0.014));
  body.add(metal, limb([0.15, 0.82, -0.8], [0.12, 0.88, -0.97], 0.014));
  body.add(metal, limb([-0.12, 0.88, -0.97], [0.12, 0.88, -0.97], 0.014));
  body.add(plastic, new RoundedBoxGeometry(0.08, 0.13, 0.46, 2, 0.035), [0.13, 0.33, -0.36]);
  body.add(metal, limb([-0.17, 0.24, -0.35], [-0.18, 0.31, -0.86], 0.05));
  body.add(plastic, new CylinderGeometry(0.032, 0.032, 0.03, 10), [-0.18, 0.318, -0.915], [Math.PI / 2, 0, 0]);
  // Lamps and plates.
  body.add(tailLight, new RoundedBoxGeometry(0.24, 0.09, 0.06, 2, 0.025), [0, 0.67, -0.93]);
  for (const x of [-0.165, 0.165]) {
    body.add(amber, new RoundedBoxGeometry(0.07, 0.07, 0.06, 2, 0.02), [x, 0.67, -0.915]);
    body.add(amber, new RoundedBoxGeometry(0.07, 0.05, 0.04, 2, 0.015), [x, 0.7, 0.545]);
  }
  body.add(plastic, new RoundedBoxGeometry(0.2, 0.2, 0.03, 1, 0.01), [0, 0.5, -0.86], [0.25, 0, 0]);
  body.add(plate, new PlaneGeometry(0.24, 0.09), [0, 0.5, -0.885], [0.25, Math.PI, 0]);
  body.build(sprung);

  // --- Handlebar, headlight and mirrors ----------------------------------
  handlebar.position.set(0, 0.98, 0.36);
  sprung.add(handlebar);
  const bars = new MeshBatcher();
  bars.add(paint, new RoundedBoxGeometry(0.3, 0.17, 0.2, 3, 0.06), [0, 0.02, 0.02]);
  bars.add(plastic, new RoundedBoxGeometry(0.2, 0.03, 0.12, 1, 0.01), [0, 0.105, -0.02], [-0.25, 0, 0]);
  bars.add(headLens, new SphereGeometry(0.085, 16, 10), [0, 0.02, 0.105], [0, 0, 0], [1.15, 0.8, 0.45]);
  for (const side of [-1, 1]) {
    bars.add(metal, limb([side * 0.12, 0.03, 0], [side * 0.22, 0.045, -0.04], 0.016));
    bars.add(plastic, limb([side * 0.23, 0.045, -0.045], [side * 0.34, 0.045, -0.08], 0.024));
    bars.add(metal, limb([side * 0.2, 0.04, 0.02], [side * 0.33, 0.035, -0.02], 0.008));
    bars.add(plastic, limb([side * 0.17, 0.05, -0.02], [side * 0.27, 0.25, -0.02], 0.009));
    bars.add(plastic, new SphereGeometry(0.06, 12, 8), [side * 0.29, 0.28, -0.02], [0, 0, 0], [1.15, 0.8, 0.3]);
    bars.add(metal, new SphereGeometry(0.05, 12, 8), [side * 0.29, 0.28, -0.032], [0, 0, 0], [1.1, 0.75, 0.2]);
  }
  bars.build(handlebar);

  const glow = new Sprite(
    new SpriteMaterial({
      map: createCanvasTexture(64, 64, (ctx) => {
        const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
        gradient.addColorStop(0, "rgba(255,236,190,0.9)");
        gradient.addColorStop(0.3, "rgba(255,214,140,0.3)");
        gradient.addColorStop(1, "rgba(255,200,120,0)");
        ctx.fillStyle = gradient;
        ctx.fillRect(0, 0, 64, 64);
      }),
      blending: AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  glow.position.set(0, 0.02, 0.19);
  glow.scale.setScalar(0.55);
  handlebar.add(glow);

  const beam = new SpotLight(0xffdfa6, 45, 26, 0.5, 0.8, 1.4);
  beam.position.set(0, 0.02, 0.2);
  beam.target.position.set(0, -1, 7);
  handlebar.add(beam, beam.target);

  // --- Rider -------------------------------------------------------------
  const person = new MeshBatcher();
  person.add(shirt, limb([0, 1.0, -0.33], [0, 1.3, -0.26], 0.15), [0, 0, 0], [0, 0, 0], [1.12, 1, 1]);
  person.add(denim, new SphereGeometry(0.17, 12, 8), [0, 0.93, -0.34], [0, 0, 0], [1.1, 0.7, 1]);
  person.add(skin, limb([0, 1.42, -0.24], [0, 1.5, -0.22], 0.055));
  person.add(helmet, new SphereGeometry(0.145, 18, 12), [0, 1.62, -0.2], [0, 0, 0], [0.95, 1, 1.08]);
  person.add(plastic, new RoundedBoxGeometry(0.21, 0.1, 0.08, 2, 0.03), [0, 1.62, -0.082]);
  for (const side of [-1, 1]) {
    person.add(denim, limb([side * 0.1, 0.92, -0.3], [side * 0.16, 0.86, 0.1], 0.075));
    person.add(denim, limb([side * 0.16, 0.86, 0.1], [side * 0.13, 0.42, 0.14], 0.055));
    person.add(plastic, new RoundedBoxGeometry(0.09, 0.08, 0.24, 2, 0.03), [side * 0.13, 0.36, 0.18]);
    person.add(shirt, limb([side * 0.18, 1.36, -0.25], [side * 0.27, 1.16, -0.04], 0.052));
    person.add(skin, limb([side * 0.27, 1.16, -0.04], [side * 0.285, 1.05, 0.28], 0.038));
  }
  person.build(rider);
  sprung.add(rider);

  const cargo = new Group();
  new MeshBatcher()
    .add(metal, new CylinderGeometry(0.17, 0.17, 0.26, 18), [0, 1.0, -0.8])
    .add(helmet, new CylinderGeometry(0.178, 0.178, 0.05, 18), [0, 1.0, -0.8])
    .add(metal, new CylinderGeometry(0.12, 0.175, 0.05, 18), [0, 1.155, -0.8])
    .add(plastic, new SphereGeometry(0.03, 8, 6), [0, 1.195, -0.8])
    .build(cargo);
  cargo.visible = false;
  sprung.add(cargo);

  return {
    root,
    cargo,
    lean,
    sprung,
    frontFork,
    handlebar,
    frontWheel,
    rearWheel,
    rider,
    tailLight,
  };
}
