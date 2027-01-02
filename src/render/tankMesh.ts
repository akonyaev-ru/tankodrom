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

  // Subtle glowing headlights with armored chrome bezels on front glacis
  const headLampMat = new THREE.MeshStandardMaterial({
    color: '#FEFCE8',
    emissive: '#FDE047',
    emissiveIntensity: 2.6,
    roughness: 0.14,
  });
  for (const lz of [-8.2, 8.2]) {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.2, 1.4, 12), palette.Main_Details);
    bezel.rotation.z = Math.PI / 2;
    bezel.position.set(18.6, 7.6, lz);
    bodyTiltGroup.add(bezel);

    const hLamp = new THREE.Mesh(new THREE.SphereGeometry(1.55, 10, 8), headLampMat);
    hLamp.position.set(19.4, 7.6, lz);
    bodyTiltGroup.add(hLamp);
  }

  // ==================== HULL-SPECIFIC 3D HARDWARE DETAILS ====================
  if (skin.hullStyle === 'classic') {
    // Rear fuel jerrycans + chrome tow shackles
    for (const tz of [-5.8, 5.8]) {
      const hook = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.4, 8, 12), assets.chromeMat);
      hook.position.set(19.6, 4.8, tz);
      bodyTiltGroup.add(hook);
    }
    for (const jz of [-5.5, 5.5]) {
      const can = new THREE.Mesh(new RoundedBoxGeometry(3.2, 4.8, 4.6, 1, 0.6), palette.Main_Dark);
      can.position.set(-19.2, 8.6, jz);
      can.castShadow = true;
      bodyTiltGroup.add(can);
    }
  } else if (skin.hullStyle === 'heavy') {
    // Heavy front ERA reactive armor blocks + reinforced steel ramming bumper!
    const bumper = new THREE.Mesh(new RoundedBoxGeometry(2.4, 3.2, 23.5, 1, 0.7), palette.Main_Details);
    bumper.position.set(20.6, 4.6, 0);
    bumper.castShadow = true;
    bodyTiltGroup.add(bumper);

    for (const ez of [-6.8, -2.3, 2.3, 6.8]) {
      const era = new THREE.Mesh(new RoundedBoxGeometry(3.2, 2.4, 3.8, 1, 0.5), palette.Main_Light);
      era.position.set(17.2, 9.6, ez);
      era.rotation.z = -0.38;
      era.castShadow = true;
      bodyTiltGroup.add(era);
    }
    // Dual turret smoke-grenade launcher banks
    for (const sz of [-7.5, 7.5]) {
      for (let g = 0; g < 3; g++) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.75, 3.2, 8), palette.Main_Details);
        tube.rotation.z = -0.6;
        tube.position.set(2.5 + g * 1.4, 6.8, sz);
        turretGroup.add(tube);
      }
    }
  } else if (skin.hullStyle === 'assault') {
    // Sleek twin turbocharger intake scoops + glowing rear boost thruster nozzles!
    const glowVentMat = new THREE.MeshStandardMaterial({
      color: '#FEF3C7',
      emissive: '#F59E0B',
      emissiveIntensity: 2.2,
      roughness: 0.18,
    });
    for (const sz of [-5.8, 5.8]) {
      const scoop = new THREE.Mesh(new RoundedBoxGeometry(9.5, 3.2, 4.2, 2, 0.9), palette.Main_Light);
      scoop.position.set(-10.5, 10.6, sz);
      scoop.castShadow = true;
      bodyTiltGroup.add(scoop);

      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.6, 3.8, 12), assets.chromeMat);
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(-20.4, 6.8, sz);
      bodyTiltGroup.add(nozzle);

      const core = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.6, 10), glowVentMat);
      core.rotation.z = Math.PI / 2;
      core.position.set(-22.2, 6.8, sz);
      bodyTiltGroup.add(core);
    }
  } else if (skin.hullStyle === 'modern') {
    // Tactical laser optics pod with glowing cyan sensor + rear turret bustle rack!
    const cyanLensMat = new THREE.MeshStandardMaterial({
      color: '#E0F2FE',
      emissive: '#06B6D4',
      emissiveIntensity: 3.0,
      roughness: 0.1,
    });
    const pod = new THREE.Mesh(new RoundedBoxGeometry(5.5, 3.4, 4.4, 1, 0.7), palette.Main_Details);
    pod.position.set(4.5, 7.6, -6.2);
    pod.castShadow = true;
    turretGroup.add(pod);

    const lens = new THREE.Mesh(new THREE.SphereGeometry(1.3, 10, 8), cyanLensMat);
    lens.position.set(7.2, 7.6, -6.2);
    turretGroup.add(lens);

    const bustle = new THREE.Mesh(new RoundedBoxGeometry(6.5, 3.8, 13.5, 1, 0.7), palette.Main_Dark);
    bustle.position.set(-9.5, 5.2, 0);
    bustle.castShadow = true;
    turretGroup.add(bustle);
  }

  // ==================== TURRET-SPECIFIC 3D BARREL DETAILS ====================
  if (skin.turretStyle === 'heavy') {
    const heavyBrake = new THREE.Mesh(new RoundedBoxGeometry(4.6, 4.2, 5.2, 1, 0.8), palette.Main_Details);
    heavyBrake.position.set(27.5, 2.4, 0);
    heavyBrake.castShadow = true;
    barrelGroup.add(heavyBrake);
  } else if (skin.turretStyle === 'assault') {
    // Rapid-fire ammo drum + cooling shroud collars
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 4.6, 14), palette.Main_Details);
    drum.rotation.x = Math.PI / 2;
    drum.position.set(2, 5.6, 6.2);
    drum.castShadow = true;
    turretGroup.add(drum);
  } else if (skin.turretStyle === 'modern') {
    // Thermal sniper barrel sleeve + red laser designator diode
    const laserDotMat = new THREE.MeshStandardMaterial({
      color: '#FECACA',
      emissive: '#EF4444',
      emissiveIntensity: 3.4,
      roughness: 0.12,
    });
    const designator = new THREE.Mesh(new THREE.SphereGeometry(1.15, 8, 8), laserDotMat);
    designator.position.set(16.5, 4.8, 2.8);
    barrelGroup.add(designator);
  }

  // ==================== TRACK-SPECIFIC 3D DETAILS ====================
  if (skin.trackStyle === 'armored') {
    // Bolted ERA blocks along both armored side-skirts
    for (const side of [-1, 1] as const) {
      for (const bx of [-12, -4, 4, 12]) {
        const plate = new THREE.Mesh(new RoundedBoxGeometry(6.4, 3.6, 1.2, 1, 0.35), palette.Main_Details);
        plate.position.set(bx, 5.2, side * 15.8);
        bodyTiltGroup.add(plate);
      }
    }
  } else if (skin.trackStyle === 'wide') {
    // Rugged chrome drive-sprocket hubcaps on outer wide tracks
    for (const side of [-1, 1] as const) {
      for (const wx of [-15.5, 15.5]) {
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 1.0, 12), assets.chromeMat);
        hub.rotation.x = Math.PI / 2;
        hub.position.set(wx, 4.0, side * 15.6);
        bodyTiltGroup.add(hub);
      }
    }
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
