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
  zone: ZoneName;
  /** Player pose on the map. */
  x: number;
  z: number;
  heading: number;
  target: MissionTarget | null;
  /** Present only while a delivery is running. */
  mission: MissionStatus | null;
}

export interface Point {
  x: number;
  z: number;
}

export interface MissionTarget extends Point {
  kind: "pickup" | "dropoff";
}

export interface MissionStatus {
  timeLeft: number;
  /** Percent of the poha still on the plate. */
  poha: number;
  score: number;
  combo: number;
}

export interface MissionResult {
  /** Null when the poha was delivered. */
  failure: "time" | "spilled" | null;
  seconds: number;
  poha: number;
  score: number;
  best: number;
  isBest: boolean;
}

export type ToastTone = "good" | "bad" | "info";

/** Static data the minimap draws once. */
export interface MapData {
  roads: readonly { points: readonly Point[]; width: number }[];
  junctions: readonly Point[];
  /** Shoreline from north to south; water lies to its west. */
  shore: readonly Point[];
  /** Centre of the stupa. */
  landmark: Point;
  labels: readonly (Point & { text: string })[];
}

/** Vertical-cylinder obstacle on the XZ plane. */
export interface CircleCollider {
  x: number;
  z: number;
  radius: number;
  /** Tall enough to hide the scooter, so cameras must stay clear. */
  tall?: boolean;
}

/** Oriented box obstacle on the XZ plane. */
export interface BoxCollider {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  /** Rotation about Y, same convention as Object3D.rotation.y. */
  yaw: number;
  /** Tall enough to hide the scooter, so the chase camera must stay clear. */
  tall?: boolean;
}

export type Collider = CircleCollider | BoxCollider;

/** Painted hump across the road; bumps the scooter instead of stopping it. */
export interface Speedbreaker extends BoxCollider {
  height: number;
}

export type ZoneName =
  | "ZERO MILE"
  | "SITABULDI MARKET"
  | "FUTALA LAKE"
  | "DEEKSHABHOOMI";
