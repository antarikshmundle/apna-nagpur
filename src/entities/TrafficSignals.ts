import {
  CircleGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
} from "three";
import { disposeObject3D } from "@/engine/dispose";
import type { JunctionId } from "@/world/cityPlan";
import {
  ALL_RED,
  AMBER,
  LAMPS,
  SIGNAL_PLANS,
  type SignalArm,
  type SignalGroup,
  type SignalPlan,
} from "@/world/signals";

type Light = "red" | "amber" | "green";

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

/** The round of lights at one junction, on its own time. */
class SignalClock {
  /** Both groups are red wherever neither is named. */
  private readonly phases: readonly {
    group?: SignalGroup;
    light?: Light;
    seconds: number;
  }[];
  private phase = 0;
  private elapsed = 0;

  constructor({ green, offset }: SignalPlan) {
    this.phases = [
      { group: 0, light: "green", seconds: green[0] },
      { group: 0, light: "amber", seconds: AMBER },
      { seconds: ALL_RED },
      { group: 1, light: "green", seconds: green[1] },
      { group: 1, light: "amber", seconds: AMBER },
      { seconds: ALL_RED },
    ];
    this.step(offset);
  }

  light(group: SignalGroup): Light {
    const phase = this.phases[this.phase];
    return phase.group === group && phase.light ? phase.light : "red";
  }

  /** Returns whether the lights changed. */
  step(dt: number): boolean {
    this.elapsed += dt;
    const before = this.phase;
    while (this.elapsed >= this.phases[this.phase].seconds) {
      this.elapsed -= this.phases[this.phase].seconds;
      this.phase = (this.phase + 1) % this.phases.length;
    }
    return this.phase !== before;
  }
}

/**
 * The clocks behind the traffic lights, and their lamps. They run in the fixed
 * physics step with the traffic; lamps are only touched when one changes.
 */
export class TrafficSignals {
  /** All lamps in one draw call. */
  readonly object: InstancedMesh;

  private readonly clocks: ReadonlyMap<JunctionId, SignalClock> = new Map(
    SIGNAL_PLANS.map((plan) => [plan.junction, new SignalClock(plan)]),
  );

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

  light({ junction, group }: SignalArm): Light {
    return this.clocks.get(junction)?.light(group) ?? "red";
  }

  step(dt: number): void {
    let changed = false;
    for (const clock of this.clocks.values())
      if (clock.step(dt)) changed = true;
    if (changed) this.paint();
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private paint(): void {
    const { object, arms } = this;
    arms.forEach((arm, i) => {
      const lit = this.light(arm);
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
