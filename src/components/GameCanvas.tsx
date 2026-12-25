"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioEngine } from "@/engine/AudioEngine";
import type { GameEngine } from "@/engine/GameEngine";
import { InputManager } from "@/engine/InputManager";
import type { InputAction, MapData, MissionResult } from "@/types";
import { HUD, type HudHandle } from "@/ui/HUD";
import { MissionCard } from "@/ui/MissionCard";
import { PhotoOverlay } from "@/ui/PhotoOverlay";
import { StartOverlay } from "@/ui/StartOverlay";

type Phase = "loading" | "ready" | "playing" | "failed";

interface Session {
  engine: GameEngine;
  input: InputManager;
  audio: AudioEngine;
}

export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<HudHandle>(null);
  const sessionRef = useRef<Session | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [muted, setMuted] = useState(false);
  const [map, setMap] = useState<MapData | null>(null);
  const [result, setResult] = useState<MissionResult | null>(null);
  const [photoMode, setPhotoMode] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;

    // Loaded on demand so three.js never blocks the first paint.
    import("@/engine/GameEngine")
      .then(async ({ GameEngine }) => {
        await GameEngine.preload();
        if (cancelled) return;
        const input = new InputManager();
        const audio = new AudioEngine();
        try {
          const engine = new GameEngine({
            container,
            input,
            audio,
            onStats: (stats) => hudRef.current?.update(stats),
            onToast: (text, tone) => hudRef.current?.toast(text, tone),
            onMissionEnd: setResult,
            onPhotoMode: setPhotoMode,
          });
          sessionRef.current = { engine, input, audio };
          setMap(engine.mapData());
          // Handy in the browser console; stripped from production builds.
          if (process.env.NODE_ENV === "development")
            Object.assign(window, { apnaNagpur: engine });
        } catch (error) {
          input.dispose();
          audio.dispose();
          throw error;
        }
        setPhase("ready");
      })
      .catch((error: unknown) => {
        console.error("Could not start the game engine", error);
        if (!cancelled) setPhase("failed");
      });

    return () => {
      cancelled = true;
      const session = sessionRef.current;
      sessionRef.current = null;
      session?.engine.dispose();
      session?.input.dispose();
      session?.audio.dispose();
    };
  }, []);

  const play = () => {
    const session = sessionRef.current;
    if (!session) return;
    session.audio.unlock(); // Must happen inside the click itself.
    session.engine.start();
    setPhase("playing");
  };

  const toggleMute = () => {
    sessionRef.current?.audio.setMuted(!muted);
    setMuted(!muted);
  };

  const handleTouch = useCallback((action: InputAction, pressed: boolean) => {
    sessionRef.current?.input.setTouch(action, pressed);
  }, []);

  return (
    <main className="fixed inset-0 touch-none overflow-hidden bg-night select-none">
      <div ref={containerRef} className="absolute inset-0" />
      {phase !== "playing" && <StartOverlay phase={phase} onPlay={play} />}
      {phase === "playing" && map && !photoMode && !result && (
        <HUD
          ref={hudRef}
          map={map}
          muted={muted}
          onToggleMute={toggleMute}
          onPhotoMode={() => sessionRef.current?.engine.setPhotoMode(true)}
          onResetCarts={() => sessionRef.current?.engine.resetCarts()}
          onTouch={handleTouch}
        />
      )}
      {photoMode && (
        <PhotoOverlay
          onClose={() => sessionRef.current?.engine.setPhotoMode(false)}
        />
      )}
      {result && (
        <MissionCard
          result={result}
          onPlayAgain={() => {
            sessionRef.current?.engine.playAgain();
            setResult(null);
          }}
          onFreeRoam={() => {
            sessionRef.current?.engine.freeRoam();
            setResult(null);
          }}
        />
      )}
    </main>
  );
}
