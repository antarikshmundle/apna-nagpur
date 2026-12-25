import type { InputAction, InputState } from "@/types";

const KEY_MAP: Readonly<Record<string, InputAction>> = {
  KeyW: "accelerate",
  ArrowUp: "accelerate",
  KeyS: "brake",
  ArrowDown: "brake",
  KeyA: "left",
  ArrowLeft: "left",
  KeyD: "right",
  ArrowRight: "right",
  ShiftLeft: "handbrake",
  ShiftRight: "handbrake",
  Space: "horn",
  KeyH: "horn",
};

/**
 * Merges keyboard and touch into one input state. Held keys and held touch
 * actions are tracked separately, so releasing one never cancels the other.
 */
export class InputManager {
  readonly state: InputState = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
  };

  /** Fired once per horn press (key repeat is ignored). */
  onHorn: (() => void) | null = null;

  /** Fired on R: put the scattered santra carts back. */
  onReset: (() => void) | null = null;

  /** Fired on P (or Escape, to leave): toggle photo mode. */
  onPhoto: ((leaveOnly: boolean) => void) | null = null;

  private readonly keys = new Set<string>();
  private readonly touches = new Set<InputAction>();
  private enabled = false;

  constructor() {
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.reset);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.reset();
  }

  /** Touch API: press or release an action from an on-screen button. */
  setTouch(action: InputAction, pressed: boolean): void {
    if (!this.enabled) return;
    if (pressed) {
      if (action === "horn" && !this.isActive("horn")) this.onHorn?.();
      this.touches.add(action);
    } else {
      this.touches.delete(action);
    }
    this.refresh();
  }

  readonly reset = (): void => {
    this.keys.clear();
    this.touches.clear();
    this.refresh();
  };

  dispose(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.reset);
    this.onHorn = null;
    this.onReset = null;
    this.onPhoto = null;
    this.reset();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    // Leave browser shortcuts (Ctrl+W, Cmd+R...) alone.
    if (!this.enabled || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!event.repeat) {
      if (event.code === "KeyR") this.onReset?.();
      if (event.code === "KeyP") this.onPhoto?.(false);
      if (event.code === "Escape") this.onPhoto?.(true);
    }
    const action = KEY_MAP[event.code];
    if (!action) return;
    event.preventDefault();
    if (event.repeat) return;
    if (action === "horn" && !this.isActive("horn")) this.onHorn?.();
    this.keys.add(event.code);
    this.refresh();
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (this.keys.delete(event.code)) this.refresh();
  };

  private isActive(action: InputAction): boolean {
    if (this.touches.has(action)) return true;
    for (const code of this.keys) if (KEY_MAP[code] === action) return true;
    return false;
  }

  private refresh(): void {
    const { state } = this;
    state.throttle = this.isActive("accelerate") ? 1 : 0;
    state.brake = this.isActive("brake") ? 1 : 0;
    state.steer =
      (this.isActive("right") ? 1 : 0) - (this.isActive("left") ? 1 : 0);
    state.handbrake = this.isActive("handbrake");
  }
}
