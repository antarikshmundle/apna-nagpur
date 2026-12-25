import {
  BufferGeometry,
  CylinderGeometry,
  Material,
  SphereGeometry,
  TorusGeometry,
} from "three";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { box, tint } from "@/world/context";
import { limb } from "./scooterModel";

const WHITE = 0xffffff;
const HEADLIGHT = 0xffe9b8;
const TAILLIGHT = 0xe0241a;

/** One vehicle type, split by how its instances are coloured. */
export interface VehicleGeometry {
  /** Colours are baked in. */
  base: BufferGeometry;
  /** White, to be multiplied by each vehicle's own paint colour. */
  paint: BufferGeometry;
  /** Head and tail lamps, unlit so they can flash. */
  lights: BufferGeometry;
  wheels: readonly { x: number; z: number; radius: number }[];
  halfWidth: number;
  halfLength: number;
}

type Vec3 = readonly [number, number, number];

/** Merge-only batch: the material is just a key, and never rendered. */
function parts(material: Material) {
  const batch = new MeshBatcher();
  const add = (geometry: BufferGeometry, position?: Vec3, rotation?: Vec3) => {
    batch.add(material, geometry, position, rotation);
    return api;
  };
  const api = { add, merge: () => batch.merge() };
  return api;
}

const ball = (radius: number, color: number) =>
  tint(new SphereGeometry(radius, 10, 7), color);

/** Unit-radius wheel on the X axis; scaled per vehicle. */
export function createWheelGeometry(material: Material): BufferGeometry {
  const wheel = parts(material)
    .add(tint(new TorusGeometry(0.8, 0.2, 6, 16), 0x17181a), [0, 0, 0], [0, Math.PI / 2, 0])
    .add(tint(new CylinderGeometry(0.22, 0.22, 0.4, 8), 0xb9bdc2), [0, 0, 0], [0, 0, Math.PI / 2]);
  for (let i = 0; i < 3; i++)
    wheel.add(box(0.12, 1.4, 0.16, 0xb9bdc2), [0, 0, 0], [(i / 3) * Math.PI, 0, 0]);
  return wheel.merge();
}

/** Three-wheeler with a yellow canopy; the tub takes the paint colour. */
export function createAutoGeometry(material: Material): VehicleGeometry {
  const canopy = 0xf5b915;
  const frame = 0x1d1e20;
  const khaki = 0xb8a070;
  const base = parts(material)
    .add(box(1.28, 0.08, 2.2, frame), [0, 0.36, -0.1])
    // Canopy: roof, rounded front lip, rear quarter and back panel.
    .add(box(1.36, 0.09, 1.95, canopy), [0, 1.76, -0.28])
    .add(box(1.24, 0.08, 0.34, canopy), [0, 1.71, 0.8], [0.28, 0, 0])
    .add(box(1.34, 0.72, 0.09, canopy), [0, 1.4, -1.22])
    .add(box(0.07, 0.72, 0.5, canopy), [0.64, 1.4, -1])
    .add(box(0.07, 0.72, 0.5, canopy), [-0.64, 1.4, -1])
    .add(box(0.7, 0.3, 0.03, 0x3a4650), [0, 1.45, -1.275])
    // Windshield and posts.
    .add(box(1.08, 0.6, 0.03, 0x7f98a3), [0, 1.34, 0.93], [-0.16, 0, 0])
    .add(tint(limb([0.58, 1, 0.98], [0.6, 1.72, 0.84], 0.03), frame))
    .add(tint(limb([-0.58, 1, 0.98], [-0.6, 1.72, 0.84], 0.03), frame))
    .add(tint(limb([0.63, 0.7, -0.12], [0.63, 1.74, -0.12], 0.025), frame))
    .add(tint(limb([-0.63, 0.7, -0.12], [-0.63, 1.74, -0.12], 0.025), frame))
    // Benches, driver and handlebar.
    .add(box(1.12, 0.14, 0.45, 0x5b2d1c), [0, 0.76, -0.8])
    .add(box(1.12, 0.5, 0.1, 0x5b2d1c), [0, 1.06, -1.08])
    .add(box(0.6, 0.12, 0.34, 0x33261f), [0, 0.76, 0.1])
    // The driver wears khaki, as the licence requires.
    .add(tint(limb([0, 0.98, 0.06], [0, 1.22, 0.1], 0.175), khaki))
    .add(tint(limb([0.17, 1.24, 0.12], [0.3, 1.04, 0.6], 0.045), khaki))
    .add(tint(limb([-0.17, 1.24, 0.12], [-0.3, 1.04, 0.6], 0.045), khaki))
    .add(tint(limb([-0.36, 1.03, 0.62], [0.36, 1.03, 0.62], 0.02), frame))
    .add(ball(0.12, 0x7d4d30), [0, 1.5, 0.14])
    .add(ball(0.125, 0x15120f), [0, 1.54, 0.11])
    // Yellow waistline, number plate and mirrors.
    .add(box(1.37, 0.07, 1.3, canopy), [0, 0.98, -0.62])
    .add(box(0.46, 0.13, 0.02, canopy), [0, 0.52, -1.29])
    .add(box(0.46, 0.13, 0.02, canopy), [0, 0.5, 1.2])
    .add(ball(0.07, frame), [0.68, 1.2, 0.98])
    .add(ball(0.07, frame), [-0.68, 1.2, 0.98]);

  const paint = parts(material)
    .add(box(1.35, 0.6, 1.3, WHITE), [0, 0.66, -0.62])
    .add(box(1.1, 0.62, 0.1, WHITE), [0, 0.72, 1.02], [-0.14, 0, 0])
    .add(box(0.72, 0.3, 0.4, WHITE), [0, 0.52, 1.02])
    .add(box(0.06, 0.3, 0.8, WHITE), [0.6, 0.52, 0.5])
    .add(box(0.06, 0.3, 0.8, WHITE), [-0.6, 0.52, 0.5]);

  const lights = parts(material)
    .add(ball(0.1, HEADLIGHT), [0.32, 0.8, 1.1])
    .add(ball(0.1, HEADLIGHT), [-0.32, 0.8, 1.1])
    .add(box(0.16, 0.1, 0.04, TAILLIGHT), [0.52, 0.72, -1.28])
    .add(box(0.16, 0.1, 0.04, TAILLIGHT), [-0.52, 0.72, -1.28]);

  return {
    base: base.merge(),
    paint: paint.merge(),
    lights: lights.merge(),
    wheels: [
      { x: 0, z: 0.98, radius: 0.25 },
      { x: 0.56, z: -0.72, radius: 0.25 },
      { x: -0.56, z: -0.72, radius: 0.25 },
    ],
    halfWidth: 0.68,
    halfLength: 1.3,
  };
}

