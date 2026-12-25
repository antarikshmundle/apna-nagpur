/** Every discrete control in the game. Keyboard and touch both map onto these. */
export type InputAction =
  | "accelerate"
  | "brake"
  | "left"
  | "right"
  | "handbrake"
  | "horn";

/** Resolved control state, read by the simulation each fixed step. */
export interface InputState {
  throttle: number;
  brake: number;
  /** -1 = full left, +1 = full right. */
  steer: number;
  handbrake: boolean;
}

/** Snapshot pushed to the HUD at ~10 Hz. Never drives React state per frame. */
export interface HudStats {
  speedKmh: number;
  fps: number;
  drifting: boolean;
}

/** Vertical-cylinder obstacle on the XZ plane. */
export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
}
