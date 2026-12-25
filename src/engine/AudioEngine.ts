const MASTER_VOLUME = 0.85;
const HORN_LEVEL = 0.6;
const BEEP_LENGTH = 0.12;
const BEEP_GAP = 0.07;

/** Nodes of the always-running engine hum that need per-frame control. */
interface Hum {
  body: OscillatorNode;
  overtone: OscillatorNode;
  sub: OscillatorNode;
  putter: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

/** Fully procedural sound: no audio files, nothing to 404. */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hum: Hum | null = null;
  private hornBusyUntil = 0;
  private mooBusyUntil = 0;
  private muted = false;

  /** Must be called synchronously inside a user gesture (the PLAY click). */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext();
      } catch {
        return; // No audio device or support: the game stays playable, silent.
      }
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.connect(this.ctx.destination);
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_VOLUME;
      this.master.connect(limiter);
      this.hum = this.createHum(this.ctx, this.master);
    }
    this.resume();
    // Browsers may refuse or later interrupt audio (calls, autoplay rules);
    // any further tap or key press brings it back.
    window.addEventListener("pointerdown", this.resume);
    window.addEventListener("keydown", this.resume);
  }

  /** @param speedRatio 0..1 of top speed. @param throttle 0..1. */
  update(speedRatio: number, throttle: number): void {
    const { ctx, hum } = this;
    if (!ctx || !hum || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const speed = Math.min(Math.max(speedRatio, 0), 1);
    const pitch = 58 + 112 * Math.pow(speed, 0.8) + 10 * throttle;
    hum.body.frequency.setTargetAtTime(pitch, now, 0.08);
    hum.overtone.frequency.setTargetAtTime(pitch * 5, now, 0.08);
    hum.sub.frequency.setTargetAtTime(pitch / 2, now, 0.08);
    hum.putter.frequency.setTargetAtTime(11 + 26 * speed, now, 0.1);
    hum.filter.frequency.setTargetAtTime(
      950 + 1000 * speed + 350 * throttle,
      now,
      0.1,
    );
    hum.gain.gain.setTargetAtTime(
      0.24 + 0.09 * speed + 0.07 * throttle,
      now,
      0.1,
    );
  }

  /** The classic "peep-peep". */
  horn(): void {
    const { ctx, master } = this;
    if (!ctx || !master || ctx.state !== "running") return;
    if (ctx.currentTime < this.hornBusyUntil) return;
    const start = ctx.currentTime + 0.005;
    this.beep(ctx, master, start);
    this.beep(ctx, master, start + BEEP_LENGTH + BEEP_GAP);
    this.hornBusyUntil = start + 2 * BEEP_LENGTH + BEEP_GAP;
  }

  /** An unimpressed cow: neck bell, then a low two-formant moo. */
  moo(): void {
    const { ctx, master } = this;
    if (!ctx || !master || ctx.state !== "running") return;
    if (ctx.currentTime < this.mooBusyUntil) return;
    // Waits for the horn to finish, so the reply is not buried under it.
    const at = ctx.currentTime + 0.45;
    const end = at + 1.25;
    this.mooBusyUntil = end + 1.5;

    for (const [delay, partial] of [[0, 1870], [0.02, 2790], [0.22, 1870]]) {
      const bell = ctx.createOscillator();
      const ring = ctx.createGain();
      bell.frequency.value = partial;
      ring.gain.setValueAtTime(0.09, at + delay);
      ring.gain.exponentialRampToValueAtTime(0.0005, at + delay + 0.4);
      bell.connect(ring).connect(master);
      bell.start(at + delay);
      bell.stop(at + delay + 0.42);
      bell.onended = () => ring.disconnect();
    }

    const voice = ctx.createOscillator();
    voice.type = "sawtooth";
    voice.frequency.setValueAtTime(118, at);
    voice.frequency.linearRampToValueAtTime(162, at + 0.35);
    voice.frequency.linearRampToValueAtTime(104, end);
    const breath = ctx.createGain();
    breath.gain.setValueAtTime(0, at);
    breath.gain.linearRampToValueAtTime(0.5, at + 0.22);
    breath.gain.setValueAtTime(0.5, at + 0.8);
    breath.gain.linearRampToValueAtTime(0, end);
    breath.connect(master);
    const formants = [330, 820].map((frequency) => {
      const formant = ctx.createBiquadFilter();
      formant.type = "bandpass";
      formant.frequency.value = frequency;
      formant.Q.value = 3;
      voice.connect(formant).connect(breath);
      return formant;
    });
    voice.start(at);
    voice.stop(end + 0.02);
    voice.onended = () => {
      formants.forEach((formant) => formant.disconnect());
      breath.disconnect();
    };
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(
        muted ? 0 : MASTER_VOLUME,
        this.ctx.currentTime,
        0.02,
      );
    }
  }

  suspend(): void {
    if (this.ctx?.state === "running") void this.ctx.suspend().catch(() => {});
  }

  readonly resume = (): void => {
    if (this.ctx && this.ctx.state !== "running" && this.ctx.state !== "closed")
      void this.ctx.resume().catch(() => {});
  };

  dispose(): void {
    window.removeEventListener("pointerdown", this.resume);
    window.removeEventListener("keydown", this.resume);
    if (this.ctx && this.ctx.state !== "closed")
      void this.ctx.close().catch(() => {});
    this.ctx = null;
    this.master = null;
    this.hum = null;
  }

  private createHum(ctx: AudioContext, output: AudioNode): Hum {
    const body = ctx.createOscillator();
    body.type = "sawtooth";
    body.frequency.value = 58;
    const sub = ctx.createOscillator();
    sub.type = "triangle";
    sub.frequency.value = 29;

    // Mid-range rasp that laptop and phone speakers can actually reproduce.
    const overtone = ctx.createOscillator();
    overtone.type = "sawtooth";
    overtone.frequency.value = 58 * 5;
    const overtoneLevel = ctx.createGain();
    overtoneLevel.gain.value = 0.38;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 950;
    filter.Q.value = 1.2;

    // Amplitude wobble gives the single-cylinder "putt-putt" at idle.
    const tremolo = ctx.createGain();
    tremolo.gain.value = 0.75;
    const putter = ctx.createOscillator();
    putter.frequency.value = 11;
    const putterDepth = ctx.createGain();
    putterDepth.gain.value = 0.25;
    putter.connect(putterDepth).connect(tremolo.gain);

    const gain = ctx.createGain();
    gain.gain.value = 0;

    body.connect(filter);
    overtone.connect(overtoneLevel).connect(filter);
    // Small speakers cannot play the sub; let the harmonics carry the sound.
    const subLevel = ctx.createGain();
    subLevel.gain.value = 0.35;
    sub.connect(subLevel).connect(filter);
    filter.connect(tremolo).connect(gain).connect(output);
    body.start();
    overtone.start();
    sub.start();
    putter.start();
    return { body, overtone, sub, putter, filter, gain };
  }

  private beep(ctx: AudioContext, output: AudioNode, at: number): void {
    const end = at + BEEP_LENGTH;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(HORN_LEVEL, at + 0.008);
    envelope.gain.setValueAtTime(HORN_LEVEL, end - 0.02);
    envelope.gain.linearRampToValueAtTime(0, end);

    // Nasal resonance of a small metal diaphragm horn.
    const nasal = ctx.createBiquadFilter();
    nasal.type = "bandpass";
    nasal.frequency.value = 1700;
    nasal.Q.value = 0.8;
    nasal.connect(envelope).connect(output);

    const voices = [415, 523].map((frequency) => {
      const osc = ctx.createOscillator();
      osc.type = "square";
      osc.frequency.value = frequency;
      osc.connect(nasal);
      osc.start(at);
      osc.stop(end + 0.01);
      return osc;
    });
    voices[voices.length - 1].onended = () => {
      voices.forEach((osc) => osc.disconnect());
      nasal.disconnect();
      envelope.disconnect();
    };
  }
}
