import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RepeatWrapping,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { MeshBatcher } from "@/engine/MeshBatcher";
import {
  addInstances,
  addSign,
  box,
  post,
  setFrame,
  tint,
  type Placement,
  type WorldContext,
} from "./context";
import { SHOP_SIGNS, type SignId } from "./SignageGenerator";

const FLOOR = 3.2;
const BAY = 3.2;
const METRO_Z = 232;
const WALLS = [
  0xf2c9a0, 0xe8a79a, 0xa9d0c0, 0xf4dc8c, 0xa8c3e0, 0xf0e6d2, 0xd98d6a, 0xc9b6dc,
];
const AWNINGS = [0xe4572e, 0x1f8a83, 0xf2b01e, 0x2c5fa8, 0xb52b57, 0x4a8f3c];

interface BuildingMaterials {
  facade: MeshLambertMaterial;
  shopfront: MeshLambertMaterial;
}

interface RowOptions {
  from: number;
  to: number;
  side: 1 | -1;
  floors: readonly [min: number, max: number];
  /** Extra distance behind the footpath. */
  setback?: number;
  /** Chance of leaving a plot empty. */
  gaps?: number;
  shops?: boolean;
}

/** Zone 2: market street, the metro viaduct, and buildings on other roads. */
export function buildSitabuldi(ctx: WorldContext): void {
  const { marks } = ctx.path;
  const materials = createBuildingMaterials();
  let nextSign = 0;
  const sign = (): SignId => SHOP_SIGNS[nextSign++ % SHOP_SIGNS.length];

  const { marketStart, marketEnd, metroStart, metroEnd } = marks;
  const market = { from: marketStart + 7, to: marketEnd, shops: true };
  // The west side stays lower so late sun still reaches the street.
  addRow(ctx, materials, sign, { ...market, side: 1, floors: [2, 3], gaps: 0.1 });
  addRow(ctx, materials, sign, { ...market, side: -1, floors: [2, 4], gaps: 0.06 });
  const behind = { ...market, shops: false, setback: 14, gaps: 0.35 };
  addRow(ctx, materials, sign, { ...behind, side: -1, floors: [4, 6] });

  const metro = { from: metroStart + 2, to: metroEnd, shops: true };
  addRow(ctx, materials, sign, { ...metro, side: 1, floors: [2, 4], gaps: 0.15 });
  addRow(ctx, materials, sign, { ...metro, side: -1, floors: [3, 5], gaps: 0.15 });

  const south = { from: marks.southStart, to: marks.southEnd, gaps: 0.45 };
  addRow(ctx, materials, sign, { ...south, side: 1, floors: [1, 2], setback: 4 });
  addRow(ctx, materials, sign, { ...south, side: -1, floors: [1, 3], shops: true });

  buildStreetPoles(ctx, marketStart + 12, marketEnd);
  buildViaduct(ctx);
}

