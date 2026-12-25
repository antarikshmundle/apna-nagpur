import {
  CylinderGeometry,
  Material,

  MeshLambertMaterial,
  RepeatWrapping,
  RingGeometry,
  SphereGeometry,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";
import {
  addSign,
  alongRoad,
  box,
  post,
  setFrame,
  tint,
  type WorldContext,
} from "./context";
import { addWall } from "./futala";

export const STUPA = { x: 170, z: -122 };
const GROUNDS = { east: 112, west: 228, south: -178, north: -79 };
const GATE_HALF_WIDTH = 5;
const PLINTH_RADIUS = 23;
const WHITE = 0xfffaf0;
const STONE = 0xe6d9c2;
const GOLD = 0xe0ad3a;

/** Tags meshes that stay drawn at any distance. */
export const SKYLINE = "skyline";

/** Zone D's landmark: the great white stupa in its walled garden. */
export function buildDeekshabhoomi(ctx: WorldContext): void {
  const { network, flat, solid, lamps, trees } = ctx;
  const { east, west, south, north } = GROUNDS;
  const { x, z } = STUPA;

  const lawn = box(west - east, 0.04, north - south, 0x5f8a35);
  flat.add(solid, lawn, [(east + west) / 2, 0.012, (north + south) / 2]);
  // Greenery either side of the avenue as well.
  for (const side of [-1, 1])
    flat.add(solid, box(38, 0.04, 53, 0x5f8a35), [x + side * 28, 0.01, north + 26.5]);
  const path = (w: number, d: number, px: number, pz: number) =>
    flat.add(solid, box(w, 0.04, d, 0xd9c6a4), [px, 0.03, pz]);
  path(9, north - z - PLINTH_RADIUS + 2, x, (north + z + PLINTH_RADIUS) / 2);
  flat.add(
    solid,
    tint(new RingGeometry(PLINTH_RADIUS, 29, 48), 0xd9c6a4).rotateX(-Math.PI / 2),
    [x, 0.052, z],
  );

  addStupa(ctx);
  addGate(ctx);

  // Low white boundary, open at the gate.
  const style = { top: 0.95, thickness: 0.3, color: 0xf3ead8 };
  const corner = (cx: number, cz: number) => ({ x: cx, z: cz });
  const wall = (ax: number, az: number, bx: number, bz: number) =>
    addWall(ctx, ctx.city, corner(ax, az), corner(bx, bz), style);
  wall(east, north, x - GATE_HALF_WIDTH - 1, north);
  wall(x + GATE_HALF_WIDTH + 1, north, west, north);
  wall(west, north, west, south);
  wall(west, south, east, south);
  wall(east, south, east, north);

  const avenue = network.road("avenue");
  for (const side of [1, -1] as const) {
    lamps.push(...alongRoad(avenue, side, avenue.halfWidth + 0.5, 12, 6));
    for (const spot of alongRoad(avenue, side, avenue.halfWidth + 4.6, 9, 2))
      trees.push({ x: spot.x, z: spot.z, scale: 1 });
  }
  // Bodhi trees at the garden's edge, leaving the dome in full view.
  for (const tx of [east + 7, west - 7])
    for (const tz of [north - 9, north - 34, z - 14, south + 9])
      trees.push({ x: tx, z: tz, scale: 1.35 });
  for (const [dx, dz] of [[-6, 27], [6, 27], [-27, 9], [27, 9], [-27, -12], [27, -12]])
    lamps.push({ x: x + dx, z: z + dz, yaw: Math.atan2(-dx, -dz) });
}

function addStupa(ctx: WorldContext): void {
  const white = lessHazy(
    new MeshLambertMaterial({ vertexColors: true, emissive: 0x4a3f36 }),
  );
  const batch = new MeshBatcher();
  batch.frame.makeTranslation(STUPA.x, 0, STUPA.z);
  const ring = (radius: number, height: number, y: number, color = WHITE) =>
    batch.add(white, tint(new CylinderGeometry(radius, radius, height, 56), color), [0, y, 0]);
  ring(PLINTH_RADIUS, 0.5, 0.25, STONE);
  ring(PLINTH_RADIUS - 1, 0.5, 0.75, STONE);
  ring(19.8, 0.6, 7.7);
  ring(20.2, 0.25, 8.1, GOLD);
  ring(18.2, 1.3, 8.8);

  // Arched windows all round the drum.
  const arcade = createCanvasTexture(128, 128, (c) => {
    c.fillStyle = "#f8f0e2";
    c.fillRect(0, 0, 128, 128);
    c.fillStyle = "#d6c7ab";
    c.fillRect(0, 0, 10, 128);
    c.fillRect(118, 0, 10, 128);
    const arch = (radius: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(64, 58, radius, Math.PI, 0);
      c.lineTo(64 + radius, 116);
      c.lineTo(64 - radius, 116);
      c.fill();
    };
    arch(40, "#cdb893");
    arch(32, "#7d5c3a");
    arch(20, "#e8b25c");
  });
  arcade.wrapS = RepeatWrapping;
  arcade.repeat.x = 28;
  const drum = lessHazy(new MeshLambertMaterial({ map: arcade, emissive: 0x3a3028 }));
  batch.add(drum, new CylinderGeometry(19, 19, 6.5, 56, 1, true), [0, 4.25, 0]);

  const dome = new SphereGeometry(17.4, 56, 20, 0, Math.PI * 2, 0, Math.PI / 2);
  batch.add(white, tint(dome, WHITE), [0, 9.4, 0]);
  // Harmika and three-tiered parasol on top.
  batch.add(white, box(4.4, 2.2, 4.4, WHITE), [0, 27.4, 0]);
  batch.add(white, box(5, 0.35, 5, GOLD), [0, 28.6, 0]);
  batch.add(white, post(0.22, 7, GOLD), [0, 32, 0]);
  [2.6, 1.9, 1.2].forEach((radius, i) =>
    batch.add(
      white,
      tint(new CylinderGeometry(radius * 0.35, radius, 0.5, 24), i % 2 ? WHITE : GOLD),
      [0, 30.4 + i * 1.6, 0],
    ),
  );
  // Porches at the four compass points.
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2;
    const out = (distance: number, y: number): [number, number, number] => [
      Math.sin(yaw) * distance,
      y,
      Math.cos(yaw) * distance,
    ];
    const turn: [number, number, number] = [0, yaw, 0];
    batch.add(white, box(8, 7.2, 3.4, WHITE), out(19.2, 4.4), turn);
    batch.add(white, box(3.6, 4.8, 0.1, 0x6b4a2c), out(20.95, 3.4), turn);
    batch.add(white, box(8.8, 0.5, 4.2, GOLD), out(19.2, 8.2), turn);
    const cap = new CylinderGeometry(1.7, 1.7, 3.4, 20, 1, false, 0, Math.PI);
    cap.rotateZ(Math.PI / 2).rotateY(Math.PI / 2);
    batch.add(white, tint(cap, WHITE), out(19.2, 8.4), turn);
    batch.add(white, box(6, 0.25, 1.4, STONE), out(22.4, 1.05), turn);
  }
  const before = ctx.root.children.length;
  batch.build(ctx.root);
  for (const mesh of ctx.root.children.slice(before)) mesh.name = SKYLINE;
  ctx.colliders.push({ ...STUPA, radius: PLINTH_RADIUS, tall: true });
}

