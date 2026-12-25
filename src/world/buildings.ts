import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  MeshLambertMaterial,
  PlaneGeometry,
  RepeatWrapping,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { addSign, fits, setFrame, tint, type WorldContext } from "./context";
import type { CityRoad } from "./RoadNetwork";
import type { SignId } from "./SignageGenerator";

const FLOOR = 3.2;
const BAY = 3.2;
const WALLS = [
  0xf2c9a0, 0xe8a79a, 0xa9d0c0, 0xf4dc8c, 0xa8c3e0, 0xf0e6d2, 0xd98d6a, 0xc9b6dc,
];
const AWNINGS = [0xe4572e, 0x1f8a83, 0xf2b01e, 0x2c5fa8, 0xb52b57, 0x4a8f3c];

interface BuildingMaterials {
  facade: MeshLambertMaterial;
  shopfront: MeshLambertMaterial;
}

export interface RowOptions {
  side: 1 | -1;
  floors: readonly [min: number, max: number];
  from?: number;
  to?: number;
  /** Extra distance behind the footpath. */
  setback?: number;
  /** Building depth range in metres. */
  depth?: readonly [min: number, max: number];
  /** Chance of leaving a plot empty. */
  gaps?: number;
  /** Boards for the ground-floor shops, in street order. */
  shops?: readonly SignId[];
}

/** Puts up rows of small city buildings along any road. */
export class BuildingKit {
  private readonly materials = createBuildingMaterials();
  private nextShop = 0;

  constructor(private readonly ctx: WorldContext) {}

  /** Plots that would overlap a road or another building are left out. */
  row(
    road: CityRoad,
    {
      side,
      floors,
      from = 0,
      to = road.length,
      setback = 0,
      depth: [shallow, deep] = [8, 10],
      gaps = 0,
      shops,
    }: RowOptions,
  ): void {
    const { ctx } = this;
    const { random } = ctx;
    let s = from;
    while (s < to - 6) {
      const width = Math.min((2 + Math.floor(random() * 2)) * BAY + 0.8, to - s);
      const depth = shallow + random() * (deep - shallow);
      const middle = s + width / 2;
      const offset =
        road.outerEdge(middle, side) + side * (setback + 0.2 + depth / 2);
      const { x, z, heading } = road.at(middle, offset);
      // Local +Z faces the road.
      const yaw = heading - side * (Math.PI / 2);
      const plot = { x, z, yaw, halfX: width / 2, halfZ: depth / 2, tall: true };
      if (!fits(ctx, plot)) {
        s += 2;
        continue;
      }
      s += width + 0.25;
      if (random() < gaps) continue;
      setFrame(ctx.city, x, z, yaw);
      const storeys =
        floors[0] + Math.floor(random() * (floors[1] - floors[0] + 1));
      const sign = shops ? shops[this.nextShop++ % shops.length] : null;
      addBuilding(ctx, this.materials, width, depth, storeys, sign);
      ctx.city.frame.identity();
      ctx.colliders.push(plot);
    }
  }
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

/** Untextured part that still batches with the facade: samples bare wall. */
function wallPart<T extends BufferGeometry>(geometry: T, color: number): T {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.98);
  return tint(geometry, color);
}

function addBuilding(
  ctx: WorldContext,
  { facade, shopfront }: BuildingMaterials,
  width: number,
  depth: number,
  storeys: number,
  sign: SignId | null,
): void {
  const { random, city } = ctx;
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
  city.add(facade, tint(shell, wall), [0, height / 2, 0]);
  city.add(
    facade,
    wallPart(new BoxGeometry(width + 0.24, 0.5, depth + 0.24), pick(WALLS)),
    [0, height + 0.1, 0],
  );
  if (random() < 0.7)
    city.add(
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
  city.add(shopfront, shop, [0, 1.38, front + 0.04]);

  // Striped cloth awning, sloping down toward the street.
  const color = pick(AWNINGS);
  const strips = Math.round(shopWidth / 0.8);
  const strip = shopWidth / strips;
  for (let i = 0; i < strips; i++)
    city.add(
      facade,
      wallPart(new BoxGeometry(strip, 0.06, 1.5), i % 2 ? 0xfff3dc : color),
      [-shopWidth / 2 + strip * (i + 0.5), 2.85, front + 0.68],
      [0.32, 0, 0],
    );
  addSign(ctx, city, sign, Math.min(width - 0.6, 5.6), [0, 4.15, front + 0.14]);
}
