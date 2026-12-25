import {
  BufferGeometry,
  Float32BufferAttribute,
  Points,
  ShaderMaterial,
  Sphere,
  Vector3,
} from "three";
import type { Point } from "@/types";

const DROPS = 130;

const vertexShader = /* glsl */ `
  uniform float uTime;
  attribute vec3 aLaunch;  // Sideways drift x and z, launch speed.
  attribute vec2 aPhase;   // Start offset, jet number.
  varying vec3 vColor;
  varying float vFade;

  vec3 rainbow(float hue) {
    return 0.5 + 0.5 * cos(6.2832 * (hue + vec3(0.0, 0.33, 0.67)));
  }

  void main() {
    // The whole row swells and sinks like a slow musical show.
    float show = 0.72 + 0.28 * sin(uTime * 0.9 + aPhase.y * 0.8);
    float speed = aLaunch.z * show;
    float flight = 2.0 * speed / 9.8;
    float t = fract(uTime / flight + aPhase.x) * flight;
    vec3 drop = position;
    drop.xz += aLaunch.xy * t;
    drop.y += speed * t - 4.9 * t * t;
    vec4 view = modelViewMatrix * vec4(drop, 1.0);
    gl_Position = projectionMatrix * view;
    float life = t / flight;
    gl_PointSize = clamp((0.5 + life * 0.9) * 620.0 / -view.z, 1.0, 26.0);
    vColor = rainbow(uTime * 0.05 + aPhase.y * 0.137);
    vFade = (1.0 - life * 0.75) * (1.0 - smoothstep(150.0, 330.0, -view.z));
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vFade;
  void main() {
    float edge = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(vColor, edge * vFade * 0.8);
    #include <colorspace_fragment>
  }
`;

/**
 * Row of coloured fountains. Every drop's flight is worked out on the GPU, so
 * the whole show is one draw call and one number to update.
 */
export class LakeFountains {
  readonly object: Points<BufferGeometry, ShaderMaterial>;

  constructor(
    jets: readonly (Point & { height: number })[],
    level: number,
    random: () => number,
  ) {
    const positions: number[] = [];
    const launch: number[] = [];
    const phase: number[] = [];
    jets.forEach(({ x, z, height }, jet) => {
      for (let i = 0; i < DROPS; i++) {
        // Two thirds climb in a tight column; the rest fan out as petals.
        const isPetal = i % 3 === 0;
        const angle = random() * Math.PI * 2;
        const drift = isPetal ? 1.9 + random() * 0.4 : random() * 0.55;
        const top = isPetal ? height * 0.42 : height * (0.8 + random() * 0.2);
        positions.push(x, level, z);
        launch.push(
          Math.sin(angle) * drift,
          Math.cos(angle) * drift,
          Math.sqrt(2 * 9.8 * top),
        );
        phase.push(random(), jet);
      }
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("aLaunch", new Float32BufferAttribute(launch, 3));
    geometry.setAttribute("aPhase", new Float32BufferAttribute(phase, 2));
    // The shader moves the drops, so measure the row of jets with some room.
    const middle = new Vector3();
    for (const { x, z } of jets) middle.add(new Vector3(x, 0, z));
    middle.divideScalar(jets.length);
    const reach = Math.max(...jets.map(({ x, z }) => Math.hypot(x - middle.x, z - middle.z)));
    geometry.boundingSphere = new Sphere(middle, reach + 20);
    this.object = new Points(
      geometry,
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: { uTime: { value: 0 } },
        // Adding light would only turn white against the bright evening sky.
        transparent: true,
        depthWrite: false,
      }),
    );
  }

  update(dt: number): void {
    this.object.material.uniforms.uTime.value += dt;
  }
}