/** Sanchi-style torana over the northern entrance. */
function addGate(ctx: WorldContext): void {
  const { city, solid, colliders } = ctx;
  const z = GROUNDS.north;
  setFrame(city, STUPA.x, z, 0);
  for (const side of [-1, 1]) {
    const x = side * GATE_HALF_WIDTH;
    city.add(solid, box(1.3, 7.6, 1.3, STONE), [x, 3.8, 0]);
    city.add(solid, box(1.7, 0.6, 1.7, WHITE), [x, 0.3, 0]);
    city.add(solid, box(1.7, 0.4, 1.7, GOLD), [x, 7.6, 0]);
    city.add(solid, tint(new SphereGeometry(0.75, 14, 8), WHITE), [x, 10.9, 0]);
    city.add(solid, box(0.7, 3, 0.7, STONE), [x, 9.2, 0]);
    colliders.push({ x: STUPA.x + x, z, yaw: 0, halfX: 0.75, halfZ: 0.75 });
  }
  [8.1, 9.4, 10.6].forEach((y, i) => {
    const width = 14 - i * 1.1;
    city.add(solid, box(width, 0.55, 0.8, i === 1 ? WHITE : STONE), [0, y, 0]);
    for (const side of [-1, 1])
      city.add(
        solid,
        tint(new CylinderGeometry(0.42, 0.42, 0.95, 14), GOLD),
        [(side * width) / 2, y, 0],
        [Math.PI / 2, 0, 0],
      );
  });
  // Dhamma wheel above the middle.
  const wheel = tint(new CylinderGeometry(1, 1, 0.16, 24), GOLD);
  city.add(solid, wheel, [0, 11.9, 0], [Math.PI / 2, 0, 0]);
  addSign(ctx, city, "deekshabhoomi", 5.4, [0, 6.6, 0.6]);
  city.frame.identity();
}

/** Lets a landmark show through haze that would hide ordinary buildings. */
function lessHazy<T extends Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <fog_fragment>",
      /* glsl */ `
        #ifdef USE_FOG
          float haze = smoothstep(fogNear, fogFar * 1.5, vFogDepth) * 0.72;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, haze);
        #endif
      `,
    );
  };
  return material;
}

