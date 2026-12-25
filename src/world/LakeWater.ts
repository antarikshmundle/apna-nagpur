import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from "three";
import { HAZE, SKY_MIDDLE, SKY_ZENITH, SUN_DIRECTION } from "./atmosphere";

const vertexShader = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

// Reflects an analytic sky instead of rendering the scene twice.
const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uHaze;
  uniform vec3 uMiddle;
  uniform vec3 uZenith;
  uniform vec3 uSun;
  varying vec3 vWorld;

  vec2 wave(vec2 p, vec2 dir, float frequency, float speed, float slope) {
    return dir * slope * cos(dot(dir, p) * frequency + uTime * speed);
  }

  void main() {
    vec3 toCamera = cameraPosition - vWorld;
    float dist = length(toCamera);
    vec3 view = toCamera / dist;

    // Bending the coordinates hides the regularity of a few sine waves.
    vec2 p = vWorld.xz;
    p += vec2(sin(p.y * 0.21 + uTime * 0.2), sin(p.x * 0.17 - uTime * 0.23)) * 1.6;
    vec2 broad = wave(p, vec2(0.92, 0.39), 0.45, 0.9, 0.05)
      + wave(p, vec2(0.6, -0.8), 1.1, 1.4, 0.06);
    vec2 fine = wave(p, vec2(0.98, 0.17), 2.6, 2.2, 0.08)
      + wave(p, vec2(0.45, 0.89), 4.3, 2.9, 0.07)
      + wave(p, vec2(0.75, -0.66), 7.1, 3.7, 0.06);
    // Ripples smaller than a pixel would only sparkle, so fade them out.
    vec2 slope = broad + fine / (1.0 + dist * 0.025);
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec3 ray = reflect(-view, normal);
    ray.y = abs(ray.y);
    vec3 sky = mix(uHaze, uMiddle, smoothstep(0.0, 0.2, ray.y));
    sky = mix(sky, uZenith, smoothstep(0.2, 0.75, ray.y));

    sky *= vec3(0.86, 0.72, 0.62); // Water absorbs some; keeps a clear horizon.

    float facing = max(dot(normal, view), 0.0);
    float fresnel = 0.12 + 0.88 * pow(1.0 - facing, 4.0);
    vec3 color = mix(vec3(0.035, 0.075, 0.085), sky, fresnel);

    float glint = max(dot(ray, uSun), 0.0);
    color += vec3(1.0, 0.62, 0.28) * (pow(glint, 260.0) * 5.0 + pow(glint, 14.0) * 0.55);

    color = mix(color, uHaze, smoothstep(130.0, 460.0, dist));
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Shimmering golden-hour lake: one plane, one cheap shader. */
export class LakeWater {
  readonly object: Mesh<PlaneGeometry, ShaderMaterial>;

  constructor(width: number, depth: number) {
    this.object = new Mesh(
      new PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
      new ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: {
          uTime: { value: 0 },
          uHaze: { value: new Color(HAZE) },
          uMiddle: { value: new Color(SKY_MIDDLE) },
          uZenith: { value: new Color(SKY_ZENITH) },
          // Lower than the real sun, to stretch its glitter path to the shore.
          uSun: {
            value: new Vector3(SUN_DIRECTION.x, 0.16, SUN_DIRECTION.z).normalize(),
          },
        },
      }),
    );
  }

  update(dt: number): void {
    this.object.material.uniforms.uTime.value += dt;
  }
}
