import { X } from "lucide-react";
import { useEffect, useRef } from "react";

const VISIBLE_MS = 2600;

/** Photo mode chrome. Fades out by itself so captures stay clean. */
export function PhotoOverlay({ onClose }: { onClose: () => void }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let timer: number | undefined;
    const wake = () => {
      const root = rootRef.current;
      if (!root) return;
      root.style.opacity = "1";
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        root.style.opacity = "0";
      }, VISIBLE_MS);
    };
    // Dragging the camera keeps it hidden; a tap or a loose mouse wakes it.
    const wakeOnHover = (event: PointerEvent) => {
      if (event.buttons === 0) wake();
    };
    wake();
    window.addEventListener("pointermove", wakeOnHover);
    window.addEventListener("pointerup", wake);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", wakeOnHover);
      window.removeEventListener("pointerup", wake);
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute inset-0 text-white transition-opacity duration-500 p-safe focus-within:opacity-100!"
    >
      <div className="relative size-full">
        <button
          type="button"
          aria-label="Close photo mode"
          onClick={onClose}
          className="pointer-events-auto absolute top-4 right-4 flex size-11 cursor-pointer items-center justify-center rounded-lg bg-night/75 hover:bg-night focus-visible:outline-2 focus-visible:outline-white"
        >
          <X className="size-5" />
        </button>
        <p className="absolute bottom-6 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-lg bg-night/75 px-4 py-2 text-center text-sm font-semibold">
          <span className="pointer-coarse:hidden">
            Drag to orbit, scroll to zoom, P to exit
          </span>
          <span className="hidden pointer-coarse:inline">
            Drag to orbit, pinch to zoom
          </span>
        </p>
      </div>
    </div>
  );
}
