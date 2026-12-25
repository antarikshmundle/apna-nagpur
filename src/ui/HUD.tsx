import { Volume2, VolumeX } from "lucide-react";
import { useImperativeHandle, useRef, type Ref } from "react";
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

const CONTROLS = [
  ["W A S D / Arrows", "Ride"],
  ["Shift", "Drift"],
  ["Space / H", "Horn"],
] as const;

export function HUD({ ref, muted, onToggleMute, onTouch }: HudProps) {
  const speedRef = useRef<HTMLSpanElement>(null);
  const fpsRef = useRef<HTMLSpanElement>(null);

  // Live numbers go straight to the DOM, so stats never re-render React.
  useImperativeHandle(
    ref,
    () => ({
      update({ speedKmh, fps, drifting }) {
        if (speedRef.current) {
          speedRef.current.textContent = String(Math.round(speedKmh));
          speedRef.current.style.color = drifting ? "var(--color-santra)" : "";
        }
        if (fpsRef.current)
          fpsRef.current.textContent = String(Math.round(fps));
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
