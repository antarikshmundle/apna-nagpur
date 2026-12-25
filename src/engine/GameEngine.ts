import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  Scene,
  WebGLRenderer,
} from "three";
import { Scooter } from "@/entities/Scooter";
import type { HudStats } from "@/types";
import { GoldenHour } from "@/world/GoldenHour";
import { TestGround } from "@/world/TestGround";
import type { AudioEngine } from "./AudioEngine";
import { ChaseCamera } from "./ChaseCamera";
import type { InputManager } from "./InputManager";

const FIXED_STEP = 1 / 120;
const MAX_FRAME_DELTA = 0.1;
const MAX_PIXEL_RATIO = 1.5;
const HUD_INTERVAL = 0.1;

export interface GameEngineOptions {
  container: HTMLElement;
  input: InputManager;
  audio: AudioEngine;
  onStats: (stats: HudStats) => void;
}

/**
 * Owns the renderer, the world and the frame loop. React only constructs it,
 * calls start() and dispose(), and receives throttled stats.
 * Input and audio are owned (and disposed) by the caller.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly onStats: (stats: HudStats) => void;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly chase = new ChaseCamera();
  private readonly lighting: GoldenHour;
  private readonly ground: TestGround;
  private readonly scooter = new Scooter();
  private readonly resizeObserver: ResizeObserver;

  private playing = false;
  private frameId = 0;
  private lastTime = -1;
  private accumulator = 0;
  private statsTime = 0;
  private statsFrames = 0;
  private fps = 60;

  constructor({ container, input, audio, onStats }: GameEngineOptions) {
    this.container = container;
    this.input = input;
    this.audio = audio;
    this.onStats = onStats;

    this.renderer = new WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    const canvas = this.renderer.domElement;
    canvas.style.display = "block";
    container.appendChild(canvas);

    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    this.lighting = new GoldenHour(this.scene, coarsePointer ? 1024 : 2048);
    this.ground = new TestGround(this.renderer.capabilities.getMaxAnisotropy());
    this.scene.add(this.ground.object, this.scooter.object);

    // Left-hand traffic: wait in the left lane, facing the Zero Mile.
    this.scooter.spawn(2.6, -26, 0);

    this.resizeObserver = new ResizeObserver(this.resize);
    this.resizeObserver.observe(container);
    // Catches pixel-ratio changes (browser zoom, moving between monitors).
    window.addEventListener("resize", this.resize);
    document.addEventListener("visibilitychange", this.handleVisibility);
    this.resize();
    this.frameId = requestAnimationFrame(this.frame);
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    this.input.onHorn = () => this.audio.horn();
    this.input.setEnabled(true);
  }

  dispose(): void {
    cancelAnimationFrame(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.handleVisibility);
    this.input.onHorn = null;
    this.input.setEnabled(false);
    this.scooter.dispose();
    this.ground.dispose();
    this.lighting.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  private readonly frame = (time: number): void => {
    this.frameId = requestAnimationFrame(this.frame);
    const elapsed = this.lastTime < 0 ? 0 : (time - this.lastTime) / 1000;
    this.lastTime = time;
    // A stalled tab must not turn into one giant physics leap.
    const dt = Math.min(Math.max(elapsed, 0), MAX_FRAME_DELTA);

    this.accumulator += dt;
    while (this.accumulator >= FIXED_STEP) {
      this.scooter.step(FIXED_STEP, this.input.state);
      this.resolveCollisions();
      this.accumulator -= FIXED_STEP;
    }
    this.scooter.render(this.accumulator / FIXED_STEP, dt);

    if (this.playing) {
      this.chase.follow(this.scooter, dt);
      this.audio.update(this.scooter.speedRatio, this.input.state.throttle);
    } else {
      this.chase.orbit(this.scooter, dt);
    }
    this.lighting.update(
      this.scooter.object.position,
      this.chase.camera.position,
    );
    this.renderer.render(this.scene, this.chase.camera);
    this.publishStats(elapsed);
  };

  private resolveCollisions(): void {
    const { scooter, ground } = this;
    const { position } = scooter;
    for (const { x, z, radius } of ground.colliders) {
      const dx = position.x - x;
      const dz = position.z - z;
      const reach = radius + scooter.radius;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq >= reach * reach || distanceSq === 0) continue;
      const distance = Math.sqrt(distanceSq);
      scooter.resolveContact(
        dx / distance,
        dz / distance,
        reach - distance,
      );
    }
    const { bounds } = ground;
    const overX = Math.abs(position.x) - bounds;
    if (overX > 0) scooter.resolveContact(-Math.sign(position.x), 0, overX);
    const overZ = Math.abs(position.z) - bounds;
    if (overZ > 0) scooter.resolveContact(0, -Math.sign(position.z), overZ);
  }

  private publishStats(elapsed: number): void {
    this.statsTime += elapsed;
    this.statsFrames++;
    if (this.statsTime < HUD_INTERVAL) return;
    const measured = this.statsFrames / this.statsTime;
    this.fps += (measured - this.fps) * 0.25;
    this.statsTime = 0;
    this.statsFrames = 0;
    this.onStats({
      speedKmh: this.scooter.speedKmh,
      fps: this.fps,
      drifting: this.scooter.drift > 0.5,
    });
  }

  private readonly resize = (): void => {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
    );
    this.renderer.setSize(width, height);
    this.chase.resize(width / height);
  };

  private readonly handleVisibility = (): void => {
    if (document.hidden) {
      this.input.reset();
      this.audio.suspend();
    } else {
      this.lastTime = -1;
      this.audio.resume();
    }
  };
}
