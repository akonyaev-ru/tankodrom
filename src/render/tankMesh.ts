import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { TankSkin, WeaponType } from '../sim/types';
import { createTankDecalTexture } from './textures';

export interface TankSharedAssets {
  hullGeo: THREE.ExtrudeGeometry;
  paintRoughnessMap: THREE.CanvasTexture;
  rubberMat: THREE.MeshStandardMaterial;
  treadPadMat: THREE.MeshStandardMaterial;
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

export function createTankHullGeometry(): THREE.ExtrudeGeometry {
  const hullShape = new THREE.Shape();
  const hw = 18;
  const hh = 11.5;
  const cr = 4.5;
  hullShape.moveTo(-hw + cr, -hh);
  hullShape.lineTo(hw - cr, -hh);
  hullShape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  hullShape.lineTo(hw, hh - cr);
  hullShape.quadraticCurveTo(hw, hh, hw - cr, hh);
  hullShape.lineTo(-hw + cr, hh);
  hullShape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  hullShape.lineTo(-hw, -hh + cr);
  hullShape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);

  const geo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 8.2,
    bevelEnabled: true,
    bevelThickness: 2.3,
    bevelSize: 2.1,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 6.2, 0);
  return geo;
}

/**
 * Shared 3D die-cast tank builder used by BOTH the live Arena Renderer
 * AND the interactive 3D Garage Turntable Preview (100% visual parity).
 */
