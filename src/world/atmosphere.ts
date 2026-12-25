import { Vector3 } from "three";

/** Shared golden-hour colours, so sky, fog and lake reflections agree. */
export const HAZE = 0xe9b27c;
export const SKY_MIDDLE = 0xd9b99a;
export const SKY_ZENITH = 0x6f95bd;

/** Toward the sun: low in the south-west. With +Z as north, west is +X. */
export const SUN_DIRECTION: Readonly<Vector3> = new Vector3(
  60,
  33,
  -24,
).normalize();
