import { useEffect, useImperativeHandle, useRef, type Ref } from "react";
import type { HudStats, MapData, Point } from "@/types";

export interface MinimapHandle {
  draw(stats: HudStats): void;
}

interface MinimapProps {
  ref: Ref<MinimapHandle>;
  map: MapData;
}

const PADDING = 11;
const TARGET_COLORS = { pickup: "#ff4a36", dropoff: "#1fd488" };

/** Everything that depends on the canvas size, prepared once per resize. */
interface Layout {
  size: number;
  ratio: number;
  background: HTMLCanvasElement;
  toX: (x: number) => number;
  toY: (z: number) => number;
}

/**
 * North-up map of the city. The street grid is painted once to an off-screen
 * canvas; each update only stamps it and adds the arrow and target.
 */
export function Minimap({ ref, map }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef<Layout | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      layoutRef.current = createLayout(canvas, map);
    });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      layoutRef.current = null;
    };
  }, [map]);

  useImperativeHandle(
    ref,
    () => ({
      draw({ x, z, heading, target }) {
        const ctx = canvasRef.current?.getContext("2d");
        const layout = layoutRef.current;
        if (!ctx || !layout) return;
        const { size, ratio, background, toX, toY } = layout;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, background.width, background.height);
        ctx.drawImage(background, 0, 0);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

        if (target) {
          const pulse = (performance.now() / 1000) % 1;
          const px = toX(target.x);
          const py = toY(target.z);
          ctx.fillStyle = ctx.strokeStyle = TARGET_COLORS[target.kind];
          ctx.beginPath();
          ctx.arc(px, py, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1 - pulse;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, 4 + pulse * 8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // Clamped, so riders off the map still show at the edge.
        const clamp = (value: number) => Math.min(Math.max(value, 8), size - 8);
        ctx.translate(clamp(toX(x)), clamp(toY(z)));
        // West (+X) is drawn to the left, which mirrors the turning sense.
        ctx.rotate(-heading);
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "#14110f";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -8);
        ctx.lineTo(5.5, 6);
        ctx.lineTo(0, 3);
        ctx.lineTo(-5.5, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      },
    }),
    [],
  );

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Map of Nagpur"
      className="size-36 rounded-2xl bg-night/75 max-md:size-28"
    />
  );
}

function createLayout(canvas: HTMLCanvasElement, map: MapData): Layout | null {
  const size = canvas.clientWidth;
  if (size === 0) return null;
  const ratio = Math.min(window.devicePixelRatio, 2);
  canvas.width = canvas.height = Math.round(size * ratio);
  const background = document.createElement("canvas");
  background.width = background.height = canvas.width;

  const points = map.roads.flatMap((road) => road.points);
  const xs = points.map((point) => point.x);
  const zs = points.map((point) => point.z);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minZ, maxZ] = [Math.min(...zs), Math.max(...zs)];
  const scale = (size - PADDING * 2) / Math.max(maxX - minX, maxZ - minZ);
  // North (+Z) is up and west (+X) is left, as on a printed map.
  const toX = (x: number) => size / 2 - (x - (minX + maxX) / 2) * scale;
  const toY = (z: number) => size / 2 - (z - (minZ + maxZ) / 2) * scale;

  const ctx = background.getContext("2d");
  if (!ctx) return null;
  ctx.scale(ratio, ratio);
  const trace = (line: readonly Point[]) => {
    for (const { x, z } of line) ctx.lineTo(toX(x), toY(z));
  };

  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, 16);
  ctx.clip();
  const { shore, landmark } = map;
  ctx.beginPath();
  ctx.moveTo(0, toY(shore[0].z));
  trace(shore);
  ctx.lineTo(0, toY(shore[shore.length - 1].z));
  ctx.closePath();
  ctx.fillStyle = "#3f86a8";
  ctx.fill();

  // Casing first, then the streets, so crossings join up without seams.
  ctx.lineJoin = ctx.lineCap = "round";
  for (const [color, grow] of [["rgba(0,0,0,0.55)", 2.4], ["#ffb26b", 0]] as const) {
    ctx.strokeStyle = color;
    for (const { points: line, width } of map.roads) {
      ctx.beginPath();
      trace(line);
      ctx.lineWidth = Math.max(width * scale, 1.2) + grow;
      ctx.stroke();
    }
  }
  ctx.fillStyle = "#ffe3c2";
  for (const { x, z } of map.junctions) {
    ctx.beginPath();
    ctx.arc(toX(x), toY(z), 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  // The stupa, as a little dome.
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(toX(landmark.x), toY(landmark.z) + 2, 5, Math.PI, 0);
  ctx.fill();

  ctx.font = `800 11px ${getComputedStyle(canvas).fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.strokeStyle = "rgba(20,17,15,0.85)";
  ctx.lineWidth = 3;
  for (const { x, z, text } of map.labels) {
    ctx.strokeText(text, toX(x), toY(z));
    ctx.fillText(text, toX(x), toY(z));
  }
  return { size, ratio, background, toX, toY };
}
