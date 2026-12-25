import {
  Line,
  Mesh,
  Points,
  Sprite,
  type Camera,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";

/** Objects drawn between two breaths, so that the page stays responsive. */
const BATCH = 40;
/** Carry on regardless if the driver never reports its shaders as ready. */
const COMPILE_TIMEOUT_MS = 5000;

const pause = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Draws every object once, wherever it is and even if it is hidden for now.
 * All shaders get compiled and all geometry and textures uploaded while the
 * loading screen is up, instead of on the frame where each first appears.
 */
export async function warmUp(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  isCancelled: () => boolean,
): Promise<void> {
  const hidden: Object3D[] = [];
  const drawn: { object: Object3D; visible: boolean; culled: boolean }[] = [];
  scene.traverse((object) => {
    const { visible, frustumCulled: culled } = object;
    if (isDrawable(object)) drawn.push({ object, visible, culled });
    else if (!visible) hidden.push(object);
  });
  const { style } = renderer.domElement;
  // The half-drawn city would flash behind the title.
  style.visibility = "hidden";
  try {
    // Lights have to be on, as their number is part of every shader.
    for (const object of hidden) object.visible = true;
    await Promise.race([
      renderer.compileAsync(scene, camera),
      pause(COMPILE_TIMEOUT_MS),
    ]);
    for (const { object } of drawn) object.visible = object.frustumCulled = false;
    for (let i = 0; i < drawn.length && !isCancelled(); i += BATCH) {
      const batch = drawn.slice(i, i + BATCH);
      for (const { object } of batch) object.visible = true;
      renderer.render(scene, camera);
      for (const { object } of batch) object.visible = false;
      await pause();
    }
    // Uploads are queued; let them finish before the first real frame.
    if (!isCancelled()) renderer.getContext().finish();
  } finally {
    for (const object of hidden) object.visible = false;
    for (const { object, visible, culled } of drawn) {
      object.visible = visible;
      object.frustumCulled = culled;
    }
    style.visibility = "";
  }
}

function isDrawable(object: Object3D): boolean {
  return (
    object instanceof Mesh ||
    object instanceof Points ||
    object instanceof Line ||
    object instanceof Sprite
  );
}
