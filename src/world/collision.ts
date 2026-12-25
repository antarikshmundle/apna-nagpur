import type { Scooter } from "@/entities/Scooter";
import type { BoxCollider, Collider } from "@/types";

/** Scratch result, reused so collision checks never allocate. */
const local = { x: 0, z: 0 };

/** Converts a world point into a box's own axes. */
export function toLocal(box: BoxCollider, x: number, z: number) {
  const sin = Math.sin(box.yaw);
  const cos = Math.cos(box.yaw);
  const dx = x - box.x;
  const dz = z - box.z;
  local.x = dx * cos - dz * sin;
  local.z = dx * sin + dz * cos;
  return local;
}

export interface Contact {
  /** Unit normal, pointing from the obstacle to the circle. */
  nx: number;
  nz: number;
  depth: number;
}

const contact: Contact = { nx: 0, nz: 0, depth: 0 };

/**
 * Tests a circle against one obstacle. The result is reused by the next call,
 * so read it straight away.
 */
export function findContact(
  x: number,
  z: number,
  radius: number,
  collider: Collider,
): Readonly<Contact> | null {
  const dx = x - collider.x;
  const dz = z - collider.z;
  if ("radius" in collider) {
    const reach = collider.radius + radius;
    const distanceSq = dx * dx + dz * dz;
    if (distanceSq >= reach * reach || distanceSq === 0) return null;
    const distance = Math.sqrt(distanceSq);
    contact.nx = dx / distance;
    contact.nz = dz / distance;
    contact.depth = reach - distance;
    return contact;
  }

  const { halfX, halfZ, yaw } = collider;
  // Cheap reject before any trigonometry.
  const broad = halfX + halfZ + radius;
  if (Math.abs(dx) > broad || Math.abs(dz) > broad) return null;

  const { x: lx, z: lz } = toLocal(collider, x, z);
  const gapX = lx - Math.min(Math.max(lx, -halfX), halfX);
  const gapZ = lz - Math.min(Math.max(lz, -halfZ), halfZ);
  let nx = 0;
  let nz = 0;
  if (gapX === 0 && gapZ === 0) {
    // Centre is inside the box: leave through the nearest face.
    const toX = halfX - Math.abs(lx);
    const toZ = halfZ - Math.abs(lz);
    if (toX < toZ) nx = lx < 0 ? -1 : 1;
    else nz = lz < 0 ? -1 : 1;
    contact.depth = Math.min(toX, toZ) + radius;
  } else {
    const gap = Math.hypot(gapX, gapZ);
    if (gap >= radius) return null;
    nx = gapX / gap;
    nz = gapZ / gap;
    contact.depth = radius - gap;
  }
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  contact.nx = nx * cos + nz * sin;
  contact.nz = nz * cos - nx * sin;
  return contact;
}

/**
 * Pushes the scooter out of every obstacle it overlaps. Returns the hardest
 * closing speed, or 0 if nothing was hit.
 */
export function collideScooter(
  scooter: Scooter,
  colliders: readonly Collider[],
): number {
  let hardest = 0;
  const { position, radius } = scooter;
  for (const collider of colliders) {
    const hit = findContact(position.x, position.z, radius, collider);
    if (!hit) continue;
    const impact = scooter.resolveContact(hit.nx, hit.nz, hit.depth);
    hardest = Math.max(hardest, impact);
  }
  return hardest;
}

/** Distance along a unit ray to the first tall box, or `maxDistance`. */
export function castToTallBoxes(
  boxes: readonly BoxCollider[],
  x: number,
  z: number,
  dirX: number,
  dirZ: number,
  maxDistance: number,
): number {
  let nearest = maxDistance;
  for (const box of boxes) {
    const reach = box.halfX + box.halfZ + maxDistance;
    if (Math.abs(x - box.x) > reach || Math.abs(z - box.z) > reach) continue;
    const { x: ox, z: oz } = toLocal(box, x, z);
    const sin = Math.sin(box.yaw);
    const cos = Math.cos(box.yaw);
    const dx = dirX * cos - dirZ * sin;
    const dz = dirX * sin + dirZ * cos;
    // Slab test; dividing by zero gives infinities, which compare correctly.
    const ax = (-box.halfX - ox) / dx;
    const bx = (box.halfX - ox) / dx;
    const az = (-box.halfZ - oz) / dz;
    const bz = (box.halfZ - oz) / dz;
    const enter = Math.max(Math.min(ax, bx), Math.min(az, bz));
    const exit = Math.min(Math.max(ax, bx), Math.max(az, bz));
    if (enter <= exit && enter > 0 && enter < nearest) nearest = enter;
  }
  return nearest;
}