function createBuildingMaterials(): BuildingMaterials {
  // A 4 x 4 grid of window bays, multiplied by each building's wall colour.
  const facadeMap = createCanvasTexture(512, 512, (c) => {
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, 512, 512);
    for (let row = 0; row < 4; row++)
      for (let column = 0; column < 4; column++) {
        const x = column * 128;
        const y = row * 128;
        c.fillStyle = "rgba(90,70,55,0.22)"; // Floor slab line.
        c.fillRect(x, y + 118, 128, 6);
        c.fillStyle = "#8a7462";
        c.fillRect(x + 28, y + 24, 72, 74);
        const lit = (row * 3 + column * 5) % 7 === 0;
        c.fillStyle = lit ? "#ffd58a" : "#33424c";
        c.fillRect(x + 34, y + 30, 28, 62);
        c.fillRect(x + 66, y + 30, 28, 62);
        c.fillStyle = "rgba(255,225,180,0.25)";
        c.fillRect(x + 34, y + 30, 28, 18);
        c.fillStyle = "rgba(60,45,35,0.35)"; // Sunshade and sill.
        c.fillRect(x + 22, y + 16, 84, 8);
        c.fillRect(x + 24, y + 98, 80, 5);
        if ((row + column * 2) % 5 === 1) {
          c.fillStyle = "#d9d9d4"; // Window AC unit.
          c.fillRect(x + 68, y + 70, 26, 22);
          c.fillStyle = "#8d9293";
          c.fillRect(x + 71, y + 74, 20, 3);
          c.fillRect(x + 71, y + 80, 20, 3);
        }
      }
  });
  facadeMap.wrapS = facadeMap.wrapT = RepeatWrapping;
  facadeMap.anisotropy = 4;

  // Four shop interiors side by side: cloth, shutter, grocery, eatery.
  const shopMap = createCanvasTexture(1024, 256, (c) => {
    const interior = (x: number) => {
      const glow = c.createLinearGradient(0, 0, 0, 256);
      glow.addColorStop(0, "#ffdf9f");
      glow.addColorStop(1, "#7a4a22");
      c.fillStyle = glow;
      c.fillRect(x, 0, 256, 256);
    };
    const colors = ["#d43d51", "#2a8fa3", "#f0b429", "#7a3f98", "#3f9150", "#e8743b"];
    interior(0);
    for (let i = 0; i < 12; i++) {
      c.fillStyle = colors[i % 6];
      c.fillRect(8 + i * 20, 40, 16, 110 + ((i * 37) % 50));
    }
    c.fillStyle = "#5c3a20";
    c.fillRect(0, 200, 256, 56);
    c.fillStyle = "#8b9296";
    c.fillRect(256, 0, 256, 256);
    c.fillStyle = "#6d7478";
    for (let y = 0; y < 256; y += 14) c.fillRect(256, y, 256, 4);
    interior(512);
    for (let shelf = 0; shelf < 4; shelf++) {
      for (let i = 0; i < 11; i++) {
        c.fillStyle = colors[(i * 5 + shelf) % 6];
        c.fillRect(520 + i * 22, 28 + shelf * 48, 17, 32);
      }
      c.fillStyle = "#4b2f1a";
      c.fillRect(512, 60 + shelf * 48, 256, 6);
    }
    interior(768);
    c.fillStyle = "#4b2f1a";
    c.fillRect(768, 170, 256, 86);
    c.fillStyle = "#c9ccd0";
    for (let i = 0; i < 4; i++) c.fillRect(784 + i * 60, 134, 44, 36);
    c.fillStyle = "#3a2415";
    for (let x = 0; x <= 1024; x += 256) c.fillRect(x - 5, 0, 10, 256);
  });
  shopMap.anisotropy = 4;
  return {
    facade: new MeshLambertMaterial({
      map: facadeMap,
      vertexColors: true,
    }),
    shopfront: new MeshLambertMaterial({
      map: shopMap,
      emissive: 0xffffff,
      emissiveMap: shopMap,
      emissiveIntensity: 0.5,
    }),
  };
}

function addRow(
  ctx: WorldContext,
  materials: BuildingMaterials,
  nextSign: () => SignId,
  { from, to, side, floors, setback = 0, gaps = 0, shops = false }: RowOptions,
): void {
  const { path, random } = ctx;
  const batch = new MeshBatcher();
  let s = from;
  while (s < to - 6) {
    const width = Math.min((2 + Math.floor(random() * 2)) * BAY + 0.8, to - s);
    const depth = 8 + random() * 2;
    const middle = s + width / 2;
    s += width + 0.25;
    if (random() < gaps) continue;
    const offset = path.outerEdge(middle, side) + side * (setback + 0.2 + depth / 2);
    const { x, z, heading } = path.at(middle, offset);
    // Local +Z faces the road.
    const yaw = heading - side * (Math.PI / 2);
    setFrame(batch, x, z, yaw);
    const storeys = floors[0] + Math.floor(random() * (floors[1] - floors[0] + 1));
    addBuilding(ctx, batch, materials, width, depth, storeys, shops ? nextSign() : null);
    ctx.colliders.push({
      x,
      z,
      yaw,
      halfX: width / 2,
      halfZ: depth / 2,
      tall: true,
    });
  }
  batch.build(ctx.root);
}

