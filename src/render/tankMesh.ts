import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { TankSkin, WeaponType } from '../sim/types';
import { getLoadedTankCatalog, HULL_TURRET_MOUNT_Y } from './tankCatalog';
import { computeTankStats } from '../sim/tankStats';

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
  hpBarGroup: THREE.Group;
  hpBarBg: THREE.Mesh;
  hpPips: THREE.Mesh[];
  hpLastKey: string;
  paintMats: THREE.MeshPhysicalMaterial[];
  weaponBadges: Record<Exclude<WeaponType, 'normal' | 'shield'>, THREE.Object3D>;
  skinKey: string;
  wobblePhase: number;
  smokeTimer: number;
  damageSmokeTimer: number;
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
    roughness: 0.36,
    metalness: 0.22,
    clearcoat: 0.42,
    clearcoatRoughness: 0.22,
  });

  const darkMat = new THREE.MeshPhysicalMaterial({
    color: darkCol,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.48,
    metalness: 0.28,
    clearcoat: 0.26,
    clearcoatRoughness: 0.30,
  });

  const lightMat = new THREE.MeshPhysicalMaterial({
    color: lightCol,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.32,
    metalness: 0.24,
    clearcoat: 0.48,
    clearcoatRoughness: 0.20,
  });

  const detailsMat = new THREE.MeshStandardMaterial({
    color: '#2A323F',
    roughness: 0.36,
    metalness: 0.72,
  });

  const opticsMat = new THREE.MeshStandardMaterial({
    color: '#38BDF8',
    emissive: '#0EA5E9',
    emissiveIntensity: 1.85,
    roughness: 0.08,
    metalness: 0.25,
  });

  return {
    Main: mainMat,
    Main_Dark: darkMat,
    Main_Light: lightMat,
    Main_Details: detailsMat,
    Wheels: assets.rubberMat,
    Optics: opticsMat,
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
  options: { showFloorRing?: boolean; showContactShadow?: boolean; showHpBar?: boolean; scale?: number } = {},
): TankVisual {
  const showFloorRing = options.showFloorRing ?? true;
  const showContactShadow = options.showContactShadow ?? true;
  const showHpBar = options.showHpBar ?? false;
  const stats = computeTankStats(skin);
  const scale = (options.scale ?? 1.0) * stats.visualScale;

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

    const gunRoots: THREE.Object3D[] = [];
    turretBundle.traverse((child) => {
      if (child.name.toLowerCase().includes('gun')) {
        const hasGunAncestor = gunRoots.some((anc) => {
          let p = child.parent;
          while (p) {
            if (p === anc) return true;
            p = p.parent;
          }
          return false;
        });
        if (!hasGunAncestor) gunRoots.push(child);
      }
    });
    turretGroup.add(turretBundle);
    turretGroup.updateMatrixWorld(true);
    for (const gm of gunRoots) {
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

  // Twin golden Turbo Afterburner flames (flare out of rear exhausts only when Turbo boost is active)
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
  for (const ez of [-5.6, 5.6]) {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(2.8, 16, 12), outerFlameMat);
    outer.rotation.z = Math.PI / 2;
    outer.position.set(-26.8, 5.8, ez);
    nitroFlames.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(1.4, 10, 10), innerFlameMat);
    inner.rotation.z = Math.PI / 2;
    inner.position.set(-24.0, 5.8, ez);
    nitroFlames.add(inner);
  }
  nitroFlames.visible = false;
  bodyTiltGroup.add(nitroFlames);

  // Ultra-slim tactical whip aerial (subtle metallic rod; preserves dynamic motion wobble without cluttering real models)
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 7.5, 6), palette.Main_Details);
  stem.position.set(-6.5, 6.2, 4.6);
  turretGroup.add(stem);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), palette.Main_Light);
  antennaTip.position.set(-6.5, 10.1, 4.6);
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

  // Floating camera-facing 3D HP armor bar (counter-rotated in renderer so it always sits horizontally)
  const hpBarGroup = new THREE.Group();
  hpBarGroup.position.set(0, 32, 0);
  hpBarGroup.visible = showHpBar;

  const hpBarPivot = new THREE.Group();
  hpBarPivot.position.set(0, 0, -24);
  hpBarPivot.rotation.x = -Math.PI / 2 + 0.36;
  hpBarGroup.add(hpBarPivot);

  const hpBarBg = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 7.2),
    new THREE.MeshBasicMaterial({
      color: '#0F172A',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    }),
  );
  hpBarBg.renderOrder = 20;
  hpBarPivot.add(hpBarBg);

  const hpPips: THREE.Mesh[] = [];
  const pipGeo = new THREE.PlaneGeometry(7.6, 3.8);
  for (let i = 0; i < 4; i++) {
    const pip = new THREE.Mesh(
      pipGeo,
      new THREE.MeshBasicMaterial({
        color: '#22C55E',
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
      }),
    );
    pip.position.z = 0.2;
    pip.renderOrder = 21;
    hpBarPivot.add(pip);
    hpPips.push(pip);
  }
  root.add(hpBarGroup);

  const paintMats = [palette.Main, palette.Main_Light, palette.Main_Dark].filter(
    (m): m is THREE.MeshPhysicalMaterial => m instanceof THREE.MeshPhysicalMaterial,
  );

  return {
    root,
    bodyTiltGroup,
    turretGroup,
    barrelGroup,
    antennaTip,
    shieldMesh,
    nitroFlames,
    hpBarGroup,
    hpBarBg,
    hpPips,
    hpLastKey: '',
    paintMats,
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
    damageSmokeTimer: 0,
    prevSpeed: 0,
    pitchAngle: 0,
  };
}
