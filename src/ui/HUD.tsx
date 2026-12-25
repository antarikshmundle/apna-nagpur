import { Camera, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  type ReactNode,
  type Ref,
} from "react";
import type { HudStats, InputAction, MapData, ToastTone } from "@/types";
import { Minimap, type MinimapHandle } from "./Minimap";
import { MissionPanel, type MissionPanelHandle } from "./MissionPanel";
import { TouchControls } from "./TouchControls";

export interface HudHandle {
  update(stats: HudStats): void;
  toast(text: string, tone: ToastTone): void;
}

interface HudProps {
  ref: Ref<HudHandle>;
  map: MapData;
  muted: boolean;
  onToggleMute: () => void;
  onPhotoMode: () => void;
  onResetCarts: () => void;
  onTouch: (action: InputAction, pressed: boolean) => void;
}

const ZONE_FADE_MS = 200;
/** Updates a new zone must last, so riding along a border never flickers. */
const ZONE_SETTLE = 4;
const TOAST_MS = 2200;
const TOAST_COLORS: Record<ToastTone, [background: string, text: string]> = {
  good: ["#1fd488", "#14110f"],
  bad: ["#d92b1a", "#ffffff"],
  info: ["#ffffff", "#14110f"],
};

const CONTROLS = [
  ["W A S D / Arrows", "Ride"],
  ["Shift", "Drift"],
  ["Space / H", "Horn"],
  ["R", "Reset carts"],
  ["P", "Photo"],
] as const;

export function HUD({
  ref,
  map,
  muted,
  onToggleMute,
  onPhotoMode,
  onResetCarts,
  onTouch,
}: HudProps) {
  const speedRef = useRef<HTMLSpanElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const toastRef = useRef<HTMLParagraphElement>(null);
  const minimapRef = useRef<MinimapHandle>(null);
  const missionRef = useRef<MissionPanelHandle>(null);
  const zoneRef = useRef<HTMLParagraphElement>(null);
  const zoneName = useRef<string | null>(null);
  const zoneAge = useRef(0);
  const zoneTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(zoneTimer.current), []);

  // Live numbers go straight to the DOM, so stats never re-render React.
  useImperativeHandle(
    ref,
    () => ({
      update(stats) {
        const { speedKmh, fps, drifting, zone } = stats;
        if (speedRef.current) {
          speedRef.current.textContent = String(Math.round(speedKmh));
          speedRef.current.style.color = drifting ? "var(--color-santra)" : "";
        }
        if (fpsRef.current)
          fpsRef.current.textContent = String(Math.round(fps));
        const badge = zoneRef.current;
        zoneAge.current = zone === zoneName.current ? 0 : zoneAge.current + 1;
        const settled =
          zoneName.current === null || zoneAge.current >= ZONE_SETTLE;
        if (badge && zone !== zoneName.current && settled) {
          // Fade out, swap the name, fade back in.
          zoneName.current = zone;
          badge.style.opacity = "0";
          window.clearTimeout(zoneTimer.current);
          zoneTimer.current = window.setTimeout(() => {
            badge.textContent = zone;
            badge.style.opacity = "1";
          }, ZONE_FADE_MS);
        }
        minimapRef.current?.draw(stats);
        missionRef.current?.update(stats.mission);
      },
      toast(text, tone) {
        const toast = toastRef.current;
        if (!toast) return;
        const [background, color] = TOAST_COLORS[tone];
        toast.textContent = text;
        toast.style.background = background;
        toast.style.color = color;
        // A newer message simply replaces the one on screen.
        toast.getAnimations().forEach((animation) => animation.cancel());
        toast.animate(
          [
            { opacity: 0, transform: "translateY(14px)" },
            { opacity: 1, transform: "translateY(0)", offset: 0.08 },
            { opacity: 1, transform: "translateY(0)", offset: 0.8 },
            { opacity: 0, transform: "translateY(-18px)" },
          ],
          { duration: TOAST_MS, easing: "ease-out" },
        );
      },
    }),
    [],
  );

  return (
    <div className="pointer-events-none absolute inset-0 text-white p-safe">
      <div className="relative size-full">
        <div className="absolute top-4 left-4 flex items-baseline gap-2 rounded-lg bg-night/75 px-4 py-2 max-md:gap-1 max-md:px-3">
          <span
            ref={speedRef}
            className="min-w-[2ch] text-right text-5xl leading-none font-extrabold tabular-nums max-md:text-4xl"
          >
            0
          </span>
          <span className="text-base font-semibold text-white/80 max-md:text-sm">
            km/h
          </span>
        </div>

        <p
          ref={zoneRef}
          role="status"
          style={{ opacity: 0, transitionDuration: `${ZONE_FADE_MS}ms` }}
          className="absolute top-4 left-1/2 flex h-11 -translate-x-1/2 items-center rounded-lg bg-santra px-4 text-base font-extrabold whitespace-nowrap text-night transition-opacity max-md:top-20 max-md:left-4 max-md:h-9 max-md:translate-x-0 max-md:px-3 max-md:text-sm"
        />

        <MissionPanel ref={missionRef} />

        <div className="absolute top-4 right-4 flex flex-col items-end gap-2">
          <div className="flex items-center gap-2 max-md:gap-1.5">
            <p className="flex h-11 items-center gap-1 rounded-lg bg-night/75 px-3 text-sm font-semibold tabular-nums max-md:px-2 max-md:text-xs">
              <span ref={fpsRef}>--</span> FPS
            </p>
            <IconButton label="Reset carts" onClick={onResetCarts}>
              <RotateCcw className="size-5" />
            </IconButton>
            <IconButton label="Photo mode" onClick={onPhotoMode}>
              <Camera className="size-5" />
            </IconButton>
            <IconButton label="Mute sound" pressed={muted} onClick={onToggleMute}>
              {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
            </IconButton>
          </div>
          <Minimap ref={minimapRef} map={map} />
        </div>

        <p
          ref={toastRef}
          aria-live="polite"
          className="absolute top-[34%] left-1/2 w-max max-w-[88%] -translate-x-1/2 rounded-lg px-5 py-2 text-center text-lg font-extrabold opacity-0 max-md:text-base short:top-[42%] short:text-base"
        />

        <dl className="absolute bottom-4 left-4 flex gap-5 rounded-lg bg-night/75 px-4 py-2 text-sm max-md:hidden pointer-coarse:hidden">
          {CONTROLS.map(([keys, action]) => (
            <div key={action} className="flex gap-2">
              <dt className="font-bold">{keys}</dt>
              <dd className="text-white/80">{action}</dd>
            </div>
          ))}
        </dl>

        <TouchControls onTouch={onTouch} />
      </div>
    </div>
  );
}

interface IconButtonProps {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function IconButton({ label, pressed, onClick, children }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={(event) => {
        event.currentTarget.blur(); // Space must stay the horn.
        onClick();
      }}
      className="pointer-events-auto flex size-11 cursor-pointer items-center justify-center rounded-lg bg-night/75 hover:bg-night focus-visible:outline-2 focus-visible:outline-white"
    >
      {children}
    </button>
  );
}
