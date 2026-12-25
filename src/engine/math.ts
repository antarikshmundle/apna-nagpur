import { MathUtils } from "three";

export const { clamp, lerp } = MathUtils;

/** Moves `value` toward `target` by at most `maxDelta`. */
export function approach(value: number, target: number, maxDelta: number) {
  return value < target
    ? Math.min(value + maxDelta, target)
    : Math.max(value - maxDelta, target);
}

/**
 * Critically damped spring. Unconditionally stable, so it can run on the
 * variable render delta without exploding after a slow frame.
 */
export class Spring {
  velocity = 0;

  constructor(
    public value: number,
    private readonly smoothTime: number,
  ) {}

  update(target: number, dt: number): number {
    if (dt <= 0) return this.value;
    const omega = 2 / this.smoothTime;
    const x = omega * dt;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = this.value - target;
    const temp = (this.velocity + omega * change) * dt;
    this.velocity = (this.velocity - omega * temp) * decay;
    this.value = target + (change + temp) * decay;
    return this.value;
  }
}
