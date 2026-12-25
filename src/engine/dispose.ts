import { InstancedMesh, Light, Material, Object3D, Texture } from "three";

/** Frees every GPU resource reachable from `root` and empties it. */
export function disposeObject3D(root: Object3D): void {
  const materials = new Set<Material>();
  root.traverse((object) => {
    const { geometry, material } = object as Partial<{
      geometry: { dispose(): void };
      material: Material | Material[];
    }>;
    geometry?.dispose();
    if (material) [material].flat().forEach((m) => materials.add(m));
    if (object instanceof InstancedMesh) object.dispose();
    if (object instanceof Light) object.dispose();
  });
  for (const material of materials) {
    for (const value of Object.values(material))
      if (value instanceof Texture) value.dispose();
    material.dispose();
  }
  root.clear();
}