/** Untextured part that still batches with the facade: samples bare wall. */
function wallPart<T extends BufferGeometry>(geometry: T, color: number): T {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.98);
  return tint(geometry, color);
}

function addBuilding(
  ctx: WorldContext,
  batch: MeshBatcher,
  { facade, shopfront }: BuildingMaterials,
  width: number,
  depth: number,
  storeys: number,
  sign: SignId | null,
): void {
  const { random } = ctx;
  const pick = (list: readonly number[]) => list[Math.floor(random() * list.length)];
  const wall = pick(WALLS);
  const height = storeys * FLOOR + 0.4;

  // BoxGeometry lays out four vertices per face: +X -X +Y -Y +Z -Z.
  const shell = new BoxGeometry(width, height, depth);
  const uv = shell.getAttribute("uv");
  const shiftU = Math.floor(random() * 4) / 4;
  const shiftV = Math.floor(random() * 4) / 4;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 4);
    if (face === 2 || face === 3) {
      uv.setXY(i, 0.02, 0.98);
      continue;
    }
    const bays = Math.max(1, Math.round((face < 2 ? depth : width) / BAY));
    uv.setXY(
      i,
      shiftU + (uv.getX(i) * bays) / 4,
      shiftV + (uv.getY(i) * storeys) / 4,
    );
  }
  batch.add(facade, tint(shell, wall), [0, height / 2, 0]);
  batch.add(
    facade,
    wallPart(new BoxGeometry(width + 0.24, 0.5, depth + 0.24), pick(WALLS)),
    [0, height + 0.1, 0],
  );
  if (random() < 0.7)
    batch.add(
      facade,
      wallPart(new CylinderGeometry(0.65, 0.7, 1.3, 10), 0x1d1f21),
      [(random() - 0.5) * width * 0.5, height + 0.95, -depth * 0.2],
    );

  if (!sign) return;
  const front = depth / 2;
  const shopWidth = width - 0.5;
  const shop = new PlaneGeometry(shopWidth, 2.7);
  const variant = Math.floor(random() * 4) / 4;
  const shopUv = shop.getAttribute("uv");
  for (let i = 0; i < shopUv.count; i++)
    shopUv.setX(i, variant + 0.004 + shopUv.getX(i) * 0.242);
  batch.add(shopfront, shop, [0, 1.38, front + 0.04]);

  // Striped cloth awning, sloping down toward the street.
  const color = pick(AWNINGS);
  const strips = Math.round(shopWidth / 0.8);
  const strip = shopWidth / strips;
  for (let i = 0; i < strips; i++)
    batch.add(
      facade,
      wallPart(new BoxGeometry(strip, 0.06, 1.5), i % 2 ? 0xfff3dc : color),
      [-shopWidth / 2 + strip * (i + 0.5), 2.85, front + 0.68],
      [0.32, 0, 0],
    );
  addSign(ctx, batch, sign, Math.min(width - 0.6, 5.6), [0, 4.15, front + 0.14]);
}

