import {
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  Vector3,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { disposeObject3D } from "@/engine/dispose";
import type { CircleCollider } from "@/types";

const GROUND_SIZE = 600;
const TILE_SIZE = 8;
const ISLAND_RADIUS = 7;
const UP = new Vector3(0, 1, 0);

interface Placement {
  x: number;
  z: number;
  /** Rotation about Y. */
  yaw?: number;
  scale?: [number, number, number];
  color?: number;
}

/**
 * Phase 1 placeholder world: asphalt grid, the Zero Mile roundabout at the
 * origin and marker blocks. The real city replaces this in later phases.
 */
export class TestGround {
  readonly object = new Group();
  readonly colliders: CircleCollider[] = [];
  /** Riders are kept within +/- this distance on both axes. */
  readonly bounds = GROUND_SIZE / 2 - 20;

  constructor(maxAnisotropy: number) {
    this.addGround(maxAnisotropy);
    this.addRoundabout();
    this.addRoadMarkings();
    this.addMarkers();
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private addGround(maxAnisotropy: number): void {
    const map = createCanvasTexture(512, 512, (ctx) => {
      ctx.fillStyle = "#67625d";
      ctx.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 9000; i++) {
        const shade = 72 + Math.random() * 60;
        ctx.fillStyle = `rgba(${shade + 6},${shade},${shade - 5},0.35)`;
        ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
      }
      // Lines hug the edges so they join up with the neighbouring tile.
      ctx.strokeStyle = "rgba(236,214,180,0.55)";
      ctx.lineWidth = 6;
      ctx.strokeRect(0, 0, 512, 512);
      ctx.strokeStyle = "rgba(236,214,180,0.13)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(256, 0);
      ctx.lineTo(256, 512);
      ctx.moveTo(0, 256);
      ctx.lineTo(512, 256);
      ctx.stroke();
    });
    map.wrapS = map.wrapT = RepeatWrapping;
    map.repeat.setScalar(GROUND_SIZE / TILE_SIZE);
    map.anisotropy = Math.min(maxAnisotropy, 8);

    const ground = new Mesh(
      new PlaneGeometry(GROUND_SIZE, GROUND_SIZE).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ map, roughness: 0.95 }),
    );
    ground.receiveShadow = true;
    this.object.add(ground);
  }

  private addRoundabout(): void {
    const kerbMap = createCanvasTexture(64, 16, (ctx) => {
      ctx.fillStyle = "#e9b91f";
      ctx.fillRect(0, 0, 32, 16);
      ctx.fillStyle = "#1c1b1a";
      ctx.fillRect(32, 0, 32, 16);
    });
    kerbMap.wrapS = RepeatWrapping;
    kerbMap.repeat.x = 22;

    const road = new Mesh(
      new CircleGeometry(16, 64).rotateX(-Math.PI / 2),
      new MeshStandardMaterial({ color: 0x4b4745, roughness: 0.95 }),
    );
    road.position.y = 0.015;

    const kerb = new Mesh(
      new CylinderGeometry(ISLAND_RADIUS, ISLAND_RADIUS, 0.32, 64, 1, true),
      new MeshStandardMaterial({ map: kerbMap, roughness: 0.8 }),
    );
    kerb.position.y = 0.16;

    const lawn = new Mesh(
      new CylinderGeometry(ISLAND_RADIUS - 0.02, ISLAND_RADIUS, 0.3, 64),
      new MeshStandardMaterial({ color: 0x6c7d3a, roughness: 1 }),
    );
    lawn.position.y = 0.16;

    // Stand-in for the Zero Mile Stone: a stepped sandstone pillar.
    const sandstone = new MeshStandardMaterial({ color: 0xc99a66, roughness: 0.9 });
    const plinth = new Mesh(new BoxGeometry(3.4, 0.7, 3.4), sandstone);
    plinth.position.y = 0.65;
    const step = new Mesh(new BoxGeometry(2.3, 0.6, 2.3), sandstone);
    step.position.y = 1.3;
    const pillar = new Mesh(new CylinderGeometry(0.42, 0.62, 5.2, 8), sandstone);
    pillar.position.y = 4.2;
    const cap = new Mesh(new ConeGeometry(0.6, 0.8, 8), sandstone);
    cap.position.y = 7.2;

    const sign = new Mesh(
      new BoxGeometry(3, 1, 0.12),
      new MeshStandardMaterial({
        roughness: 0.6,
        map: createCanvasTexture(768, 256, (ctx) => {
          ctx.fillStyle = "#0d5a3c";
          ctx.fillRect(0, 0, 768, 256);
          ctx.strokeStyle = ctx.fillStyle = "#ffffff";
          ctx.lineWidth = 8;
          ctx.strokeRect(14, 14, 740, 228);
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.font = "bold 88px 'Nirmala UI', 'Noto Sans Devanagari', sans-serif";
          ctx.fillText("झिरो माईल", 384, 86, 700);
          ctx.font = "bold 72px Arial, sans-serif";
          ctx.fillText("ZERO MILE", 384, 184, 700);
        }),
      }),
    );
    // Faces the spawn point on the southern approach.
    sign.position.set(0, 1.15, -5);
    sign.rotation.y = Math.PI;

    for (const mesh of [road, kerb, lawn, plinth, step, pillar, cap, sign]) {
      mesh.receiveShadow = true;
      mesh.castShadow = mesh !== road && mesh !== lawn;
      this.object.add(mesh);
    }
    this.colliders.push({ x: 0, z: 0, radius: ISLAND_RADIUS });
  }

  private addRoadMarkings(): void {
    const dashes: Placement[] = [];
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      dashes.push({
        x: Math.sin(angle) * 11.5,
        z: Math.cos(angle) * 11.5,
        yaw: angle + Math.PI / 2,
        scale: [1, 1, 0.55],
      });
    }
    for (let d = 20; d < GROUND_SIZE / 2 - 20; d += 7) {
      dashes.push({ x: 0, z: d }, { x: 0, z: -d });
      dashes.push(
        { x: d, z: 0, yaw: Math.PI / 2 },
        { x: -d, z: 0, yaw: Math.PI / 2 },
      );
    }
    const paint = new MeshStandardMaterial({ color: 0xf3ead6, roughness: 0.8 });
    const mesh = this.instance(
      new PlaneGeometry(0.2, 3).rotateX(-Math.PI / 2),
      paint,
      dashes,
      0.03,
    );
    mesh.castShadow = false;
  }

  private addMarkers(): void {
    const santra = 0xf07a1a;
    const palette = [santra, 0x2f8f86, 0xe9dcc0, 0xb8434a];

    // Roadside posts at an even 16 m: the main cue for speed.
    const posts: Placement[] = [];
    for (let d = 24; d < 270; d += 16) {
      for (const side of [-7, 7]) {
        for (const sign of [-1, 1]) {
          const color = (d - 24) % 32 === 0 ? santra : 0xf3ead6;
          posts.push({ x: side, z: d * sign, color });
          posts.push({ x: d * sign, z: side, color });
        }
      }
    }
    this.instance(new BoxGeometry(0.35, 1.3, 0.35), undefined, posts, 0.65);
    this.collide(posts, 0.25);

    // Slalom cones in the left lane past the roundabout.
    const cones: Placement[] = [];
    for (let i = 0; i < 9; i++)
      cones.push({ x: 3, z: 36 + i * 11, color: santra });
    this.instance(new ConeGeometry(0.32, 0.9, 12), undefined, cones, 0.45);
    this.collide(cones, 0.3);

    // Chunky blocks in each quadrant to weave and drift around.
    const blocks: Placement[] = [];
    for (let i = 0; i < 48; i++) {
      const angle = i * 2.39996; // Golden angle: even, but not a visible grid.
      const distance = 30 + 190 * Math.sqrt(i / 48);
      const x = Math.sin(angle) * distance;
      const z = Math.cos(angle) * distance;
      if (Math.min(Math.abs(x), Math.abs(z)) < 12) continue; // Keep roads clear.
      const height = 1.5 + ((i * 7) % 5) * 1.3;
      blocks.push({
        x,
        z,
        yaw: angle,
        scale: [2.6, height, 2.6],
        color: palette[i % palette.length],
      });
    }
    this.instance(
      new BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      undefined,
      blocks,
      0,
    );
    this.collide(blocks, 1.55);
  }

  private collide(placements: Placement[], radius: number): void {
    for (const { x, z } of placements) this.colliders.push({ x, z, radius });
  }

  private instance(
    geometry: BoxGeometry | ConeGeometry | PlaneGeometry,
    material = new MeshStandardMaterial({ roughness: 0.8 }),
    placements: Placement[],
    y: number,
  ): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, placements.length);
    const matrix = new Matrix4();
    const rotation = new Quaternion();
    const color = new Color();
    placements.forEach((p, i) => {
      matrix.compose(
        new Vector3(p.x, y, p.z),
        rotation.setFromAxisAngle(UP, p.yaw ?? 0),
        new Vector3(...(p.scale ?? [1, 1, 1])),
      );
      mesh.setMatrixAt(i, matrix);
      if (p.color !== undefined) mesh.setColorAt(i, color.set(p.color));
    });
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.object.add(mesh);
    return mesh;
  }
}
