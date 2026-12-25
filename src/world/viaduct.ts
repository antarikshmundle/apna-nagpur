import {
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { METRO_Z } from "./cityPlan";
import { addCopies, box, post, tint, type WorldContext } from "./context";

/** Height of the rails above the street. */
export const RAIL_HEIGHT = 9.95;

const CONCRETE = 0xd3cfc6;
const WHITE = 0xf0eee8;
const TEAL = 0x0fa3a0;
const BLUE = 0x1d5fae;

/**
 * Where piers stand, hand-spaced so that on the road each one is in the
 * painted median and every junction stays open for turning.
 */
const PIERS = [
  -340, -316, -292, -268, -207, -150, -128, -106, -84, -62, -40, -18, 18, 38,
  58, 90, 112, 134, 152, 188, 210, 232, 252, 303, 346, 374, 402, 430, 458, 486,
];

/** Elevated Maha Metro line, running due west over Sitabuldi. */
export function buildViaduct(ctx: WorldContext): void {
  const { root, solid } = ctx;
  const pillars = PIERS.map((x) => ({ x, z: METRO_Z }));
  const pillar = new MeshBatcher()
    .add(solid, post(0.85, 9.2, CONCRETE, 14), [0, 3.6, 0])
    .add(solid, post(1.15, 0.7, 0xe9b91f, 14), [0, 0.35, 0])
    .add(solid, post(1.16, 0.22, 0x1f1d1b, 14), [0, 0.36, 0])
    .add(solid, post(0.88, 0.5, TEAL, 14), [0, 5.6, 0])
    .add(solid, post(0.88, 0.16, BLUE, 14), [0, 5.1, 0])
    // Flared pier head under the girder.
    .add(
      solid,
      tint(new CylinderGeometry(3.1, 1.15, 1.7, 4), CONCRETE),
      [0, 7.7, 0],
      [0, Math.PI / 4, 0],
      [0.62, 1, 1.25],
    )
    // Mast carrying the overhead wire.
    .add(solid, box(0.16, 5.4, 0.16, 0x8d989c), [0, 12.5, 3.7])
    .add(solid, box(0.1, 0.1, 3.8, 0x8d989c), [0, 14.8, 1.9])
    .merge();
  addCopies(ctx, pillar, pillars);
  for (const { x, z } of pillars)
    ctx.colliders.push({ x, z, radius: 1.15, tall: true });

  const deck = new MeshBatcher();
  const length = PIERS[PIERS.length - 1] - PIERS[0] + 20;
  const middle = (PIERS[PIERS.length - 1] + PIERS[0]) / 2;
  const beam = (h: number, d: number, color: number, y: number, z = 0) =>
    deck.add(solid, box(length, h, d, color), [middle, y, METRO_Z + z]);
  beam(0.9, 4.6, CONCRETE, 8.95);
  beam(0.45, 8.6, CONCRETE, 9.6);
  for (const side of [-1, 1]) {
    beam(0.62, 0.22, WHITE, 10.1, side * 4.2);
    beam(0.24, 0.28, TEAL, 10.28, side * 4.2);
    beam(0.12, 0.28, BLUE, 9.98, side * 4.2);
    beam(0.12, 0.09, 0x5b5550, 9.88, side * 0.72);
  }
  beam(0.03, 0.03, 0x2b2a29, 14.6);
  deck.build(root);

  // The low sun throws the real shadow sideways, so ground the viaduct with a
  // soft strip of shade directly below it.
  const shade = new Mesh(
    new PlaneGeometry(402, 13).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      map: createCanvasTexture(4, 64, (c) => {
        const gradient = c.createLinearGradient(0, 0, 0, 64);
        gradient.addColorStop(0, "rgba(20,16,24,0)");
        gradient.addColorStop(0.3, "rgba(20,16,24,0.42)");
        gradient.addColorStop(0.7, "rgba(20,16,24,0.42)");
        gradient.addColorStop(1, "rgba(20,16,24,0)");
        c.fillStyle = gradient;
        c.fillRect(0, 0, 4, 64);
      }),
      transparent: true,
      depthWrite: false,
    }),
  );
  shade.position.set(51, 0.06, METRO_Z);
  root.add(shade);
}
