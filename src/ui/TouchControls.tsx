import {
  ArrowBigDown,
  ArrowBigLeft,
  ArrowBigRight,
  ArrowBigUp,
  Megaphone,
} from "lucide-react";
import type { ReactNode } from "react";
import type { InputAction } from "@/types";

type OnTouch = (action: InputAction, pressed: boolean) => void;

interface TouchButtonProps {
  action: InputAction;
  label: string;
  onTouch: OnTouch;
  className?: string;
  children: ReactNode;
}

function TouchButton({
  action,
  label,
  onTouch,
  className = "size-16",
  children,
}: TouchButtonProps) {
  const release = () => onTouch(action, false);
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(event) => {
        // Capture keeps the button held if the thumb slides off it.
        event.currentTarget.setPointerCapture(event.pointerId);
        onTouch(action, true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(event) => event.preventDefault()}
      className={`pointer-events-auto flex touch-none items-center justify-center rounded-2xl border border-white/25 bg-night/65 text-white active:border-santra active:bg-santra active:text-night ${className}`}
    >
      {children}
    </button>
  );
}

/** Shown on small screens and on any touch-first device. */
export function TouchControls({ onTouch }: { onTouch: OnTouch }) {
  return (
    <div className="absolute inset-x-0 bottom-0 hidden items-end justify-between p-4 max-md:flex pointer-coarse:flex">
      <div className="flex gap-2">
        <TouchButton action="left" label="Steer left" onTouch={onTouch}>
          <ArrowBigLeft className="size-8" />
        </TouchButton>
        <TouchButton action="right" label="Steer right" onTouch={onTouch}>
          <ArrowBigRight className="size-8" />
        </TouchButton>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <TouchButton action="horn" label="Horn" onTouch={onTouch}>
          <Megaphone className="size-7" />
        </TouchButton>
        <TouchButton action="handbrake" label="Drift" onTouch={onTouch}>
          <span className="text-sm font-extrabold">DRIFT</span>
        </TouchButton>
        <TouchButton action="brake" label="Brake or reverse" onTouch={onTouch}>
          <ArrowBigDown className="size-8" />
        </TouchButton>
        <TouchButton action="accelerate" label="Accelerate" onTouch={onTouch}>
          <ArrowBigUp className="size-8" />
        </TouchButton>
      </div>
    </div>
  );
}
