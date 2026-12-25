const SCALES = [1, 0.85, 0.72, 0.6];
const TARGET_FPS = 55;
const WINDOW_SECONDS = 1.2;
/** Shader compiles and texture uploads make the first moments unfair. */
const WARMUP_SECONDS = 2.5;
/** A longer frame is a hiccup (loading, tab switch), not a slow GPU. */
const HICCUP_SECONDS = 0.2;

/**
 * Trades sharpness for smoothness on weak GPUs. Steps the render scale down
 * while the frame rate is low, and undoes a step that did not help, since the
 * limit is then something else, such as a 30 Hz battery-saver cap.
 */
export class AdaptiveResolution {
  private level = 0;
  private settled = false;
  private fpsBeforeStep = 0;
  private warmup = WARMUP_SECONDS;
  private time = 0;
  private frames = 0;

  constructor(private readonly onChange: () => void) {}

  get scale(): number {
    return SCALES[this.level];
  }

  /** Start over, e.g. because the window size changed. */
  reset(): void {
    this.level = 0;
    this.settled = false;
    this.fpsBeforeStep = 0;
    this.time = this.frames = 0;
  }

  /** @param elapsed Real seconds since the previous frame. */
  sample(elapsed: number): void {
    if (this.settled || elapsed <= 0 || elapsed > HICCUP_SECONDS) return;
    if (this.warmup > 0) {
      this.warmup -= elapsed;
      return;
    }
    this.time += elapsed;
    this.frames++;
    if (this.time < WINDOW_SECONDS) return;
    const fps = this.frames / this.time;
    this.time = this.frames = 0;

    if (this.fpsBeforeStep > 0 && fps < this.fpsBeforeStep * 1.04) {
      this.level--;
      this.settled = true;
      this.onChange();
      return;
    }
    this.fpsBeforeStep = 0;
    if (fps >= TARGET_FPS || this.level === SCALES.length - 1) return;
    this.fpsBeforeStep = fps;
    this.level++;
    this.onChange();
  }
}
