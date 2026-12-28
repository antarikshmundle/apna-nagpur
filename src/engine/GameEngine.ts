import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  Scene,
  WebGLRenderer,
} from "three";
import { MahaMetro } from "@/entities/MahaMetro";
import { MissionBeacon } from "@/entities/MissionBeacon";
import { Pedestrians } from "@/entities/Pedestrians";
import { SantraCarts } from "@/entities/SantraCarts";
import { Scooter } from "@/entities/Scooter";
import { StrayCows } from "@/entities/StrayCows";
import { TrafficAI } from "@/entities/TrafficAI";
import { TrafficSignals } from "@/entities/TrafficSignals";
import type {
  BoxCollider,
  HudStats,
  InputState,
  MapData,
  MissionResult,
  Speedbreaker,
  ToastTone,
} from "@/types";
import { GoldenHour } from "@/world/GoldenHour";
import { collideScooter, toLocal } from "@/world/collision";
import { NagpurWorld } from "@/world/NagpurWorld";
import { SignageGenerator } from "@/world/SignageGenerator";
import { AdaptiveResolution } from "./AdaptiveResolution";
import type { AudioEngine } from "./AudioEngine";
import { ChaseCamera, type Clearance } from "./ChaseCamera";
import type { InputManager } from "./InputManager";
import { MissionManager } from "./MissionManager";
import { PhotoCamera } from "./PhotoCamera";
import { warmUp } from "./Preloader";

const FIXED_STEP = 1 / 120;
const MAX_FRAME_DELTA = 0.1;
const MAX_PIXEL_RATIO = 1.5;
const HUD_INTERVAL = 0.1;
/** Photo mode runs the city in slow motion. */
const PHOTO_TIME_SCALE = 0.12;
const HANDS_OFF: Readonly<InputState> = {
  throttle: 0,
  brake: 0,
  steer: 0,
  handbrake: false,
};

export interface GameEngineOptions {
  container: HTMLElement;
  input: InputManager;
  audio: AudioEngine;
  onStats: (stats: HudStats) => void;
  onToast: (text: string, tone: ToastTone) => void;
  onMissionEnd: (result: MissionResult) => void;
  onPhotoMode: (active: boolean) => void;
  /** The browser took the GPU away (true) or gave it back (false). */
  onContextLost: (lost: boolean) => void;
}

