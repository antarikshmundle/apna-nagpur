const MASTER_VOLUME = 0.7;
const BEEP_LENGTH = 0.12;
const BEEP_GAP = 0.07;

/** Nodes of the always-running engine hum that need per-frame control. */
interface Hum {
  body: OscillatorNode;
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
  }

  /** @param speedRatio 0..1 of top speed. @param throttle 0..1. */
  update(speedRatio: number, throttle: number): void {
    const { ctx, hum } = this;
    if (!ctx || !hum || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const speed = Math.min(Math.max(speedRatio, 0), 1);
    const pitch = 46 + 92 * Math.pow(speed, 0.8) + 9 * throttle;
    hum.body.frequency.setTargetAtTime(pitch, now, 0.08);
    hum.sub.frequency.setTargetAtTime(pitch / 2, now, 0.08);
    hum.putter.frequency.setTargetAtTime(11 + 26 * speed, now, 0.1);
    hum.filter.frequency.setTargetAtTime(
      260 + 620 * speed + 200 * throttle,
      now,
      0.1,
    );
    hum.gain.gain.setTargetAtTime(
      0.07 + 0.05 * speed + 0.04 * throttle,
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

  resume(): void {
    if (this.ctx && this.ctx.state !== "running" && this.ctx.state !== "closed")
      void this.ctx.resume().catch(() => {});
  }

  dispose(): void {
    if (this.ctx && this.ctx.state !== "closed")
      void this.ctx.close().catch(() => {});
    this.ctx = null;
    this.master = null;
    this.hum = null;
  }

  private createHum(ctx: AudioContext, output: AudioNode): Hum {
    const body = ctx.createOscillator();
    body.type = "sawtooth";
    body.frequency.value = 46;
    const sub = ctx.createOscillator();
    sub.type = "triangle";
    sub.frequency.value = 23;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 260;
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
    sub.connect(filter);
    filter.connect(tremolo).connect(gain).connect(output);
    body.start();
    sub.start();
    putter.start();
    return { body, sub, putter, filter, gain };
  }

  private beep(ctx: AudioContext, output: AudioNode, at: number): void {
    const end = at + BEEP_LENGTH;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(0.32, at + 0.008);
    envelope.gain.setValueAtTime(0.32, end - 0.02);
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
