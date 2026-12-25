import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  RepeatWrapping,
  TorusGeometry,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { addSign, box, post, tint, type WorldContext } from "./context";

const ISLAND_RADIUS = 8.6;
const FENCE_RADIUS = 8.1;

/** The heart of Zone A: the Zero Mile Stone on its roundabout at the origin. */
export function buildZeroMile(ctx: WorldContext): void {
  const { root } = ctx;
  const batch = new MeshBatcher();

  const kerbMap = createCanvasTexture(64, 8, (c) => {
    c.fillStyle = "#e9b91f";
    c.fillRect(0, 0, 32, 8);
    c.fillStyle = "#1c1b1a";
    c.fillRect(32, 0, 32, 8);
  });
  kerbMap.wrapS = RepeatWrapping;
  kerbMap.repeat.x = 22;
  batch.add(
    new MeshLambertMaterial({ map: kerbMap }),
    new CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS, 0.36, 64, 1, true),
    [0, 0.18, 0],
  );
  batch.add(
    new MeshLambertMaterial({ color: 0x6c7d3a }),
    new CylinderGeometry(ISLAND_RADIUS - 0.02, ISLAND_RADIUS, 0.34, 64),
    [0, 0.18, 0],
  );

  const masonry = createCanvasTexture(256, 256, (c) => {
    c.fillStyle = "#d3a56f";
    c.fillRect(0, 0, 256, 256);
    for (let row = 0; row < 8; row++)
      for (let column = -1; column < 4; column++) {
        const tone = 192 + Math.random() * 28;
        c.fillStyle = `rgb(${tone},${tone * 0.77},${tone * 0.52})`;
        c.fillRect(column * 64 + (row % 2) * 32 + 2, row * 32 + 2, 60, 28);
      }
  });
  const sandstone = new MeshLambertMaterial({ map: masonry });
  // Fakes uplighting without paying for another real light in every pixel.
  const uplit = new MeshLambertMaterial({
    map: masonry,
    emissive: 0xffa54a,
    emissiveIntensity: 0.55,
    emissiveMap: createCanvasTexture(4, 128, (c) => {
      const gradient = c.createLinearGradient(0, 128, 0, 0);
      gradient.addColorStop(0, "#ffffff");
      gradient.addColorStop(0.45, "#3a3a3a");
      gradient.addColorStop(1, "#000000");
      c.fillStyle = gradient;
      c.fillRect(0, 0, 4, 128);
    }),
  });

  // Three clean steps up to the platform.
  const steps = [
    [6.4, 0.55],
    [5.4, 0.85],
    [4.5, 1.15],
  ] as const;
  for (const [size, top] of steps)
    batch.add(sandstone, new BoxGeometry(size, 0.32, size), [0, top - 0.16, 0]);

  // Four-sided cylinders are square columns once turned 45 degrees.
  const square: [number, number, number] = [0, Math.PI / 4, 0];
  batch.add(sandstone, new BoxGeometry(1.7, 0.9, 1.7), [0, 1.6, 0]);
  batch.add(sandstone, new BoxGeometry(1.95, 0.16, 1.95), [0, 2.13, 0]);
  batch.add(uplit, new CylinderGeometry(0.5, 0.92, 6, 4), [0, 5.2, 0], square);
  batch.add(sandstone, new BoxGeometry(0.92, 0.16, 0.92), [0, 8.24, 0]);
  batch.add(sandstone, new ConeGeometry(0.56, 0.95, 4), [0, 8.78, 0], square);

  const lamp = new MeshBasicMaterial({ color: 0xffdf9e });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * 1.85;
      const z = sz * 1.85;
      batch.add(sandstone, new BoxGeometry(0.72, 0.4, 0.72), [x, 1.35, z]);
      batch.add(uplit, new CylinderGeometry(0.24, 0.28, 2.5, 12), [x, 2.78, z]);
      batch.add(sandstone, new BoxGeometry(0.7, 0.2, 0.7), [x, 4.13, z]);
      batch.add(sandstone, new ConeGeometry(0.42, 0.45, 4), [x, 4.45, z], square);
      // Ground spotlights at the platform corners.
      batch.add(ctx.solid, post(0.13, 0.16, 0x2a2927), [sx * 1.1, 1.22, sz * 1.1]);
      batch.add(lamp, new CylinderGeometry(0.1, 0.1, 0.03, 10), [sx * 1.1, 1.32, sz * 1.1]);
    }

  // Name board facing the spawn point, and the Easter egg beside it.
  for (const x of [-1.35, 1.35])
    batch.add(ctx.solid, post(0.05, 1.1, 0x4a4f52), [x, 0.8, -4.95]);
  addSign(ctx, batch, "zeroMile", 3.2, [0, 1.35, -5], Math.PI);
  batch.add(ctx.solid, post(0.045, 1.9, 0x4a4f52), [-4, 1.1, -3.95]);
  addSign(ctx, batch, "pce", 1.7, [-4, 1.95, -4], Math.PI + 0.35);
  // Low fence around the garden: posts joined by a double rail.
  for (const y of [0.62, 0.86])
    batch.add(
      ctx.solid,
      tint(new TorusGeometry(FENCE_RADIUS, 0.025, 4, 64), 0xe8dcc4),
      [0, y, 0],
      [Math.PI / 2, 0, 0],
    );
  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2;
    batch.add(ctx.solid, post(0.05, 0.66, 0xe8dcc4, 6), [
      Math.sin(angle) * FENCE_RADIUS,
      0.62,
      Math.cos(angle) * FENCE_RADIUS,
    ]);
  }
  // Marigold beds and low hedge blocks frame the lawn.
  for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2;
    batch.add(
      ctx.solid,
      tint(new IcosahedronGeometry(0.2, 0), i % 2 ? 0xf59a12 : 0xf7c51e),
      [Math.sin(angle) * 7.55, 0.44, Math.cos(angle) * 7.55],
    );
  }
  for (let i = 0; i < 12; i++) {
    const angle = ((i + 0.5) / 12) * Math.PI * 2;
    if (Math.cos(angle) < -0.6) continue; // Keep the boards visible.
    batch.add(
      ctx.solid,
      box(1.5, 0.5, 0.5, 0x4c6b2d),
      [Math.sin(angle) * 6.7, 0.55, Math.cos(angle) * 6.7],
      [0, angle, 0],
    );
  }
  batch.build(root);

  // Warm pool of light on the platform.
  const pool = new Mesh(
    new CylinderGeometry(2.2, 2.2, 0.01, 24),
    new MeshBasicMaterial({
      color: 0xffb35c,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    }),
  );
  pool.position.y = 1.17;
  root.add(pool);

  ctx.colliders.push({ x: 0, z: 0, radius: ISLAND_RADIUS });
  // On the footpath arcs between the four roads.
  for (let i = 0; i < 4; i++) {
    const angle = ((i + 0.5) * Math.PI) / 2;
    ctx.lamps.push({
      x: Math.sin(angle) * 21.6,
      z: Math.cos(angle) * 21.6,
      yaw: angle + Math.PI,
    });
  }
}
