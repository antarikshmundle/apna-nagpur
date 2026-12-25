import { useImperativeHandle, useRef, type Ref } from "react";
import type { MissionStatus } from "@/types";

export interface MissionPanelHandle {
  update(mission: MissionStatus | null): void;
}

const LOW_TIME = 15;

/** Timer, poha bar and score. Hidden outright in free roam. */
export function MissionPanel({ ref }: { ref: Ref<MissionPanelHandle> }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const pohaRef = useRef<HTMLSpanElement>(null);
  const scoreRef = useRef<HTMLSpanElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      update(mission) {
        const root = rootRef.current;
        if (!root) return;
        root.hidden = mission === null;
        if (!mission) return;
        const { timeLeft, poha, score, combo } = mission;
        if (timeRef.current) {
          timeRef.current.textContent = formatTime(timeLeft);
          timeRef.current.style.color = timeLeft < LOW_TIME ? "#ff7a66" : "";
        }
        if (barRef.current) {
          barRef.current.style.transform = `scaleX(${poha / 100})`;
          barRef.current.style.backgroundColor = poha < 40 ? "#ff7a66" : "";
        }
        if (pohaRef.current) pohaRef.current.textContent = `${poha}%`;
        if (scoreRef.current)
          scoreRef.current.textContent =
            combo > 1 ? `${score} x${combo}` : String(score);
      },
    }),
    [],
  );

  return (
    <div
      ref={rootRef}
      hidden
      className="absolute top-18 left-1/2 w-72 -translate-x-1/2 rounded-lg bg-night/80 px-4 py-2.5 max-md:top-32 max-md:left-4 max-md:w-52 max-md:translate-x-0 max-md:px-3"
    >
      <div className="flex items-baseline justify-between gap-3 tabular-nums">
        <span
          ref={timeRef}
          role="timer"
          aria-label="Time left"
          className="text-3xl leading-none font-extrabold max-md:text-2xl"
        />
        <span className="text-sm font-semibold">
          Score <span ref={scoreRef} className="font-extrabold" />
        </span>
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm font-semibold tabular-nums">
        Poha
        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/20">
          <div
            ref={barRef}
            className="size-full origin-left rounded-full bg-[#ffd23d] transition-transform duration-300"
          />
        </div>
        <span ref={pohaRef} className="w-10 text-right" />
      </div>
    </div>
  );
}

function formatTime(seconds: number): string {
  const whole = Math.ceil(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
