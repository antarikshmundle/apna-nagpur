import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { HudStats, InputAction } from "@/types";
import { TouchControls } from "./TouchControls";

export interface HudHandle {
  update(stats: HudStats): void;
}

interface HudProps {
  ref: Ref<HudHandle>;
  muted: boolean;
  onToggleMute: () => void;
  onTouch: (action: InputAction, pressed: boolean) => void;
}

const ZONE_FADE_MS = 200;

const CONTROLS = [
  ["W A S D / Arrows", "Ride"],
  ["Shift", "Drift"],
  ["Space / H", "Horn"],
  ["R", "Reset carts"],
] as const;

export function HUD({ ref, muted, onToggleMute, onTouch }: HudProps) {
  const speedRef = useRef<HTMLSpanElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);
  const zoneRef = useRef<HTMLParagraphElement>(null);
  const zoneName = useRef<string | null>(null);
  const zoneTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(zoneTimer.current), []);

  // Live numbers go straight to the DOM, so stats never re-render React.
  useImperativeHandle(
    ref,
    () => ({
      update({ speedKmh, fps, drifting, zone }) {
        if (speedRef.current) {
          speedRef.current.textContent = String(Math.round(speedKmh));
          speedRef.current.style.color = drifting ? "var(--color-santra)" : "";
        }
        if (fpsRef.current)
          fpsRef.current.textContent = String(Math.round(fps));
        const badge = zoneRef.current;
        if (badge && zone !== zoneName.current) {
          // Fade out, swap the name, fade back in.
          zoneName.current = zone;
          badge.style.opacity = "0";
          window.clearTimeout(zoneTimer.current);
          zoneTimer.current = window.setTimeout(() => {
            badge.textContent = zone;
            badge.style.opacity = "1";
          }, ZONE_FADE_MS);
        }
      },
    }),
    [],
  );

  return (
    <div className="pointer-events-none absolute inset-0 text-white p-safe">
      <div className="relative size-full">
        <div className="absolute top-4 left-4 flex items-baseline gap-2 rounded-lg bg-night/75 px-4 py-2">
          <span
            ref={speedRef}
            className="min-w-[2ch] text-right text-5xl leading-none font-extrabold tabular-nums"
          >
            0
          </span>
          <span className="text-base font-semibold text-white/80">km/h</span>
        </div>

        <p
          ref={zoneRef}
          role="status"
          style={{ opacity: 0, transitionDuration: `${ZONE_FADE_MS}ms` }}
          className="absolute top-4 left-1/2 flex h-11 -translate-x-1/2 items-center rounded-lg bg-santra px-4 text-base font-extrabold whitespace-nowrap text-night transition-opacity max-md:top-24 max-md:left-4 max-md:h-9 max-md:translate-x-0 max-md:px-3 max-md:text-sm"
        />

        <div className="absolute top-4 right-4 flex items-center gap-2">
          <p className="flex h-11 items-center gap-1 rounded-lg bg-night/75 px-3 text-sm font-semibold tabular-nums">
            <span ref={fpsRef}>--</span> FPS
          </p>
          <button
            type="button"
            aria-label="Mute sound"
            aria-pressed={muted}
            onClick={(event) => {
              onToggleMute();
              event.currentTarget.blur(); // Space must stay the horn.
            }}
            className="pointer-events-auto flex size-11 cursor-pointer items-center justify-center rounded-lg bg-night/75 hover:bg-night focus-visible:outline-2 focus-visible:outline-white"
          >
            {muted ? <VolumeX className="size-5" /> : <Volume2 className="size-5" />}
          </button>
        </div>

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
