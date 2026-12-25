const SCALES = [1, 0.85, 0.72, 0.6];
/** Below SLOW the picture is too heavy; above SMOOTH there may be room to
 * spare. The gap between them is a dead band where nothing changes. */
const SLOW_FPS = 54;
const SMOOTH_FPS = 58;
const WINDOW_SECONDS = 1;
/** Frames per window that may be disregarded as hiccups... */
const MAX_HICCUPS = 3;
/** ...if they took this many times longer than the others. */
const HICCUP_RATIO = 2.5;
/** A gap this long is a stalled tab, so the window means nothing. */
const STALL_SECONDS = 0.5;
/** Consecutive slow windows before giving up sharpness. */
const SLOW_WINDOWS = 3;
/** Windows a step down gets to show an effect; one alone may be bad luck. */
const VERDICT_WINDOWS = 3;
/** Smooth windows before cautiously trying a sharper picture again. */
const FIRST_CLIMB_WINDOWS = 12;
const LONGEST_CLIMB_WINDOWS = 120;
/** A climb that lasts this many windows was right. */
const PROVEN_WINDOWS = 20;
const WARMUP_SECONDS = 2;

/**
 * Trades sharpness for smoothness on weak GPUs, and takes the sharpness back
 * once there is room for it.
 *
 * The browser caps the frame rate at the display's, so spare GPU time cannot
 * be seen, only tried. Every failed climb therefore doubles the wait before
 * the next one, which stops the picture flickering between two sizes.
 */
export class AdaptiveResolution {
  private readonly onChange: () => void;
  private level = 0;
  private warmup = WARMUP_SECONDS;

  private time = 0;
  private frames = 0;
  /** Longest frames of the current window, shortest of them first. */
  private readonly longest: number[] = new Array(MAX_HICCUPS).fill(0);

  private slowWindows = 0;
  private slowFpsTotal = 0;
  private smoothWindows = 0;
  private climbAfter = FIRST_CLIMB_WINDOWS;
  /** Windows since the last climb, until it has proven itself. */
  private climbAge = Infinity;
  /** Frame rate that made it step down, until the step has been judged. */
  private fpsBeforeStep = 0;
  private verdictWindows = 0;

  constructor(onChange: () => void) {
    this.onChange = onChange;
  }

  get scale(): number {
    return SCALES[this.level];
  }

  /** Start over, e.g. because the window size changed. */
  reset(): void {
    this.level = 0;
    this.climbAfter = FIRST_CLIMB_WINDOWS;
    this.climbAge = Infinity;
    this.fpsBeforeStep = 0;
    this.clearStreaks();
    this.clearWindow();
  }

  /** @param elapsed Real seconds since the previous frame. */
  sample(elapsed: number): void {
    if (elapsed <= 0) return;
    if (elapsed > STALL_SECONDS) {
      this.clearWindow();
      return;
    }
    if (this.warmup > 0) {
      this.warmup -= elapsed;
      return;
    }
    this.time += elapsed;
    this.frames++;
    const { longest } = this;
    if (elapsed > longest[0]) {
      longest[0] = elapsed;
      longest.sort(ascending);
    }
    if (this.time < WINDOW_SECONDS || this.frames <= MAX_HICCUPS) return;
    let { time, frames } = this;
    // Longest first, comparing each with the average of all shorter ones.
    for (let i = MAX_HICCUPS - 1; i >= 0; i--) {
      const others = (time - longest[i]) / (frames - 1);
      if (longest[i] < others * HICCUP_RATIO) break;
      time -= longest[i];
      frames--;
    }
    const fps = frames / time;
    this.clearWindow();
    this.judge(fps);
  }

  private judge(fps: number): void {
    if (this.fpsBeforeStep > 0) {
      const helped = fps >= this.fpsBeforeStep * 1.04;
      if (!helped && ++this.verdictWindows < VERDICT_WINDOWS) return;
      this.fpsBeforeStep = 0;
      if (!helped) {
        // Something else is the limit, such as a 30 Hz battery saver.
        this.holdOff();
        this.moveTo(this.level - 1);
        // Do not walk straight back into the same step.
        this.slowWindows = -this.climbAfter;
        return;
      }
    }

    if (this.climbAge < PROVEN_WINDOWS) this.climbAge++;
    else if (this.climbAge === PROVEN_WINDOWS) {
      this.climbAge = Infinity;
      this.climbAfter = FIRST_CLIMB_WINDOWS;
    }

    if (fps < SLOW_FPS) {
      this.smoothWindows = 0;
      this.slowWindows++;
      if (this.slowWindows > 0) this.slowFpsTotal += fps;
      // A recent climb is only a trial, so one slow window ends it.
      const onTrial = this.climbAge <= PROVEN_WINDOWS;
      const patience = onTrial ? 1 : SLOW_WINDOWS;
      if (this.slowWindows < patience || this.level === SCALES.length - 1)
        return;
      if (onTrial) this.holdOff();
      const before = this.slowFpsTotal / this.slowWindows;
      this.moveTo(this.level + 1);
      this.fpsBeforeStep = before;
      this.verdictWindows = 0;
      return;
    }
    // While holding off after a pointless step, keep counting towards zero.
    this.slowWindows = Math.min(this.slowWindows + 1, 0);
    this.slowFpsTotal = 0;
    this.smoothWindows = fps >= SMOOTH_FPS ? this.smoothWindows + 1 : 0;
    if (this.level > 0 && this.smoothWindows >= this.climbAfter) {
      this.moveTo(this.level - 1);
      this.climbAge = 0;
    }
  }

  private holdOff(): void {
    this.climbAfter = Math.min(this.climbAfter * 2, LONGEST_CLIMB_WINDOWS);
    this.climbAge = Infinity;
  }

  private moveTo(level: number): void {
    this.level = level;
    this.clearStreaks();
    this.onChange();
  }

  private clearStreaks(): void {
    this.slowWindows = this.slowFpsTotal = this.smoothWindows = 0;
  }

  private clearWindow(): void {
    this.time = this.frames = 0;
    this.longest.fill(0);
  }
}

function ascending(a: number, b: number): number {
  return a - b;
}
