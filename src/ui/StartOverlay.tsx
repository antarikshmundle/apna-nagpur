import { Play } from "lucide-react";

interface StartOverlayProps {
  phase: "loading" | "ready" | "failed";
  onPlay: () => void;
}

export function StartOverlay({ phase, onPlay }: StartOverlayProps) {
  return (
    <div className="absolute inset-0 flex flex-col justify-end bg-linear-to-t from-night via-night/80 to-night/20 p-safe">
      <div className="p-6 sm:p-12">
        <h1 className="text-6xl leading-[0.9] font-extrabold text-white sm:text-8xl">
          APNA
          <br />
          NAGPUR
        </h1>
        <p className="mt-4 text-xl font-semibold text-santra sm:text-2xl">
          Zero Mile <span lang="mr">· झिरो माईल</span>
        </p>
        {phase === "failed" ? (
          <p role="alert" className="mt-8 max-w-sm text-lg text-white">
            The 3D view could not start. Turn on hardware acceleration (WebGL)
            in your browser, then reload this page.
          </p>
        ) : (
          <button
            type="button"
            onClick={onPlay}
            disabled={phase !== "ready"}
            className="mt-8 flex h-16 min-w-52 cursor-pointer items-center justify-center gap-3 rounded-lg bg-santra px-10 text-2xl font-extrabold text-night transition-colors hover:bg-white focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-white disabled:cursor-wait disabled:bg-white/25 disabled:text-white"
          >
            {phase === "ready" ? (
              <>
                <Play aria-hidden className="size-6 fill-current" />
                PLAY
              </>
            ) : (
              "Loading…"
            )}
          </button>
        )}
      </div>
    </div>
  );
}
