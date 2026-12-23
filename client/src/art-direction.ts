import * as THREE from 'three';

/** Warm island masonry/wood, cool equipment, restrained amber navigation accents. */
export const ISLAND_STYLE = {
  sand: 0xe3cc96, grass: 0x78a048, stone: 0xa0988a, stoneEdge: 0xc4baa5,
  // steel/dark/rubber/wood/brass are shared with the weapon and kit models: keep stable.
  wood: 0x88684b, woodEdge: 0xc29a66, steel: 0x71858b, dark: 0x35464c,
  rubber: 0x303b36, brass: 0xc5a469, trail: 0xc2a674,
} as const;

export function islandMaterial(kind: 'stone' | 'wood' | 'steel' | 'dark' | 'rubber' | 'brass'): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: ISLAND_STYLE[kind],
    roughness: kind === 'steel' ? 0.48 : kind === 'brass' ? 0.42 : 0.9,
    metalness: kind === 'steel' ? 0.35 : kind === 'brass' ? 0.5 : 0,
  });
}
