import {
  ACESFilmicToneMapping,
  PCFShadowMap,
  Scene,
  WebGLRenderer,
} from "three";
import { MahaMetro } from "@/entities/MahaMetro";
import { MissionBeacon } from "@/entities/MissionBeacon";
import { SantraCarts } from "@/entities/SantraCarts";
import { Scooter } from "@/entities/Scooter";
import { StrayCows } from "@/entities/StrayCows";
import { TrafficAI } from "@/entities/TrafficAI";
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
  private readonly onStats: GameEngineOptions["onStats"];
  private readonly onPhotoMode: GameEngineOptions["onPhotoMode"];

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
  private readonly traffic: TrafficAI;
  private readonly cows: StrayCows;
  private readonly carts: SantraCarts;
  private readonly metro = new MahaMetro();
  /** Cows and carts, which traffic steers around. */
  private readonly obstacles: BoxCollider[];
  private readonly resolution = new AdaptiveResolution(() =>
    this.applySize(),
  );
  private readonly resizeObserver: ResizeObserver;

  private lastSize = { width: 0, height: 0, ratio: 0 };
  private playing = false;
  private photoMode = false;
  private frameId = 0;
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
  }: GameEngineOptions) {
    this.container = container;
    this.input = input;
    this.audio = audio;
    this.onStats = onStats;
    this.onPhotoMode = onPhotoMode;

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
    const world = new NagpurWorld(this.renderer.capabilities.getMaxAnisotropy());
    this.world = world;
    const clearance: Clearance = (x, z, dirX, dirZ, max) =>
      world.clearance(x, z, dirX, dirZ, max);
    this.chase = new ChaseCamera(clearance);
    this.photo = new PhotoCamera(this.chase.camera, canvas, clearance);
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
    this.traffic = new TrafficAI(world);
    this.cows = new StrayCows(world);
    this.carts = new SantraCarts(world);
    this.obstacles = [...this.cows.obstacles, ...this.carts.obstacles];
    this.scene.add(
      world.object,
      this.scooter.object,
      this.traffic.object,
      this.cows.object,
      this.carts.object,
      this.metro.object,
      this.beacon.object,
    );
    this.scooter.spawn(world.spawn.x, world.spawn.z, world.spawn.heading);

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
    cancelAnimationFrame(this.frameId);
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.resize);
    document.removeEventListener("visibilitychange", this.handleVisibility);
    this.input.onHorn = null;
    this.input.onReset = null;
    this.input.onPhoto = null;
    this.photo.exit();
    this.input.setEnabled(false);
    this.scooter.dispose();
    this.traffic.dispose();
    this.cows.dispose();
    this.carts.dispose();
    this.metro.dispose();
    this.beacon.dispose();
    this.world.dispose();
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
    const alpha = this.accumulator / FIXED_STEP;
    scooter.render(alpha, simDt);
    this.traffic.render(alpha, FIXED_STEP, this.chase.camera.position);
    if (this.cows.update(simDt, scooter) > 0) mission.addStyle("cow");
    this.carts.update(simDt, scooter);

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
    this.renderer.render(this.scene, this.chase.camera);
    this.publishStats(elapsed);
  };

  /** One fixed physics step, reporting what happened to the mission. */
  private step(controls: Readonly<InputState>): void {
    const { scooter, mission } = this;
    scooter.step(FIXED_STEP, controls);
    const { impact, passes } = this.traffic.step(FIXED_STEP, scooter);
    mission.crash("traffic", impact);
    for (let i = 0; i < passes; i++) mission.addStyle("pass");
    mission.crash("cow", this.cows.collide(scooter));
    if (this.carts.collide(scooter)) mission.addStyle("cart");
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
    this.renderer.setPixelRatio(
      Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO) *
        this.resolution.scale,
    );
    this.renderer.setSize(width, height);
    this.chase.resize(width / height);
  }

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
