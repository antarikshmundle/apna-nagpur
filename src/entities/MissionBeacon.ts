import {
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { disposeObject3D } from "@/engine/dispose";
import type { MissionTarget } from "@/types";

const HEIGHT = 48;
const RADIUS = 3.6;
/** Saturated against the orange haze, and distinct from each other. */
const COLORS = { pickup: 0xff2d1a, dropoff: 0x00b868 };

/** Tall light column with a pulsing ground ring, visible over rooftops. */
export class MissionBeacon {
  readonly object = new Group();

  private readonly beam: Mesh<CylinderGeometry, MeshBasicMaterial>;
  private readonly core: Mesh<CylinderGeometry, MeshBasicMaterial>;
  private readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly pulse: Mesh<RingGeometry, MeshBasicMaterial>;
  private readonly disc: Mesh<CircleGeometry, MeshBasicMaterial>;
  private time = 0;

  constructor() {
    const fade = createCanvasTexture(4, 128, (c) => {
      const gradient = c.createLinearGradient(0, 128, 0, 0);
      gradient.addColorStop(0, "rgba(255,255,255,0.95)");
      gradient.addColorStop(0.25, "rgba(255,255,255,0.55)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = gradient;
      c.fillRect(0, 0, 4, 128);
    });
    const glow = (map: typeof fade | null) =>
      new MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        // Haze would swallow it at exactly the range where it matters.
        fog: false,
        toneMapped: false,
      });
    const column = (radius: number) =>
      new Mesh(
        new CylinderGeometry(radius, radius, HEIGHT, 24, 1, true).translate(
          0,
          HEIGHT / 2,
          0,
        ),
        glow(fade),
      );
    this.beam = column(1.5);
    this.core = column(0.45);
    const flat = (inner: number, outer: number) =>
      new RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2);
    this.ring = new Mesh(flat(RADIUS - 0.35, RADIUS), glow(null));
    this.pulse = new Mesh(flat(RADIUS - 0.2, RADIUS), glow(null));
    this.disc = new Mesh(
      new CircleGeometry(RADIUS, 48).rotateX(-Math.PI / 2),
      glow(null),
    );
    this.ring.position.y = 0.09;
    this.pulse.position.y = 0.1;
    this.disc.position.y = 0.08;
    this.object.add(this.disc, this.ring, this.pulse, this.beam, this.core);
    this.object.visible = false;
  }

  /** @param x,z Player position; the column thins out as they arrive. */
  update(dt: number, target: MissionTarget | null, x: number, z: number): void {
    this.object.visible = target !== null;
    if (!target) return;
    this.time += dt;
    this.object.position.set(target.x, 0, target.z);
    const distance = Math.hypot(target.x - x, target.z - z);
    const near = Math.min(Math.max((distance - 4) / 22, 0.2), 1);
    const breathe = 0.85 + Math.sin(this.time * 3) * 0.15;
    this.beam.material.opacity = 0.42 * near * breathe;
    this.core.material.opacity = 0.75 * near;
    this.ring.material.opacity = 0.95;
    this.disc.material.opacity = 0.16 + 0.08 * breathe;
    const wave = (this.time * 0.8) % 1;
    this.pulse.scale.setScalar(0.25 + wave * 1.15);
    this.pulse.material.opacity = (1 - wave) * 0.9;
    const color = COLORS[target.kind];
    for (const { material } of [
      this.beam,
      this.core,
      this.ring,
      this.pulse,
      this.disc,
    ])
      material.color.set(color);
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }
}
