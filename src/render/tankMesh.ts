import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { TankSkin, WeaponType } from '../sim/types';
import { getLoadedTankCatalog, HULL_TURRET_MOUNT_Y } from './tankCatalog';

export interface TankSharedAssets {
  paintRoughnessMap: THREE.CanvasTexture;
  rubberMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  fragMat: THREE.MeshStandardMaterial;
  contactShadowMat?: THREE.MeshBasicMaterial;
}

export interface TankVisual {
  root: THREE.Group;
  bodyTiltGroup: THREE.Group;
  turretGroup: THREE.Group;
  barrelGroup: THREE.Group;
  antennaTip: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  nitroFlames: THREE.Group;
  weaponBadges: Record<Exclude<WeaponType, 'normal' | 'shield'>, THREE.Object3D>;
  skinKey: string;
  wobblePhase: number;
  smokeTimer: number;
  prevSpeed: number;
  pitchAngle: number;
}

function makeMaterialPalette(skin: TankSkin, assets: TankSharedAssets) {
  const baseCol = new THREE.Color(skin.bodyHex);
  const darkCol = baseCol.clone().multiplyScalar(0.58);
  const lightCol = new THREE.Color(skin.accentHex);

  const mainMat = new THREE.MeshPhysicalMaterial({
    color: baseCol,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.34,
    metalness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
  });

  const darkMat = new THREE.MeshPhysicalMaterial({
    color: darkCol,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.44,
    metalness: 0.2,
    clearcoat: 0.45,
    clearcoatRoughness: 0.24,
  });

  const lightMat = new THREE.MeshPhysicalMaterial({
    color: lightCol,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.28,
    metalness: 0.24,
    clearcoat: 0.8,
    clearcoatRoughness: 0.14,
  });

  const detailsMat = new THREE.MeshStandardMaterial({
    color: '#2B3544',
    roughness: 0.42,
    metalness: 0.62,
  });

  return {
    Main: mainMat,
    Main_Dark: darkMat,
    Main_Light: lightMat,
    Main_Details: detailsMat,
    Wheels: assets.rubberMat,
  } as Record<string, THREE.Material>;
}

function applyPaletteToSubtree(obj: THREE.Object3D, palette: Record<string, THREE.Material>): void {
  obj.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;
    const remap = (m: THREE.Material): THREE.Material => {
      const key = m.name.split('.')[0] ?? 'Main_Details';
      return palette[key] ?? palette.Main_Details!;
    };
    if (Array.isArray(child.material)) {
      child.material = child.material.map(remap);
    } else if (child.material) {
      child.material = remap(child.material);
    }
  });
}

/**
 * Modular Real-3D Tank Builder (Quaternius CC0 GLB Hulls + Turrets + Guns + Tracks):
 * Used identically by BOTH the live Arena Renderer AND the Apple-Glass 3D Garage Turntable!
 */
