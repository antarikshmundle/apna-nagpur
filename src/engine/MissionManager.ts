import type {
  MissionResult,
  MissionStatus,
  MissionTarget,
  Point,
  ToastTone,
} from "@/types";

const DELIVERY_SECONDS = 90;
const ZONE_RADIUS = 3.6;
/** Softer knocks than this (m/s) do not spill anything. */
const SPILL_IMPACT = 3;
/** Speedbreakers are free below about 32 km/h. */
const BREAKER_SPEED = 9;
/** One accident is one spill, however many physics steps it lasts. */
const SPILL_COOLDOWN = 1;
const COMBO_SECONDS = 14;
const MAX_COMBO = 5;
const SMOOTH_SECONDS = 9;
const SMOOTH_SPEED = 6;
const HINT_DELAY = 1.2;
const STORAGE_KEY = "apna-nagpur:best-score";

export type CrashKind = "traffic" | "cow" | "wall";
export type StyleKind = "cow" | "pass" | "cart" | "smooth";

const CRASH_LINES: Record<CrashKind, readonly string[]> = {
  traffic: ["Arre, dekh ke bhau!", "Auto ko thok diya!"],
  cow: ["Gaay hai, bhau!", "Sorry, Gau Mata!"],
  wall: ["Rasta udhar hai!", "Arre, sambhal ke!"],
};

const STYLE: Record<StyleKind, { points: number; line: string }> = {
  cow: { points: 100, line: "Gaay ne rasta diya!" },
  pass: { points: 60, line: "Side please! Clean overtake" },
  cart: { points: 150, line: "Santra smash!" },
  smooth: { points: 50, line: "Ekdum makkhan riding!" },
};

interface MissionManagerOptions {
  pickup: Point;
  dropoff: Point;
  onToast: (text: string, tone: ToastTone) => void;
  onEnd: (result: MissionResult) => void;
}

/**
 * The Tarri Poha delivery: ride into the pickup beacon, reach the lake within
 * the time limit, and keep the poha on the plate. Pure game rules, with no
 * knowledge of rendering or React.
 */
export class MissionManager {
  private readonly options: MissionManagerOptions;
  private phase: "idle" | "delivering" | "ended" = "idle";
  private timeLeft = DELIVERY_SECONDS;
  private poha = 100;
  private style = 0;
  private combo = 0;
  private comboTime = 0;
  private spillCooldown = 0;
  private smoothTime = 0;
  private hintIn = 0;
  /** After a delivery the player must leave the pickup before it re-arms. */
  private armed = true;

  constructor(options: MissionManagerOptions) {
    this.options = options;
  }

  get delivering(): boolean {
    return this.phase === "delivering";
  }

  /** Where to ride next; null once the result card is up. */
  get target(): MissionTarget | null {
    const { pickup, dropoff } = this.options;
    if (this.phase === "idle") return { ...pickup, kind: "pickup" };
    if (this.phase === "delivering") return { ...dropoff, kind: "dropoff" };
    return null;
  }

  /** Null outside a delivery, which is what keeps free roam uncluttered. */
  get status(): MissionStatus | null {
    if (this.phase !== "delivering") return null;
    return {
      timeLeft: this.timeLeft,
      poha: this.poha,
      score: this.style,
      combo: Math.max(this.combo, 1),
    };
  }

  /** Back to free roam, with a new order waiting at the pickup. */
  reset({ hint = false } = {}): void {
    this.phase = "idle";
    this.armed = false;
    this.hintIn = hint ? HINT_DELAY : 0;
  }

  update(dt: number, x: number, z: number, speed: number): void {
    if (this.phase === "ended") return;
    if (this.phase === "idle") {
      if (this.hintIn > 0) {
        this.hintIn -= dt;
        if (this.hintIn <= 0)
          this.toast("Tarri poha order! Ride into the red beacon", "info");
      }
      const inside = isInside(this.options.pickup, x, z);
      if (!inside) this.armed = true;
      else if (this.armed) this.begin();
      return;
    }

    this.timeLeft = Math.max(this.timeLeft - dt, 0);
    this.spillCooldown -= dt;
    this.comboTime -= dt;
    if (this.comboTime <= 0) this.combo = 0;
    if (speed > SMOOTH_SPEED) this.smoothTime += dt;
    if (this.smoothTime >= SMOOTH_SECONDS) {
      this.smoothTime = 0;
      this.addStyle("smooth");
    }

    if (isInside(this.options.dropoff, x, z)) this.end(null);
    else if (this.timeLeft === 0) this.end("time");
  }

  /** @param impact Closing speed of the hit, in m/s. */
  crash(kind: CrashKind, impact: number): void {
    if (impact < SPILL_IMPACT) return;
    const lines = CRASH_LINES[kind];
    this.spill(
      Math.min(4 + impact * 0.9, 20),
      lines[Math.floor(Math.random() * lines.length)],
    );
  }

  crossSpeedbreaker(speed: number): void {
    if (speed > BREAKER_SPEED)
      this.spill(Math.min(3 + (speed - BREAKER_SPEED) * 1.2, 15), "Thoda slow bhau!");
  }

  addStyle(kind: StyleKind): void {
    if (this.phase !== "delivering") return;
    this.combo = Math.min(this.combo + 1, MAX_COMBO);
    this.comboTime = COMBO_SECONDS;
    const { points, line } = STYLE[kind];
    const earned = points * this.combo;
    this.style += earned;
    const suffix = this.combo > 1 ? ` (x${this.combo})` : "";
    this.toast(`${line} +${earned}${suffix}`, "good");
  }

  private begin(): void {
    this.phase = "delivering";
    this.timeLeft = DELIVERY_SECONDS;
    this.poha = 100;
    this.style = 0;
    this.combo = 0;
    this.smoothTime = 0;
    this.spillCooldown = 0;
    this.toast("Garam poha loaded! Deliver to Futala Lake", "info");
  }

  private spill(amount: number, line: string): void {
    if (this.phase !== "delivering" || this.spillCooldown > 0) return;
    const lost = Math.min(Math.round(amount), this.poha);
    this.poha -= lost;
    this.spillCooldown = SPILL_COOLDOWN;
    this.combo = 0;
    this.smoothTime = 0;
    this.toast(`${line} -${lost}%`, "bad");
    if (this.poha <= 0) this.end("spilled");
  }

  private end(failure: MissionResult["failure"]): void {
    this.phase = "ended";
    const delivered = failure === null;
    const score =
      this.style +
      (delivered ? Math.round(this.timeLeft * 10) + this.poha * 10 : 0);
    const previous = readBest();
    // Only a finished delivery can set the record.
    const isBest = delivered && score > previous;
    if (isBest) writeBest(score);
    this.options.onEnd({
      failure,
      seconds: DELIVERY_SECONDS - this.timeLeft,
      poha: this.poha,
      score,
      best: isBest ? score : previous,
      isBest,
    });
  }

  private toast(text: string, tone: ToastTone): void {
    this.options.onToast(text, tone);
  }
}

function isInside(zone: Point, x: number, z: number): boolean {
  return Math.hypot(zone.x - x, zone.z - z) < ZONE_RADIUS;
}

// Storage throws in some private modes; the game must not care.
function readBest(): number {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(stored) && stored > 0 ? stored : 0;
  } catch {
    return 0;
  }
}

function writeBest(score: number): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(score));
  } catch {
    // The record simply lasts for this visit's card only.
  }
}