/**
 * Owns the renderer, the world and the frame loop. React only constructs it,
 * calls prepare(), start() and dispose(), and receives throttled stats.
 * Input and audio are owned (and disposed) by the caller.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly input: InputManager;
  private readonly audio: AudioEngine;
  private readonly onStats: GameEngineOptions["onStats"];
  private readonly onPhotoMode: GameEngineOptions["onPhotoMode"];
  private readonly onContextLost: GameEngineOptions["onContextLost"];

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly chase: ChaseCamera;
  private readonly photo: PhotoCamera;
  private readonly mission: MissionManager;
  private readonly beacon = new MissionBeacon();
  private readonly lighting: GoldenHour;
  private readonly world: NagpurWorld;
  /** Speedbreaker under the scooter, so each crossing bumps once. */
  private activeBreaker: Speedbreaker | null = null;
  private readonly scooter = new Scooter();
  private readonly signals: TrafficSignals;
  private readonly traffic: TrafficAI;
  private readonly cows: StrayCows;
  private readonly carts: SantraCarts;
  private readonly pedestrians: Pedestrians;
  private readonly metro = new MahaMetro();
  /** Cows and carts, which traffic steers around. */
  private readonly obstacles: BoxCollider[];
  private readonly resolution = new AdaptiveResolution(() =>
    this.applySize(),
  );
  /** Undoes the constructor, newest first, however far it got. */
  private readonly cleanups: (() => void)[] = [];

  private lastSize = { width: 0, height: 0, ratio: 0 };
  private playing = false;
  private photoMode = false;
  private frameId = 0;
  /** Changes whenever a warm-up under way has become pointless. */
  private warmUpId = 0;
  private warmingUp: Promise<void> = Promise.resolve();
  private contextLost = false;
  private lastTime = -1;
  private accumulator = 0;
  private statsTime = 0;
  private statsFrames = 0;
  private fps = 60;

  /** Await before constructing: signboards are painted with web fonts. */
  static preload(): Promise<void> {
    return SignageGenerator.loadFonts();
  }

  constructor({
    container,
    input,
    audio,
    onStats,
    onToast,
    onMissionEnd,
    onPhotoMode,
    onContextLost,
  }: GameEngineOptions) {
    this.container = container;
    this.input = input;
    this.audio = audio;
    this.onStats = onStats;
    this.onPhotoMode = onPhotoMode;
    this.onContextLost = onContextLost;

    try {
      this.renderer = new WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
      });
      const { renderer, cleanups } = this;
      cleanups.push(() => {
        this.scene.clear();
        renderer.dispose();
        renderer.forceContextLoss();
        renderer.domElement.remove();
      });
      renderer.toneMapping = ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = PCFShadowMap;
      const canvas = renderer.domElement;
      canvas.style.display = "block";
      container.appendChild(canvas);
      canvas.addEventListener("webglcontextlost", this.handleContextLost);
      canvas.addEventListener("webglcontextrestored", this.handleContextRestored);
      cleanups.push(() => {
        canvas.removeEventListener("webglcontextlost", this.handleContextLost);
        canvas.removeEventListener("webglcontextrestored", this.handleContextRestored);
      });
      const { scooter, metro, beacon } = this;
      for (const part of [scooter, metro, beacon]) cleanups.push(() => part.dispose());

      const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
      this.lighting = new GoldenHour(this.scene, coarsePointer ? 1024 : 2048);
      cleanups.push(() => this.lighting.dispose());
      const world = new NagpurWorld(renderer.capabilities.getMaxAnisotropy());
      this.world = world;
      cleanups.push(() => world.dispose());
      const clearance: Clearance = (x, z, dirX, dirZ, max) =>
        world.clearance(x, z, dirX, dirZ, max);
      const pillarClearance: Clearance = (x, z, dirX, dirZ, distance) =>
        world.pillarClearance(x, z, dirX, dirZ, distance);
      this.chase = new ChaseCamera(clearance, pillarClearance);
      this.photo = new PhotoCamera(
        this.chase.camera,
        canvas,
        clearance,
        pillarClearance,
        (y, z, dirY, dirZ, max) =>
        world.deckClearance(y, z, dirY, dirZ, max),
      );
      cleanups.push(() => this.photo.exit());
      this.mission = new MissionManager({
        pickup: world.pickup,
        dropoff: world.dropoff,
        onToast,
        onEnd: (result) => {
          // Hands off the bars while the result card is up.
          input.setEnabled(false);
          onMissionEnd(result);
        },
      });
      this.signals = new TrafficSignals(world.signalArms);
      cleanups.push(() => this.signals.dispose());
      this.traffic = new TrafficAI(world, this.signals);
      cleanups.push(() => this.traffic.dispose());
      this.cows = new StrayCows(world);
      cleanups.push(() => this.cows.dispose());
      this.carts = new SantraCarts(world);
      cleanups.push(() => this.carts.dispose());
      this.pedestrians = new Pedestrians(world);
      cleanups.push(() => this.pedestrians.dispose());
      this.obstacles = [...this.cows.obstacles, ...this.carts.obstacles];
      this.scene.add(
        world.object,
        this.scooter.object,
        this.signals.object,
        this.traffic.object,
        this.cows.object,
        this.carts.object,
        this.pedestrians.object,
        this.metro.object,
        this.beacon.object,
      );
      this.scooter.spawn(world.spawn.x, world.spawn.z, world.spawn.heading);

      const resizeObserver = new ResizeObserver(this.resize);
      resizeObserver.observe(container);
      // Catches pixel-ratio changes (browser zoom, moving between monitors).
      window.addEventListener("resize", this.resize);
      document.addEventListener("visibilitychange", this.handleVisibility);
      cleanups.push(() => {
        resizeObserver.disconnect();
        window.removeEventListener("resize", this.resize);
        document.removeEventListener("visibilitychange", this.handleVisibility);
      });
      this.resize();
    } catch (error) {
      this.dispose();
      throw error;
    }
  }

  /**
   * Loads everything onto the GPU, then starts drawing. Await it before
   * letting the player in.
   */
  async prepare(): Promise<void> {
    const id = ++this.warmUpId;
    const isCancelled = () => id !== this.warmUpId;
    await this.warmingUp; // An outdated one still has to tidy up.
    if (isCancelled()) return;
    this.update(0);
    this.renderStreetLife(true);
    this.warmingUp = warmUp(
      this.renderer,
      this.scene,
      this.chase.camera,
      isCancelled,
    );
    await this.warmingUp;
    if (isCancelled()) return;
    this.lastTime = -1;
    this.frameId = requestAnimationFrame(this.frame);
  }

  start(): void {
    if (this.playing) return;
    this.playing = true;
    this.input.onHorn = this.honk;
    this.input.onReset = this.resetCarts;
    this.input.onPhoto = (leaveOnly) => {
      if (this.photoMode || !leaveOnly) this.setPhotoMode(!this.photoMode);
    };
    this.input.setEnabled(true);
    this.mission.reset({ hint: true });
  }

  /** Back to the Zero Mile start line for another delivery. */
  playAgain(): void {
    const { x, z, heading } = this.world.spawn;
    this.traffic.makeRoom(x, z);
    this.scooter.spawn(x, z, heading);
    this.chase.snapBehind(heading);
    this.carts.reset();
    this.mission.reset({ hint: true });
    this.input.setEnabled(true);
  }

  /** Closes the result card and keeps riding from here. */
  freeRoam(): void {
    this.mission.reset();
    this.input.setEnabled(true);
  }

  readonly resetCarts = (): void => {
    if (!this.photoMode) this.carts.reset();
  };

  setPhotoMode(active: boolean): void {
    if (!this.playing || active === this.photoMode) return;
    this.photoMode = active;
    // The HUD unmounts, so a held touch button would never report release.
    this.input.reset();
    if (active) this.photo.enter(this.scooter);
    else this.photo.exit();
    this.onPhotoMode(active);
  }

  mapData(): MapData {
    return this.world.mapData();
  }

  dispose(): void {
    this.warmUpId++;
    cancelAnimationFrame(this.frameId);
    this.input.onHorn = null;
    this.input.onReset = null;
    this.input.onPhoto = null;
    this.input.setEnabled(false);
    while (this.cleanups.length > 0) this.cleanups.pop()?.();
  }

  private readonly frame = (time: number): void => {
    this.frameId = requestAnimationFrame(this.frame);
    const elapsed = this.lastTime < 0 ? 0 : (time - this.lastTime) / 1000;
    this.lastTime = time;
    this.update(elapsed);
    this.renderer.render(this.scene, this.chase.camera);
    this.publishStats(elapsed);
  };

  /** Moves the whole game on by one frame. */
  private update(elapsed: number): void {
    // A stalled tab must not turn into one giant physics leap.
    const dt = Math.min(Math.max(elapsed, 0), MAX_FRAME_DELTA);

    const { scooter, mission, photoMode } = this;
    const controls = photoMode ? HANDS_OFF : this.input.state;
    const simDt = photoMode ? dt * PHOTO_TIME_SCALE : dt;

    this.traffic.observe(scooter, this.obstacles);
    this.accumulator += simDt;
    while (this.accumulator >= FIXED_STEP) {
      this.step(controls);
      this.accumulator -= FIXED_STEP;
    }
    const { x, z } = scooter.position;
    scooter.surfaceHeight = this.world.surfaceHeight(x, z);
    this.world.update(dt, this.chase.camera.position);
    this.metro.update(simDt);
    scooter.render(this.accumulator / FIXED_STEP, simDt);
    if (this.cows.update(simDt, scooter) > 0) mission.addStyle("cow");
    this.carts.update(simDt, scooter);
    this.pedestrians.update(simDt);

    // Photo mode stops the delivery clock and hides its beacon.
    if (this.playing && !photoMode) mission.update(simDt, x, z, scooter.speed);
    scooter.carryingPoha = mission.delivering;
    const beaconTarget = this.playing && !photoMode ? mission.target : null;
    this.beacon.update(dt, beaconTarget, x, z);

    if (photoMode) {
      this.photo.update(scooter, dt);
      this.audio.update(0, 0);
    } else if (this.playing) {
      this.resolution.sample(elapsed);
      this.chase.follow(scooter, dt);
      this.audio.update(scooter.speedRatio, controls.throttle);
    } else {
      this.chase.orbit(scooter, dt);
    }
    this.lighting.update(
      this.scooter.object.position,
      this.chase.camera.position,
    );
    this.renderStreetLife();
  }

  /** Needs this frame's camera and sun, to skip what neither can see. */
  private renderStreetLife(everything = false): void {
    const { traffic, pedestrians, accumulator, chase, lighting } = this;
    traffic.render(
      accumulator / FIXED_STEP,
      FIXED_STEP,
      chase.camera,
      lighting,
      everything,
    );
    pedestrians.render(
      accumulator / FIXED_STEP,
      chase.camera,
      lighting,
      everything,
    );
  }

  /** One fixed physics step, reporting what happened to the mission. */
  private step(controls: Readonly<InputState>): void {
    const { scooter, mission } = this;
    scooter.step(FIXED_STEP, controls);
    this.signals.step(FIXED_STEP);
    const { impact, passes } = this.traffic.step(FIXED_STEP, scooter);
    mission.crash("traffic", impact);
    for (let i = 0; i < passes; i++) mission.addStyle("pass");
    mission.crash("cow", this.cows.collide(scooter));
    if (this.carts.collide(scooter)) mission.addStyle("cart");
    this.pedestrians.step(FIXED_STEP, scooter);
    // A bump into someone costs no poha.
    this.pedestrians.collide(scooter);
    // Walls last: whatever shoves the player, they stay on the map.
    mission.crash("wall", collideScooter(scooter, this.world.colliders));
    this.checkSpeedbreakers();
  }

  private readonly honk = (): void => {
    if (this.photoMode) return;
    const { x, z } = this.scooter.position;
    this.audio.horn();
    this.traffic.honk(this.scooter);
    if (this.cows.honk(x, z) > 0) this.audio.moo();
  };

  private checkSpeedbreakers(): void {
    const { scooter, world } = this;
    const { x, z } = scooter.position;
    const breaker =
      world.speedbreakers.find((candidate) => {
        const { halfX, halfZ } = candidate;
        const { x: across, z: along } = toLocal(candidate, x, z);
        return Math.abs(across) < halfX && Math.abs(along) < halfZ;
      }) ?? null;
    // Crawling over is smooth; the faster the crossing, the harder the kick.
    if (breaker && breaker !== this.activeBreaker && scooter.speed > 3) {
      scooter.triggerBump(Math.min(scooter.speed / 11, 1.5));
      this.mission.crossSpeedbreaker(scooter.speed);
    }
    this.activeBreaker = breaker;
  }

  private publishStats(elapsed: number): void {
    this.statsTime += elapsed;
    this.statsFrames++;
    if (this.statsTime < HUD_INTERVAL) return;
    const measured = this.statsFrames / this.statsTime;
    this.fps += (measured - this.fps) * 0.25;
    this.statsTime = 0;
    this.statsFrames = 0;
    const { x, z } = this.scooter.position;
    this.onStats({
      speedKmh: this.scooter.speedKmh,
      fps: this.fps,
      drifting: this.scooter.drift > 0.5,
      zone: this.world.zoneAt(x, z),
      x,
      z,
      heading: this.scooter.heading,
      target: this.mission.target,
      mission: this.mission.status,
    });
  }

  private readonly resize = (): void => {
    const { clientWidth, clientHeight } = this.container;
    const { width, height, ratio } = this.lastSize;
    // The observer and the window both report the same resize.
    if (
      width === clientWidth &&
      height === clientHeight &&
      ratio === window.devicePixelRatio
    )
      return;
    this.lastSize = {
      width: clientWidth,
      height: clientHeight,
      ratio: window.devicePixelRatio,
    };
    this.resolution.reset();
    this.applySize();
  };

  private applySize(): void {
    const width = Math.max(this.container.clientWidth, 1);
    const height = Math.max(this.container.clientHeight, 1);
    const { style } = this.renderer.domElement;
    style.width = `${width}px`;
    style.height = `${height}px`;
    // One call, as setPixelRatio and setSize would each allocate a new buffer.
    // Known limitation: while playing, the browser first waits for all queued
    // GPU frames, which stalls for about 65 ms on integrated graphics.
    this.renderer.setDrawingBufferSize(
      width,
      height,
      Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) *
        this.resolution.scale,
    );
    this.chase.resize(width / height);
  }

  private readonly handleVisibility = (): void => {
    if (document.hidden) {
      this.input.reset();
      this.audio.suspend();
    } else {
      this.lastTime = -1;
      if (!this.contextLost) this.audio.resume();
    }
  };

  /** Freezes the game, delivery clock included, until the GPU is back. */
  private readonly handleContextLost = (): void => {
    this.contextLost = true;
    this.warmUpId++;
    cancelAnimationFrame(this.frameId);
    this.input.reset();
    this.audio.suspend();
    this.onContextLost(true);
  };

  /** three.js has already reset itself; everything needs uploading again. */
  private readonly handleContextRestored = (): void => {
    this.contextLost = false;
    void this.prepare().then(() => {
      if (this.contextLost || this.cleanups.length === 0) return;
      if (!document.hidden) this.audio.resume();
      this.onContextLost(false);
    });
  };
}