export function buildTankMesh(
  skin: TankSkin,
  assets: TankSharedAssets,
  options: { showFloorRing?: boolean; showContactShadow?: boolean; scale?: number } = {},
): TankVisual {
  const showFloorRing = options.showFloorRing ?? true;
  const showContactShadow = options.showContactShadow ?? true;
  const scale = options.scale ?? 1.0;

  const root = new THREE.Group();

  if (showContactShadow && assets.contactShadowMat) {
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(54, 42), assets.contactShadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(1.5, 0.7, 1.5);
    root.add(shadowPlane);
  }

  if (showFloorRing) {
    const playerRing = new THREE.Mesh(
      new THREE.RingGeometry(24.5, 27.2, 32),
      new THREE.MeshBasicMaterial({
        color: skin.bodyHex,
        transparent: true,
        opacity: 0.46,
        depthWrite: false,
      }),
    );
    playerRing.rotation.x = -Math.PI / 2;
    playerRing.position.y = 0.85;
    root.add(playerRing);
  }

  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.scale.setScalar(scale);
  root.add(bodyTiltGroup);

  const palette = makeMaterialPalette(skin, assets);
  const catalog = getLoadedTankCatalog();

  const turretGroup = new THREE.Group();
  const barrelGroup = new THREE.Group();
  turretGroup.add(barrelGroup);

  const mountY = HULL_TURRET_MOUNT_Y[skin.hullStyle] ?? 8.5;
  turretGroup.position.set(0, mountY, 0);

  if (catalog) {
    // 1. Real 3D Hull GLB
    const hullClone = catalog.hulls[skin.hullStyle].clone(true);
    applyPaletteToSubtree(hullClone, palette);
    bodyTiltGroup.add(hullClone);

    // 2. Real 3D Tracks GLB (Standard / Wide All-Terrain / Armored Side-Skirts)
    const tracksClone = catalog.tracks[skin.trackStyle].clone(true);
    applyPaletteToSubtree(tracksClone, palette);
    bodyTiltGroup.add(tracksClone);

    // 3. Real 3D Turret + Separate Recoiling Gun GLB
    const turretBundle = catalog.turrets[skin.turretStyle].clone(true);
    applyPaletteToSubtree(turretBundle, palette);

    const gunMeshes: THREE.Object3D[] = [];
    turretBundle.traverse((child) => {
      if (child.name.toLowerCase().includes('gun')) {
        gunMeshes.push(child);
      }
    });
    turretGroup.add(turretBundle);
    turretGroup.updateMatrixWorld(true);
    for (const gm of gunMeshes) {
      barrelGroup.attach(gm);
    }
  } else {
    // Lightweight fallback only if called before catalog finishes loading
    const box = new THREE.Mesh(new RoundedBoxGeometry(38, 11, 24, 2, 2.5), palette.Main);
    box.position.y = 6.5;
    box.castShadow = true;
    bodyTiltGroup.add(box);
  }

  bodyTiltGroup.add(turretGroup);

  // Subtle glowing headlights on front glacis
  const headLampMat = new THREE.MeshStandardMaterial({
    color: '#FEFCE8',
    emissive: '#FDE047',
    emissiveIntensity: 2.6,
    roughness: 0.14,
  });
  for (const lz of [-8.2, 8.2]) {
    const hLamp = new THREE.Mesh(new THREE.SphereGeometry(1.6, 10, 8), headLampMat);
    hLamp.position.set(19.2, 7.6, lz);
    bodyTiltGroup.add(hLamp);
  }

  // Twin golden Turbo Afterburner flames (flare out of rear exhaust when boosted!)
  const nitroFlames = new THREE.Group();
  const outerFlameMat = new THREE.MeshStandardMaterial({
    color: '#FACC15',
    emissive: '#F59E0B',
    emissiveIntensity: 4.4,
    transparent: true,
    opacity: 0.92,
    roughness: 0.2,
  });
  const innerFlameMat = new THREE.MeshStandardMaterial({
    color: '#FEFCE8',
    emissive: '#FEF08A',
    emissiveIntensity: 5.2,
    roughness: 0.1,
  });
  for (const ez of [-6.2, 6.2]) {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(3.1, 17, 12), outerFlameMat);
    outer.rotation.z = Math.PI / 2;
    outer.position.set(-28.5, 6.8, ez);
    nitroFlames.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(1.6, 11, 10), innerFlameMat);
    inner.rotation.z = Math.PI / 2;
    inner.position.set(-25.5, 6.8, ez);
    nitroFlames.add(inner);
  }
  nitroFlames.visible = false;
  bodyTiltGroup.add(nitroFlames);

  // Sleek radio whip antenna (wobbles subtly with movement)
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.55, 11, 6), assets.rubberMat);
  stem.position.set(-6.5, 9.5, 4.8);
  turretGroup.add(stem);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), palette.Main_Light);
  antennaTip.position.set(-6.5, 15.2, 4.8);
  turretGroup.add(antennaTip);

  // Live mounted special-weapon indicator modules
  const laserBadge = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 10, 10),
    new THREE.MeshStandardMaterial({ color: '#FCA5A5', emissive: '#EF4444', emissiveIntensity: 3.4 }),
  );
  laserBadge.position.set(14, 5.5, 0);
  laserBadge.visible = false;
  barrelGroup.add(laserBadge);

  const homingBadge = new THREE.Mesh(
    new RoundedBoxGeometry(9.5, 5, 6.5, 2, 1.2),
    new THREE.MeshStandardMaterial({ color: '#F97316', emissive: '#EA580C', emissiveIntensity: 1.8 }),
  );
  homingBadge.position.set(0, 10.2, 6.2);
  homingBadge.visible = false;
  turretGroup.add(homingBadge);

  const gatlingBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(3.6, 3.6, 12, 12),
    new THREE.MeshStandardMaterial({ color: '#FACC15', metalness: 0.78, roughness: 0.2 }),
  );
  gatlingBadge.rotation.z = -Math.PI / 2;
  gatlingBadge.position.set(12, 4.2, 0);
  gatlingBadge.visible = false;
  barrelGroup.add(gatlingBadge);

  const fragBadge = new THREE.Mesh(new THREE.SphereGeometry(4.2, 12, 10), assets.fragMat);
  fragBadge.position.set(0, 12.2, 0);
  fragBadge.visible = false;
  turretGroup.add(fragBadge);

  const mineBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 4.6, 2.8, 12),
    new THREE.MeshStandardMaterial({ color: '#475569', emissive: '#EF4444', emissiveIntensity: 2.2 }),
  );
  mineBadge.position.set(-7, 9.5, 0);
  mineBadge.visible = false;
  turretGroup.add(mineBadge);

  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(28.5, 24, 18),
    new THREE.MeshPhysicalMaterial({
      color: '#38BDF8',
      emissive: '#0284C7',
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.1,
      depthWrite: false,
    }),
  );
  shieldMesh.position.y = 13;
  shieldMesh.visible = false;
  root.add(shieldMesh);

  return {
    root,
    bodyTiltGroup,
    turretGroup,
    barrelGroup,
    antennaTip,
    shieldMesh,
    nitroFlames,
    weaponBadges: {
      laser: laserBadge,
      homing: homingBadge,
      gatling: gatlingBadge,
      frag: fragBadge,
      mine: mineBadge,
    },
    skinKey: `${skin.colorId}|${skin.hullStyle}|${skin.turretStyle}|${skin.trackStyle}|${skin.decal}`,
    wobblePhase: 0,
    smokeTimer: 0,
    prevSpeed: 0,
    pitchAngle: 0,
  };
}