/** Commuter motorcycle with rider; tank and helmet take the paint colour. */
export function createBikeGeometry(material: Material): VehicleGeometry {
  const dark = 0x202226;
  const shirt = 0xd9e0e4;
  const denim = 0x35435c;
  const skin = 0x7d4d30;
  const base = parts(material)
    .add(box(0.24, 0.3, 0.42, 0x6e7276), [0, 0.46, 0.02])
    .add(box(0.27, 0.1, 0.78, dark), [0, 0.84, -0.34], [0.04, 0, 0])
    .add(tint(limb([0.07, 0.3, 0.68], [0.07, 0.92, 0.44], 0.025), 0x9a9ea2))
    .add(tint(limb([-0.07, 0.3, 0.68], [-0.07, 0.92, 0.44], 0.025), 0x9a9ea2))
    .add(tint(limb([-0.34, 1, 0.38], [0.34, 1, 0.38], 0.02), dark))
    .add(tint(limb([-0.15, 0.34, -0.1], [-0.17, 0.42, -0.82], 0.045), 0xa9adb1))
    .add(tint(limb([0, 0.5, -0.2], [0, 0.32, -0.62], 0.05), dark))
    .add(box(0.2, 0.09, 0.02, 0xf2efe4), [0, 0.6, -0.86])
    // Rider.
    .add(tint(limb([0, 1, -0.3], [0, 1.32, -0.2], 0.155), shirt))
    .add(tint(limb([0, 1.42, -0.17], [0, 1.5, -0.15], 0.05), skin));
  for (const side of [-1, 1])
    base
      .add(tint(limb([side * 0.1, 0.92, -0.28], [side * 0.18, 0.78, 0.12], 0.07), denim))
      .add(tint(limb([side * 0.18, 0.78, 0.12], [side * 0.16, 0.38, -0.02], 0.055), denim))
      .add(tint(limb([side * 0.18, 1.36, -0.2], [side * 0.27, 1.14, 0.05], 0.05), shirt))
      .add(tint(limb([side * 0.27, 1.14, 0.05], [side * 0.3, 1.03, 0.36], 0.038), skin));

  const paint = parts(material)
    .add(box(0.3, 0.24, 0.5, WHITE), [0, 0.88, 0.2], [-0.12, 0, 0])
    .add(box(0.2, 0.2, 0.34, WHITE), [0, 0.68, -0.5])
    .add(box(0.12, 0.04, 0.44, WHITE), [0, 0.64, 0.7])
    .add(ball(0.15, WHITE), [0, 1.62, -0.13]);

  const lights = parts(material)
    .add(ball(0.09, HEADLIGHT), [0, 0.9, 0.56])
    .add(box(0.14, 0.07, 0.04, TAILLIGHT), [0, 0.76, -0.84]);

  return {
    base: base.merge(),
    paint: paint.merge(),
    lights: lights.merge(),
    wheels: [
      { x: 0, z: 0.68, radius: 0.3 },
      { x: 0, z: -0.62, radius: 0.3 },
    ],
    halfWidth: 0.36,
    halfLength: 0.95,
  };
}
