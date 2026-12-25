import {
  AdditiveBlending,
  BackSide,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Scene,
  type Sphere,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { createCanvasTexture } from "@/engine/canvasTexture";
import { disposeObject3D } from "@/engine/dispose";
import { HAZE, SKY_MIDDLE, SKY_ZENITH, SUN_DIRECTION } from "./atmosphere";

const SHADOW_EXTENT = 38;
const SUN_DISTANCE = 90;
const SKY_RADIUS = 480;

/**
 * Nagpur at about 5 PM: low sun in the south-west, warm dust haze.
 */
export class GoldenHour {
  readonly object = new Group();

  private readonly sun = new DirectionalLight(0xffc27d, 3.6);
  private readonly sky = new Group();
  // Fixed light-space axes, used to move the shadow map in whole texels.
  private readonly lightRight = new Vector3();
  private readonly lightUp = new Vector3();
  private readonly texelSize: number;

  constructor(scene: Scene, shadowMapSize: number) {
    this.texelSize = (SHADOW_EXTENT * 2) / shadowMapSize;
    this.lightRight
      .crossVectors(new Vector3(0, 1, 0), SUN_DIRECTION)
      .normalize();
    this.lightUp.crossVectors(SUN_DIRECTION, this.lightRight);

    scene.fog = new Fog(HAZE, 30, 250);

    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(shadowMapSize);
    sun.shadow.radius = 3;
    sun.shadow.normalBias = 0.03;
    sun.shadow.bias = -0.0004;
    const { camera } = sun.shadow;
    camera.left = camera.bottom = -SHADOW_EXTENT;
    camera.right = camera.top = SHADOW_EXTENT;
    camera.near = 1;
    camera.far = SUN_DISTANCE * 2;

    this.object.add(
      sun,
      sun.target,
      new HemisphereLight(0xbcd0e6, 0x9a6f4a, 1.5),
      this.sky,
    );
    this.sky.add(this.createDome(), this.createSunDisc());
    scene.add(this.object);
  }

  /** Keeps the shadow frustum on the player and the sky on the camera. */
  update(focus: Vector3, cameraPosition: Vector3): void {
    this.sky.position.copy(cameraPosition);

    // Without texel snapping, shadow edges crawl as the scooter moves.
    const { lightRight, lightUp, texelSize, sun } = this;
    const right = focus.dot(lightRight);
    const up = focus.dot(lightUp);
    sun.target.position
      .copy(focus)
      .addScaledVector(lightRight, snap(right, texelSize) - right)
      .addScaledVector(lightUp, snap(up, texelSize) - up);
    sun.position
      .copy(sun.target.position)
      .addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
  }

  /** Whether something inside this ball could show up in the shadow map. */
  reachesShadowMap({ center, radius }: Readonly<Sphere>): boolean {
    const { lightRight, lightUp, sun } = this;
    const { position } = sun.target;
    const reach = SHADOW_EXTENT + radius;
    return (
      Math.abs(center.dot(lightRight) - position.dot(lightRight)) < reach &&
      Math.abs(center.dot(lightUp) - position.dot(lightUp)) < reach
    );
  }

  dispose(): void {
    this.object.removeFromParent();
    disposeObject3D(this.object);
  }

  private createDome(): Mesh {
    const geometry = new SphereGeometry(SKY_RADIUS, 32, 24);
    const haze = new Color(HAZE);
    const middle = new Color(SKY_MIDDLE);
    const zenith = new Color(SKY_ZENITH);
    const color = new Color();
    const position = geometry.getAttribute("position");
    const colors: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const height = Math.max(position.getY(i) / SKY_RADIUS, 0);
      if (height < 0.2) color.lerpColors(haze, middle, height / 0.2);
      else color.lerpColors(middle, zenith, Math.min((height - 0.2) / 0.55, 1));
      colors.push(color.r, color.g, color.b);
    }
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
    const dome = new Mesh(
      geometry,
      new MeshBasicMaterial({
        vertexColors: true,
        side: BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    dome.renderOrder = -2;
    return dome;
  }

  private createSunDisc(): Sprite {
    const disc = new Sprite(
      new SpriteMaterial({
        map: createCanvasTexture(256, 256, (ctx) => {
          const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
          g.addColorStop(0, "rgba(255,250,228,1)");
          g.addColorStop(0.13, "rgba(255,240,200,1)");
          g.addColorStop(0.2, "rgba(255,206,130,0.5)");
          g.addColorStop(1, "rgba(255,170,90,0)");
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 256, 256);
        }),
        blending: AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    disc.position.copy(SUN_DIRECTION).multiplyScalar(SKY_RADIUS * 0.9);
    disc.scale.setScalar(230);
    disc.renderOrder = -1;
    return disc;
  }
}

function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}
