import {
  BufferGeometry,
  Euler,
  Material,
  Matrix4,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Vec3 = readonly [number, number, number];

/**
 * Collects many small procedural parts and merges them into one mesh per
 * material, keeping detailed models down to a handful of draw calls.
 */
export class MeshBatcher {
  /** Parent transform for parts added next, e.g. the building being built. */
  readonly frame = new Matrix4();

  private readonly parts = new Map<Material, BufferGeometry[]>();

  add(
    material: Material,
    geometry: BufferGeometry,
    position: Vec3 = [0, 0, 0],
    rotation: Vec3 = [0, 0, 0],
    scale: Vec3 = [1, 1, 1],
  ): this {
    // Merging needs matching layouts, and primitives mix indexed/non-indexed.
    let part = geometry;
    if (geometry.index) {
      part = geometry.toNonIndexed();
      geometry.dispose();
    }
    part.applyMatrix4(
      new Matrix4().compose(
        new Vector3(...position),
        new Quaternion().setFromEuler(new Euler(...rotation)),
        new Vector3(...scale),
      ).premultiply(this.frame),
    );
    const list = this.parts.get(material);
    if (list) list.push(part);
    else this.parts.set(material, [part]);
    return this;
  }

  /** Merges everything into one geometry, whatever the material: for instancing. */
  merge(): BufferGeometry {
    const geometries = [...this.parts.values()].flat();
    const merged = mergeGeometries(geometries);
    geometries.forEach((geometry) => geometry.dispose());
    this.parts.clear();
    return merged;
  }

  /** Merges everything added so far into meshes parented to `target`. */
  build(target: Object3D, castShadow = true): void {
    for (const [material, geometries] of this.parts) {
      const mesh = new Mesh(mergeGeometries(geometries), material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      target.add(mesh);
      geometries.forEach((geometry) => geometry.dispose());
    }
    this.parts.clear();
  }
}