export function buildTankMesh(
  skin: TankSkin,
  assets: TankSharedAssets,
  options: { showFloorRing?: boolean; showContactShadow?: boolean; scale?: number } = {},
): TankVisual {
  const showFloorRing = options.showFloorRing ?? true;
  const showContactShadow = options.showContactShadow ?? true;
  const scale = options.scale ?? 1.06;

  const root = new THREE.Group();

  if (showContactShadow && assets.contactShadowMat) {
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(54, 44), assets.contactShadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(2.5, 0.7, 2.5);
    root.add(shadowPlane);
  }

  if (showFloorRing) {
    const playerRing = new THREE.Mesh(
      new THREE.RingGeometry(24, 27, 32),
      new THREE.MeshBasicMaterial({
        color: skin.bodyHex,
        transparent: true,
        opacity: 0.52,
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

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: skin.bodyHex,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.24,
    metalness: 0.14,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const turretMat = new THREE.MeshPhysicalMaterial({
    color: skin.turretHex,
    roughnessMap: assets.paintRoughnessMap,
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: 0.95,
    clearcoatRoughness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: skin.accentHex,
    roughness: 0.26,
    metalness: 0.22,
  });

  // Sculpted rubber treads with individual molded pads, chrome road wheels & curved fenders
  const ribGeo = new THREE.BoxGeometry(2.4, 1.5, 8.6);
  for (const side of [-1, 1] as const) {
    const tread = new THREE.Mesh(new RoundedBoxGeometry(40, 9.2, 8.2, 3, 3.2), assets.rubberMat);
    tread.position.set(0, 4.9, side * 13.8);
    tread.castShadow = true;
    tread.receiveShadow = true;
    bodyTiltGroup.add(tread);

    for (const rx of [-15, -9, -3, 3, 9, 15]) {
      const rib = new THREE.Mesh(ribGeo, assets.treadPadMat);
      rib.position.set(rx, 9.6, side * 13.8);
      bodyTiltGroup.add(rib);
    }

    const fender = new THREE.Mesh(new RoundedBoxGeometry(36, 2.8, 7.6, 2, 1.2), bodyMat);
    fender.position.set(0, 10.6, side * 12.6);
    fender.castShadow = true;
    bodyTiltGroup.add(fender);

    for (const wx of [-12.5, 0, 12.5]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 8.9, 14), assets.chromeMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 4.5, side * 13.8);
      bodyTiltGroup.add(wheel);
    }
  }

  // Smooth chamfered die-cast hull
  const hull = new THREE.Mesh(assets.hullGeo, bodyMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  bodyTiltGroup.add(hull);

  // Blooming warm headlights & red tail lights
  const headLampMat = new THREE.MeshStandardMaterial({
    color: '#FEFCE8',
    emissive: '#FDE047',
    emissiveIntensity: 2.8,
    roughness: 0.14,
  });
  const tailLampMat = new THREE.MeshStandardMaterial({
    color: '#FECACA',
    emissive: '#EF4444',
    emissiveIntensity: 2.2,
    roughness: 0.18,
  });
  for (const lz of [-7.2, 7.2]) {
    const hLamp = new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), headLampMat);
    hLamp.position.set(19.5, 11.4, lz);
    bodyTiltGroup.add(hLamp);

    const tLamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 3.8), tailLampMat);
    tLamp.position.set(-19.5, 11.2, lz);
    bodyTiltGroup.add(tLamp);
  }

  // Rear engine louvers + stowage box + twin chrome exhausts
  const grille = new THREE.Mesh(new RoundedBoxGeometry(7.5, 1.8, 15, 2, 0.5), assets.rubberMat);
  grille.position.set(-12, 16.5, 0);
  bodyTiltGroup.add(grille);

  const stowage = new THREE.Mesh(new RoundedBoxGeometry(4.5, 4.5, 9, 2, 1), accentMat);
  stowage.position.set(-17.8, 14.5, 0);
  stowage.castShadow = true;
  bodyTiltGroup.add(stowage);

  for (const ez of [-6.4, 6.4]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 6.2, 10), assets.chromeMat);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(-20.4, 10.6, ez);
    bodyTiltGroup.add(pipe);
  }

  // Twin Turbo Afterburner flames (vivid golden-amber outer + white-hot core when boosted!)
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
  for (const ez of [-6.4, 6.4]) {
    const outer = new THREE.Mesh(new THREE.ConeGeometry(3.2, 17, 12), outerFlameMat);
    outer.rotation.z = Math.PI / 2;
    outer.position.set(-31, 10.6, ez);
    nitroFlames.add(outer);

    const inner = new THREE.Mesh(new THREE.ConeGeometry(1.7, 11, 10), innerFlameMat);
    inner.rotation.z = Math.PI / 2;
    inner.position.set(-28, 10.6, ez);
    nitroFlames.add(inner);
  }
  nitroFlames.visible = false;
  bodyTiltGroup.add(nitroFlames);

  // Top decal sticker
  const decalTex = createTankDecalTexture(skin.decal, skin.accentHex);
  if (decalTex) {
    const decalPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(11, 11),
      new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false }),
    );
    decalPlane.rotation.x = -Math.PI / 2;
    decalPlane.rotation.z = -Math.PI / 2;
    decalPlane.position.set(-11.8, 17.6, 0);
    bodyTiltGroup.add(decalPlane);
  }

  // Sculpted turret (4 styles)
  const turretGroup = new THREE.Group();
  turretGroup.position.set(1.5, 16.6, 0);
  bodyTiltGroup.add(turretGroup);

  if (skin.turretStyle === 'heavy') {
    const base = new THREE.Mesh(new RoundedBoxGeometry(21, 10.6, 19.5, 3, 3.4), turretMat);
    base.position.y = 4.6;
    base.castShadow = true;
    turretGroup.add(base);
    const cupola = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 5.2, 2.8, 16), accentMat);
    cupola.position.set(-3, 10.6, -2.5);
    turretGroup.add(cupola);
  } else if (skin.turretStyle === 'buggy') {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(10.8, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      turretMat,
    );
    dome.scale.set(1.25, 0.9, 1.0);
    dome.castShadow = true;
    turretGroup.add(dome);
    const wing = new THREE.Mesh(new RoundedBoxGeometry(5, 2.4, 21, 2, 0.8), accentMat);
    wing.position.set(-14, 2.8, 0);
    turretGroup.add(wing);
  } else {
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(9.2, 11.9, 8.8, 26), turretMat);
    dome.position.y = 4.2;
    dome.castShadow = true;
    turretGroup.add(dome);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(9.3, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.44),
      turretMat,
    );
    cap.position.y = 7.6;
    turretGroup.add(cap);
    const hatch = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.8, 2.5, 16), accentMat);
    hatch.position.set(-2.2, 11.5, -2.2);
    turretGroup.add(hatch);
  }

  const mantlet = new THREE.Mesh(new RoundedBoxGeometry(5.5, 6.2, 9.5, 2, 1.8), accentMat);
  mantlet.position.set(9.2, 4.8, 0);
  turretGroup.add(mantlet);

  // Spring antenna
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 13, 6), assets.rubberMat);
  stem.position.set(-6.5, 14.5, 5.5);
  turretGroup.add(stem);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(2.3, 12, 10), accentMat);
  antennaTip.position.set(-6.5, 21.5, 5.5);
  turretGroup.add(antennaTip);

  // Recoiling barrel group
  const barrelGroup = new THREE.Group();
  barrelGroup.position.set(8.5, 4.8, 0);
  turretGroup.add(barrelGroup);

  const addBarrel = (zOff: number, rad: number, len: number) => {
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.38, rad * 1.44, 4.2, 14), assets.chromeMat);
    collar.rotation.z = -Math.PI / 2;
    collar.position.set(3.2, 0, zOff);
    barrelGroup.add(collar);

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 1.18, len, 16), turretMat);
    tube.rotation.z = -Math.PI / 2;
    tube.position.set(len * 0.5, 0, zOff);
    tube.castShadow = true;
    barrelGroup.add(tube);

    const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.46, rad * 1.32, 4.2, 16), assets.rubberMat);
    muzzle.rotation.z = -Math.PI / 2;
    muzzle.position.set(len + 0.8, 0, zOff);
    barrelGroup.add(muzzle);
  };

  if (skin.turretStyle === 'twin') {
    addBarrel(-3.5, 2.1, 19);
    addBarrel(3.5, 2.1, 19);
  } else if (skin.turretStyle === 'heavy') {
    addBarrel(0, 3.4, 21);
  } else {
    addBarrel(0, 2.6, 20);
  }

  // Live mounted weapon modules
  const laserBadge = new THREE.Mesh(
    new THREE.SphereGeometry(3.6, 10, 10),
    new THREE.MeshStandardMaterial({ color: '#FCA5A5', emissive: '#EF4444', emissiveIntensity: 3.4 }),
  );
  laserBadge.position.set(17, 4.2, 0);
  laserBadge.visible = false;
  barrelGroup.add(laserBadge);

  const homingBadge = new THREE.Mesh(
    new RoundedBoxGeometry(10, 5.5, 7, 2, 1.4),
    new THREE.MeshStandardMaterial({ color: '#F97316', emissive: '#EA580C', emissiveIntensity: 1.8 }),
  );
  homingBadge.position.set(1, 11.4, 6.5);
  homingBadge.visible = false;
  turretGroup.add(homingBadge);

  const gatlingBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 4.2, 14, 12),
    new THREE.MeshStandardMaterial({ color: '#FACC15', metalness: 0.78, roughness: 0.2 }),
  );
  gatlingBadge.rotation.z = -Math.PI / 2;
  gatlingBadge.position.set(13, 0, 0);
  gatlingBadge.visible = false;
  barrelGroup.add(gatlingBadge);

  const fragBadge = new THREE.Mesh(new THREE.SphereGeometry(4.6, 12, 10), assets.fragMat);
  fragBadge.position.set(0, 13.5, 0);
  fragBadge.visible = false;
  turretGroup.add(fragBadge);

  const mineBadge = new THREE.Mesh(
    new THREE.CylinderGeometry(4.5, 5, 3, 12),
    new THREE.MeshStandardMaterial({ color: '#475569', emissive: '#EF4444', emissiveIntensity: 2.2 }),
  );
  mineBadge.position.set(-8, 11, 0);
  mineBadge.visible = false;
  turretGroup.add(mineBadge);

  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(29, 24, 18),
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
  shieldMesh.position.y = 14;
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
    skinKey: `${skin.colorId}|${skin.turretStyle}|${skin.decal}`,
    wobblePhase: 0,
    smokeTimer: 0,
    prevSpeed: 0,
    pitchAngle: 0,
  };
}
