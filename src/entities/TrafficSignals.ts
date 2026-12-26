import {
  CircleGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import { LAMPS, type SignalArm, type SignalGroup } from "@/world/signals";

type Light = "red" | "amber" | "green";

/** One round of the lights. Both groups are red wherever neither is named. */
const PHASES: readonly { group?: SignalGroup; light?: Light; seconds: number }[] = [
  { group: 0, light: "green", seconds: 12 },
  { group: 0, light: "amber", seconds: 2.5 },
  { seconds: 1.5 },
  { group: 1, light: "green", seconds: 12 },
  { group: 1, light: "amber", seconds: 2.5 },
  { seconds: 1.5 },
];

/** Top to bottom, as on the post. */
const LIGHTS: readonly Light[] = ["red", "amber", "green"];
const LIT: Record<Light, Color> = {
  red: new Color(0xff2114),
  amber: new Color(0xffb300),
  green: new Color(0x17e868),
};
const UNLIT: Record<Light, Color> = {
  red: new Color(0x3a0f0c),
  amber: new Color(0x3a2a0c),
  green: new Color(0x0c3018),
};

/**
 * The clock behind the traffic lights, and their lamps. It runs in the fixed
 * physics step with the traffic; lamps are only touched when one changes.
 */
export class TrafficSignals {
  /** All lamps in one draw call. */
  readonly object: InstancedMesh;

  private phase = 0;
  private elapsed = 0;

  constructor(readonly arms: readonly SignalArm[]) {
    this.object = new InstancedMesh(
      new CircleGeometry(0.135, 12),
      // Tone mapping would bleach the red to orange and the green to white.
      new MeshBasicMaterial({ toneMapped: false }),
      arms.length * LIGHTS.length,
    );
    const matrix = new Matrix4();
    const lamp = new Matrix4();
    arms.forEach(({ post }, i) => {
      matrix.makeRotationY(post.yaw).setPosition(post.x, 0, post.z);
      LAMPS.heights.forEach((height, k) => {
        lamp.makeTranslation(0, height, LAMPS.front).premultiply(matrix);
        this.object.setMatrixAt(i * LIGHTS.length + k, lamp);
      });
    });
    this.object.computeBoundingSphere();
    this.paint();
  }

  light(group: SignalGroup): Light {
    const phase = PHASES[this.phase];
    return phase.group === group && phase.light ? phase.light : "red";
  }

  step(dt: number): void {
    this.elapsed += dt;
    const { seconds } = PHASES[this.phase];
    if (this.elapsed < seconds) return;
    this.elapsed -= seconds;
    this.phase = (this.phase + 1) % PHASES.length;
    this.paint();
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private paint(): void {
    const { object, arms } = this;
    arms.forEach(({ group }, i) => {
      const lit = this.light(group);
      LIGHTS.forEach((light, k) =>
        object.setColorAt(
          i * LIGHTS.length + k,
          (light === lit ? LIT : UNLIT)[light],
        ),
      );
    });
    if (object.instanceColor) object.instanceColor.needsUpdate = true;
  }
}
