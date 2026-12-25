import { useEffect, useRef } from "react";
import type { MissionResult } from "@/types";

interface MissionCardProps {
  result: MissionResult;
  onPlayAgain: () => void;
  onFreeRoam: () => void;
}

const HEADLINES = {
  delivered: ["Poha delivered!", "Futala Lake is eating well tonight."],
  time: ["Time's up, bhau!", "The poha went cold before it reached the lake."],
  spilled: ["Poha finished!", "Every last bit is on the road. Ride softer."],
} as const;

export function MissionCard({ result, onPlayAgain, onFreeRoam }: MissionCardProps) {
  const againRef = useRef<HTMLButtonElement>(null);
  // Enter replays straight away; the game keys are off while this is open.
  useEffect(() => againRef.current?.focus(), []);

  const [title, line] = HEADLINES[result.failure ?? "delivered"];
  const rows = [
    ["Delivery time", result.failure ? "Not delivered" : `${result.seconds.toFixed(1)} s`],
    ["Poha intact", `${result.poha}%`],
    ["Final score", String(result.score)],
    [result.isBest ? "New best score" : "Best score", result.best ? String(result.best) : "None yet"],
  ];

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-night/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mission-title"
        className="w-full max-w-sm rounded-2xl bg-night p-6 text-white short:max-w-md short:px-5 short:py-3"
      >
        <p lang="mr" className="font-bold text-santra">
          गरमागरम तर्री पोहे
        </p>
        <h2 id="mission-title" className="text-4xl leading-tight font-extrabold">
          {title}
        </h2>
        <p className="mt-1 text-white/80 short:hidden">{line}</p>
        <dl className="mt-5 short:mt-2 divide-y divide-white/15 border-y border-white/15">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between py-2 short:py-1">
              <dt className="text-white/80">{label}</dt>
              <dd className="text-xl font-extrabold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex gap-3 short:mt-3">
          <button
            ref={againRef}
            type="button"
            onClick={onPlayAgain}
            className="h-12 flex-1 cursor-pointer rounded-lg bg-santra font-extrabold text-night hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-white"
          >
            PLAY AGAIN
          </button>
          <button
            type="button"
            onClick={onFreeRoam}
            className="h-12 flex-1 cursor-pointer rounded-lg border border-white/40 font-extrabold hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-white"
          >
            FREE ROAM
          </button>
        </div>
      </div>
    </div>
  );
}
