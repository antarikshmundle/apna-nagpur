import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Material,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { MeshBatcher } from "@/engine/MeshBatcher";
import { box, tint } from "@/world/context";

/**
 * Low-poly people, about 1.65 m tall: +Z is forward and the origin is between
 * the feet. White parts take the colour of their instance; darker ones become
 * a deeper shade of it, down to almost black.
 */
const WHITE = 0xffffff;
const NEAR_BLACK = 0x15100d;

type Vec3 = readonly [number, number, number];

/** Open tube between two points: arms, legs and necks. */
function tube(from: Vec3, to: Vec3, start: number, end: number): BufferGeometry {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const direction = b.clone().sub(a);
  const middle = a.clone().add(b).multiplyScalar(0.5);
  return new CylinderGeometry(end, start, direction.length(), 6, 1, true)
    .applyQuaternion(
      new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        direction.normalize(),
      ),
    )
    .translate(middle.x, middle.y, middle.z);
}

const SHOULDERS = 1.33;
const HEAD: Vec3 = [0, 1.54, 0.01];

interface Arm {
  shoulder: Vec3;
  elbow: Vec3;
  hand: Vec3;
}

/** Left limbs come first; left is +X. */
interface Pose {
  arms: readonly [Arm, Arm];
  /** Metres that each foot is ahead of the body. */
  feet: readonly [number, number];
}

/** One arm hangs down; the other is raised in conversation. */
const STANDING: Pose = {
  arms: [
    { shoulder: [0.18, SHOULDERS, 0], elbow: [0.24, 1.08, -0.02], hand: [0.22, 0.82, 0.05] },
    { shoulder: [-0.18, SHOULDERS, 0], elbow: [-0.25, 1.08, 0.02], hand: [-0.13, 1.17, 0.24] },
  ],
  feet: [0, 0],
};

/** Metres that a foot swings ahead of the body, and behind it. */
export const STRIDE = 0.3;

/** `side` is the foot in front: 1 for the left. The arms swing against it. */
function striding(side: 1 | -1): Pose {
  const arm = (x: 1 | -1): Arm => {
    const forward = -x * side;
    return {
      shoulder: [x * 0.18, SHOULDERS, 0],
      elbow: [x * 0.235, 1.08, forward * 0.1 - 0.02],
      hand: [x * 0.215, 0.84, forward * 0.23 + 0.05],
    };
  };
  return { arms: [arm(1), arm(-1)], feet: [side * STRIDE, -side * STRIDE] };
}

/**
 * Builds a figure standing, with two poses to blend into: left foot in front,
 * then right foot in front. Halfway between those two both feet are together
 * and both arms hang down.
 */
function withStrides(build: (pose: Pose) => BufferGeometry): BufferGeometry {
  const geometry = build(STANDING);
  geometry.morphAttributes.position = ([1, -1] as const).map((side) => {
    const stride = build(striding(side));
    const position = stride.getAttribute("position");
    stride.dispose();
    return position;
  });
  return geometry;
}

/** The back foot rolls onto its toes and the front one lands on its heel. */
const ankleHeight = (foot: number) => Math.max(-foot, 0) * 0.15;
const footPitch = (foot: number) => (foot < 0 ? -foot * 1.3 : -foot * 0.7);

/** Skin, hair and sandals, the same under every outfit. */
export const createBodyGeometry = (material: Material): BufferGeometry =>
  withStrides((pose) => bodyGeometry(material, pose));

/** Shirt worn over trousers. */
export const createShirtGeometry = (material: Material): BufferGeometry =>
  withStrides((pose) => shirtGeometry(material, pose));

/** Sari with a border and its end over the left shoulder, and a hair bun. */
export const createSariGeometry = (material: Material): BufferGeometry =>
  withStrides((pose) => sariGeometry(material, pose));

function bodyGeometry(material: Material, { arms, feet }: Pose): BufferGeometry {
  const batch = new MeshBatcher()
    .add(material, tint(new SphereGeometry(1, 8, 6), WHITE), HEAD, [0, 0, 0], [0.095, 0.125, 0.11])
    .add(
      material,
      tint(new SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI * 0.55), NEAR_BLACK),
      [0, 1.565, -0.012],
      [-0.4, 0, 0],
      [0.106, 0.125, 0.118],
    )
    .add(material, tint(tube([0, 1.36, 0], [0, 1.47, 0.005], 0.05, 0.045), WHITE));
  for (const { elbow, hand } of arms)
    batch.add(material, tint(tube(elbow, hand, 0.04, 0.032), WHITE));
  for (const side of [-1, 1]) {
    const foot = feet[side > 0 ? 0 : 1];
    batch.add(
      material,
      tint(new BoxGeometry(0.085, 0.06, 0.23), 0x6b4a35),
      [side * 0.085, 0.03 + ankleHeight(foot), 0.04 + foot],
      [footPitch(foot), 0, 0],
    );
  }
  return batch.merge();
}

/** What both outfits share. */
function upperClothes(material: Material, { arms }: Pose): MeshBatcher {
  const batch = new MeshBatcher()
    .add(
      material,
      tint(new CylinderGeometry(0.19, 0.16, 0.5, 8), WHITE),
      [0, 1.14, 0],
      [0, 0, 0],
      [1, 1, 0.62],
    )
    // Sits inside the head, only to throw its shadow: bodies throw none.
    .add(material, tint(new OctahedronGeometry(0.085), WHITE), HEAD);
  for (const { shoulder, elbow } of arms)
    batch.add(material, tint(tube(shoulder, elbow, 0.062, 0.052), WHITE));
  return batch;
}

function shirtGeometry(material: Material, pose: Pose): BufferGeometry {
  const batch = upperClothes(material, pose);
  for (const side of [-1, 1]) {
    const foot = pose.feet[side > 0 ? 0 : 1];
    const ankle: Vec3 = [side * 0.09, 0.05 + ankleHeight(foot), foot];
    batch.add(
      material,
      tint(tube([side * 0.085, 0.92, 0], ankle, 0.095, 0.065), 0x858585),
    );
  }
  return batch.merge();
}

function sariGeometry(material: Material, pose: Pose): BufferGeometry {
  const skirt = (
    top: number,
    bottom: number,
    height: number,
    middle: number,
    color: number,
  ) => {
    const cloth = tint(new CylinderGeometry(top, bottom, height, 8, 1, true), color)
      .scale(1, 1, 0.75)
      .translate(0, middle, 0);
    // The hem swings along with the feet; the waist stays put.
    const position = cloth.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const drop = Math.max(0.93 - position.getY(i), 0);
      const swing = pose.feet[0] * drop * position.getX(i) * 4;
      position.setZ(i, position.getZ(i) + swing);
    }
    return cloth;
  };
  return upperClothes(material, pose)
    .add(material, skirt(0.155, 0.225, 0.8, 0.53, WHITE))
    .add(material, skirt(0.226, 0.236, 0.09, 0.085, 0x969696))
    .add(material, box(0.13, 0.56, 0.02, 0xb4b4b4), [0.03, 1.14, 0.118], [0, 0, -0.42])
    .add(material, box(0.15, 0.72, 0.02, 0xb4b4b4), [0.12, 1.02, -0.125])
    .add(material, tint(new SphereGeometry(0.055, 6, 4), NEAR_BLACK), [0, 1.53, -0.125])
    .merge();
}