/** Electricity poles with the inevitable sagging cables. */
function buildStreetPoles(ctx: WorldContext, from: number, to: number): void {
  const { path, root } = ctx;
  const spacing = 22;
  const poles: Placement[] = [];
  const wires: number[] = [];
  for (const side of [1, -1] as const) {
    let previous: { x: number; z: number } | null = null;
    for (let s = from + (side === 1 ? 0 : 11); s < to; s += spacing) {
      const { x, z, heading } = path.at(s, side * (path.halfWidth(s) + 0.45));
      poles.push({ x, z, yaw: heading });
      ctx.colliders.push({ x, z, radius: 0.14 });
      if (previous)
        for (const [height, sag] of [[7.1, 0.9], [6.8, 1.3], [6.5, 0.7]])
          for (let i = 0; i < 6; i++)
            for (const t of [i / 6, (i + 1) / 6])
              wires.push(
                previous.x + (x - previous.x) * t,
                height - sag * 4 * t * (1 - t),
                previous.z + (z - previous.z) * t,
              );
      previous = { x, z };
    }
  }
  const model = new MeshBatcher()
    .add(ctx.solid, post(0.11, 7.4, 0x7b766e), [0, 3.7, 0])
    .add(ctx.solid, box(1.3, 0.1, 0.1, 0x4d4a45), [0, 7, 0])
    .add(ctx.solid, box(0.5, 0.7, 0.35, 0x6b7378), [0, 5.2, 0.2])
    .merge();
  addInstances(root, model, ctx.solid, poles);

  const cable = new BufferGeometry();
  cable.setAttribute("position", new Float32BufferAttribute(wires, 3));
  root.add(new LineSegments(cable, new LineBasicMaterial({ color: 0x26211d })));
}

/** Elevated Maha Metro line above the wide stretch. */
function buildViaduct(ctx: WorldContext): void {
  const { root, path } = ctx;
  const concrete = 0xc9c1b4;

  // On the road every pillar stands in the marked median; the uneven spans
  // at either end carry the line clear over the curves.
  const xs: number[] = [];
  for (let x = 22; x <= 142; x += 24) xs.push(x);
  for (let x = 184; x < 520; x += 24) xs.push(x);
  for (let x = -14; x > -260; x -= 24) xs.push(x);
  const pillars = xs.map((x) => ({ x, z: METRO_Z }));
  const pillar = new MeshBatcher()
    .add(ctx.solid, post(0.85, 8.2, concrete, 14), [0, 4.1, 0])
    .add(ctx.solid, post(1.15, 0.7, 0xe9b91f, 14), [0, 0.35, 0])
    .add(ctx.solid, post(1.16, 0.22, 0x1f1d1b, 14), [0, 0.36, 0])
    // Flared pier head under the girder.
    .add(
      ctx.solid,
      tint(new CylinderGeometry(3.1, 1.15, 1.7, 4), concrete),
      [0, 7.7, 0],
      [0, Math.PI / 4, 0],
      [0.62, 1, 1.25],
    )
    .merge();
  addInstances(root, pillar, ctx.solid, pillars);
  for (const { x, z } of pillars) ctx.colliders.push({ x, z, radius: 1.15, tall: true });

  const deck = new MeshBatcher();
  const length = 800;
  const middle = 130;
  deck.add(ctx.solid, box(length, 0.9, 4.6, 0xb8b0a3), [middle, 8.95, METRO_Z]);
  deck.add(ctx.solid, box(length, 0.45, 8.6, concrete), [middle, 9.6, METRO_Z]);
  for (const side of [-1, 1]) {
    const z = METRO_Z + side * 4.2;
    deck.add(ctx.solid, box(length, 1.1, 0.22, 0xd8d1c5), [middle, 10.3, z]);
    deck.add(ctx.solid, box(length, 0.26, 0.26, 0xf07a12), [middle, 10.45, z]);
  }
  // Closes the view at the top of the market street.
  addSign(ctx, deck, "metro", 5.4, [3, 11.2, METRO_Z - 4.45], Math.PI);
  deck.build(root);

  // The low sun throws the real shadow sideways, so ground the viaduct with a
  // soft strip of shade directly below it.
  const from = path.marks.metroStart - 10;
  const to = path.marks.metroEnd;
  const shade = new Mesh(
    path.ribbon(from, to, { offset: 6.5, y: 0.06 }, { offset: -6.5, y: 0.06 }, 6),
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
  const uv = shade.geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, i % 2);
  root.add(shade);
}
