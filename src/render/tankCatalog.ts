import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { HullStyle, TrackStyle, TurretStyle } from '../sim/types';

export interface ModularTankCatalog {
  hulls: Record<HullStyle, THREE.Group>;
  turrets: Record<TurretStyle, THREE.Group>;
  tracks: Record<TrackStyle, THREE.Group>;
}

/** Exact turret-ring mounting Y height (in game units) for each Blender-refined modular hull mesh. */
export const HULL_TURRET_MOUNT_Y: Record<HullStyle, number> = {
  classic: 8.29,
  heavy: 11.47,
  assault: 9.28,
  modern: 9.45,
};

let cachedCatalog: ModularTankCatalog | null = null;
let loadingPromise: Promise<ModularTankCatalog> | null = null;

async function loadGlb(loader: GLTFLoader, url: string): Promise<THREE.Group> {
  const gltf = await loader.loadAsync(url);
  return gltf.scene;
}

/**
 * Preloads all 11 real CC0 Quaternius modular 3D tank GLBs in parallel (4 hulls, 4 turrets+guns, 3 tracks).
 * Uses relative `./models/tanks/...` paths so it works seamlessly on both localhost and GitHub Pages.
 */
export function preloadTankCatalog(): Promise<ModularTankCatalog> {
  if (cachedCatalog) return Promise.resolve(cachedCatalog);
  if (loadingPromise) return loadingPromise;

  const loader = new GLTFLoader();
  const base = './models/tanks';

  loadingPromise = Promise.all([
    loadGlb(loader, `${base}/hull_classic.glb`),
    loadGlb(loader, `${base}/hull_heavy.glb`),
    loadGlb(loader, `${base}/hull_assault.glb`),
    loadGlb(loader, `${base}/hull_modern.glb`),
    loadGlb(loader, `${base}/turret_classic.glb`),
    loadGlb(loader, `${base}/turret_heavy.glb`),
    loadGlb(loader, `${base}/turret_assault.glb`),
    loadGlb(loader, `${base}/turret_modern.glb`),
    loadGlb(loader, `${base}/tracks_standard.glb`),
    loadGlb(loader, `${base}/tracks_wide.glb`),
    loadGlb(loader, `${base}/tracks_armored.glb`),
  ]).then(
    ([
      hullClassic,
      hullHeavy,
      hullAssault,
      hullModern,
      turretClassic,
      turretHeavy,
      turretAssault,
      turretModern,
      tracksStandard,
      tracksWide,
      tracksArmored,
    ]) => {
      cachedCatalog = {
        hulls: {
          classic: hullClassic,
          heavy: hullHeavy,
          assault: hullAssault,
          modern: hullModern,
        },
        turrets: {
          classic: turretClassic,
          heavy: turretHeavy,
          assault: turretAssault,
          modern: turretModern,
        },
        tracks: {
          standard: tracksStandard,
          wide: tracksWide,
          armored: tracksArmored,
        },
      };
      return cachedCatalog;
    },
  );

  return loadingPromise;
}

export function getLoadedTankCatalog(): ModularTankCatalog | null {
  return cachedCatalog;
}
