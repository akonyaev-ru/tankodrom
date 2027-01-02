import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { WeaponType } from '../sim/types';

export interface PickupFactoryAssets {
  chromeMat: THREE.MeshStandardMaterial;
  contactShadowMat: THREE.MeshBasicMaterial;
  shadowSquareGeo: THREE.PlaneGeometry;
}

/**
 * Iconic sculptural 3D pickup models engineered for instant readability from our 21° top-down camera:
 * - Every weapon (shield, laser, homing missile, gatling minigun, frag bomb, spiked mine)
 *   and Speed Boost (bold 3D glowing amber-gold Lightning Bolt ⚡) is tilted toward the viewer
 *   at ~60° so its full silhouette pops unmistakably against the cool pale-stone maze floor!
 * - All geometries and materials are allocated ONCE and shared across spawns (zero GC/shader stalls).
 */
export class PickupMeshFactory {
  private readonly assets: PickupFactoryAssets;

  private readonly darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    roughness: 0.32,
    metalness: 0.68,
  });
  private readonly whiteBodyMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.24,
    metalness: 0.1,
  });
  private readonly brassMat = new THREE.MeshStandardMaterial({
    color: '#D97706',
    roughness: 0.24,
    metalness: 0.72,
  });
  private readonly redBodyMat = new THREE.MeshStandardMaterial({
    color: '#DC2626',
    emissive: '#B91C1C',
    emissiveIntensity: 0.55,
    roughness: 0.24,
    metalness: 0.2,
  });
  private readonly redGlowMat = new THREE.MeshStandardMaterial({
    color: '#FCA5A5',
    emissive: '#EF4444',
    emissiveIntensity: 3.4,
    roughness: 0.14,
  });
  private readonly orangeMat = new THREE.MeshStandardMaterial({
    color: '#EA580C',
    emissive: '#C2410C',
    emissiveIntensity: 0.65,
    roughness: 0.26,
    metalness: 0.15,
  });
  private readonly sparkTipMat = new THREE.MeshStandardMaterial({
    color: '#FEF08A',
    emissive: '#FF7A18',
    emissiveIntensity: 4.0,
    roughness: 0.12,
  });
  private readonly shieldMat = new THREE.MeshPhysicalMaterial({
    color: '#0284C7',
    emissive: '#0369A1',
    emissiveIntensity: 0.65,
    roughness: 0.14,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
  });
  private readonly shieldCrossMat = new THREE.MeshStandardMaterial({
    color: '#E0F2FE',
    emissive: '#38BDF8',
    emissiveIntensity: 2.2,
    roughness: 0.18,
    metalness: 0.3,
  });
  // Rich saturated amber-gold bolt (does NOT bleach to white on light cool floor!)
  private readonly boltMat = new THREE.MeshPhysicalMaterial({
    color: '#F59E0B',
    emissive: '#D97706',
    emissiveIntensity: 1.35,
    roughness: 0.18,
    metalness: 0.25,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
  });
  private readonly boltEdgeMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    roughness: 0.35,
    metalness: 0.5,
  });

  // Crisp colored ground pad discs so every pickup stands out cleanly on the cool stone floor
  private readonly padDiscGeo = new THREE.CylinderGeometry(18, 19.5, 2.2, 28);
  private readonly padDiscMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.4,
    metalness: 0.05,
  });
  private readonly floorRingGeo = new THREE.RingGeometry(17.5, 21.2, 28);
  private readonly floorRingMats: Record<string, THREE.MeshBasicMaterial> = {
    laser: new THREE.MeshBasicMaterial({ color: '#DC2626', transparent: true, opacity: 0.62, depthWrite: false }),
    homing: new THREE.MeshBasicMaterial({ color: '#EA580C', transparent: true, opacity: 0.62, depthWrite: false }),
    gatling: new THREE.MeshBasicMaterial({ color: '#B45309', transparent: true, opacity: 0.62, depthWrite: false }),
    frag: new THREE.MeshBasicMaterial({ color: '#E11D48', transparent: true, opacity: 0.62, depthWrite: false }),
    mine: new THREE.MeshBasicMaterial({ color: '#334155', transparent: true, opacity: 0.62, depthWrite: false }),
    shield: new THREE.MeshBasicMaterial({ color: '#0284C7', transparent: true, opacity: 0.65, depthWrite: false }),
    turbo: new THREE.MeshBasicMaterial({ color: '#F59E0B', transparent: true, opacity: 0.78, depthWrite: false }),
  };

  private readonly shieldGeo: THREE.ExtrudeGeometry;
  private readonly boltGeo: THREE.ExtrudeGeometry;
  private readonly boltBackGeo: THREE.ExtrudeGeometry;

  constructor(assets: PickupFactoryAssets) {
    this.assets = assets;
    this.shieldGeo = this.createShieldGeometry();
    this.boltGeo = this.createLightningBoltGeometry(1.0);
    this.boltBackGeo = this.createLightningBoltGeometry(1.14);
  }

  public getWarmupMaterials(): THREE.Material[] {
    return [
      this.darkSteelMat,
      this.whiteBodyMat,
      this.brassMat,
      this.redBodyMat,
      this.redGlowMat,
      this.orangeMat,
      this.sparkTipMat,
      this.shieldMat,
      this.shieldCrossMat,
      this.boltMat,
      this.boltEdgeMat,
      this.padDiscMat,
    ];
  }

  private createShieldGeometry(): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(0, 14.5);
    s.lineTo(12.2, 10.6);
    s.lineTo(11.4, -0.8);
    s.quadraticCurveTo(9.8, -10.8, 0, -15.2);
    s.quadraticCurveTo(-9.8, -10.8, -11.4, -0.8);
    s.lineTo(-12.2, 10.6);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 4.0,
      bevelEnabled: true,
      bevelThickness: 1.5,
      bevelSize: 1.2,
      bevelSegments: 2,
    });
    geo.center();
    return geo;
  }

  private createLightningBoltGeometry(scale: number): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(4.0 * scale, 18.0 * scale);
    s.lineTo(-11.8 * scale, 1.5 * scale);
    s.lineTo(-1.2 * scale, 1.5 * scale);
    s.lineTo(-6.2 * scale, -18.0 * scale);
    s.lineTo(12.2 * scale, -0.8 * scale);
    s.lineTo(1.5 * scale, -0.8 * scale);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 4.6,
      bevelEnabled: true,
      bevelThickness: 1.4,
      bevelSize: 1.0,
      bevelSegments: 2,
    });
    geo.center();
    return geo;
  }

  private createBaseWrapper(ringKey: string): { root: THREE.Group; spinner: THREE.Group } {
    const root = new THREE.Group();

    const sh = new THREE.Mesh(this.assets.shadowSquareGeo, this.assets.contactShadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.7;
    root.add(sh);

    const pad = new THREE.Mesh(this.padDiscGeo, this.padDiscMat);
    pad.position.y = 1.1;
    pad.receiveShadow = true;
    root.add(pad);

    const floorRing = new THREE.Mesh(this.floorRingGeo, this.floorRingMats[ringKey]!);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 1.3;
    root.add(floorRing);

    const spinner = new THREE.Group();
    spinner.name = 'spinner';
    spinner.position.y = 20;
    root.add(spinner);

    return { root, spinner };
  }

  /** Builds a sculptural 3D pickup mesh for each of the 6 special weapons! */
  public buildWeaponPickup(weapon: Exclude<WeaponType, 'normal'>): THREE.Group {
    const { root, spinner } = this.createBaseWrapper(weapon);

    if (weapon === 'shield') {
      // Bold 3D Heraldic Sapphire Shield tilted cleanly toward our 21° top-down camera!
      const tilt = new THREE.Group();
      tilt.rotation.x = -1.05;
      spinner.add(tilt);

      const crest = new THREE.Mesh(this.shieldGeo, this.shieldMat);
      crest.castShadow = true;
      tilt.add(crest);

      const barV = new THREE.Mesh(new RoundedBoxGeometry(3.8, 15.5, 6.6, 1, 0.8), this.shieldCrossMat);
      tilt.add(barV);
      const barH = new THREE.Mesh(new RoundedBoxGeometry(13.5, 3.8, 6.6, 1, 0.8), this.shieldCrossMat);
      barH.position.y = 1.8;
      tilt.add(barH);
    } else if (weapon === 'laser') {
      // Bold 3D Red Laser Cannon + glowing ruby lens beam horizontal in XZ plane
      const tilt = new THREE.Group();
      tilt.rotation.z = 0.22;
      spinner.add(tilt);

      const housing = new THREE.Mesh(new RoundedBoxGeometry(16, 10, 11, 2, 2), this.darkSteelMat);
      housing.position.x = -6;
      housing.castShadow = true;
      tilt.add(housing);

      const redStripe = new THREE.Mesh(new RoundedBoxGeometry(12, 10.6, 4.5, 1, 1), this.redBodyMat);
      redStripe.position.x = -6;
      tilt.add(redStripe);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 14, 12), this.assets.chromeMat);
      barrel.rotation.z = -Math.PI / 2;
      barrel.position.x = 7.5;
      barrel.castShadow = true;
      tilt.add(barrel);

      for (const rx of [4, 10]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4, 1.0, 8, 18), this.redGlowMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = rx;
        tilt.add(ring);
      }

      const emitterCore = new THREE.Mesh(new THREE.SphereGeometry(3.8, 12, 10), this.redGlowMat);
      emitterCore.position.x = 15.5;
      tilt.add(emitterCore);
    } else if (weapon === 'homing') {
      // Bold 3D Guided Rocket horizontal with large orange swept fins & red-hot thruster
      const tilt = new THREE.Group();
      tilt.rotation.z = 0.24;
      spinner.add(tilt);

      const body = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.6, 20, 14), this.whiteBodyMat);
      body.rotation.z = -Math.PI / 2;
      body.castShadow = true;
      tilt.add(body);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 4, 14), this.darkSteelMat);
      band.rotation.z = -Math.PI / 2;
      band.position.x = 1;
      tilt.add(band);

      const nose = new THREE.Mesh(new THREE.ConeGeometry(5.2, 11, 14), this.orangeMat);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 15.2;
      nose.castShadow = true;
      tilt.add(nose);

      const finGeo = new THREE.BoxGeometry(7.5, 15.5, 2.0);
      const finA = new THREE.Mesh(finGeo, this.orangeMat);
      finA.position.x = -8.5;
      tilt.add(finA);
      const finB = new THREE.Mesh(finGeo, this.orangeMat);
      finB.position.x = -8.5;
      finB.rotation.x = Math.PI / 2;
      tilt.add(finB);

      const thruster = new THREE.Mesh(new THREE.SphereGeometry(3.8, 10, 8), this.sparkTipMat);
      thruster.position.x = -12;
      tilt.add(thruster);
    } else if (weapon === 'gatling') {
      // Bold 3D 6-Barrel Rotary Brass Minigun horizontal in XZ
      const tilt = new THREE.Group();
      tilt.rotation.z = 0.18;
      spinner.add(tilt);

      const drum = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 11, 14), this.darkSteelMat);
      drum.rotation.z = -Math.PI / 2;
      drum.position.x = -10;
      drum.castShadow = true;
      tilt.add(drum);

      const barrelGeo = new THREE.CylinderGeometry(1.4, 1.4, 21, 8);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const b = new THREE.Mesh(barrelGeo, this.brassMat);
        b.rotation.z = -Math.PI / 2;
        b.position.set(5, Math.cos(a) * 4.2, Math.sin(a) * 4.2);
        b.castShadow = true;
        tilt.add(b);
      }

      for (const cx of [1, 12]) {
        const clamp = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.2, 2.6, 14), this.darkSteelMat);
        clamp.rotation.z = -Math.PI / 2;
        clamp.position.x = cx;
        tilt.add(clamp);
      }
    } else if (weapon === 'frag') {
      // Chunky 3D Sculptural Cartoon Bomb with brass collar & vivid sparking fuse!
      const bomb = new THREE.Mesh(new THREE.SphereGeometry(11.5, 18, 14), this.darkSteelMat);
      bomb.position.y = -2;
      bomb.castShadow = true;
      spinner.add(bomb);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 5.2, 4.2, 12), this.brassMat);
      collar.position.set(3.5, 9.2, 0);
      collar.rotation.z = -0.35;
      spinner.add(collar);

      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 8.5, 8), this.whiteBodyMat);
      fuse.position.set(6.5, 13.8, 0);
      fuse.rotation.z = -0.6;
      spinner.add(fuse);

      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(4.4, 0), this.sparkTipMat);
      spark.position.set(9.8, 17.5, 0);
      spinner.add(spark);
    } else if (weapon === 'mine') {
      // Bold 3D Spiked Proximity Mine with 6 radial chrome horns & bright pulsing red dome!
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(11, 13, 6.8, 16), this.darkSteelMat);
      disc.castShadow = true;
      spinner.add(disc);

      const dome = new THREE.Mesh(new THREE.SphereGeometry(4.8, 12, 10), this.redGlowMat);
      dome.position.y = 4;
      spinner.add(dome);

      const hornGeo = new THREE.ConeGeometry(2.4, 7.5, 8);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const horn = new THREE.Mesh(hornGeo, this.assets.chromeMat);
        horn.position.set(Math.cos(a) * 13, 0.5, Math.sin(a) * 13);
        horn.rotation.z = -Math.PI / 2;
        horn.rotation.y = -a;
        spinner.add(horn);
      }
    }

    return root;
  }

  /**
   * Unmistakably clear 3D Speed / Turbo Boost pickup:
   * A bold, chunky 3D Amber-Gold Lightning Bolt (⚡) with dark-graphite contrast backing,
   * tilted ~60° directly toward our top-down camera so ⚡ reads instantaneously from anywhere!
   */
  public buildTurboBoostPickup(): THREE.Group {
    const { root, spinner } = this.createBaseWrapper('turbo');

    const tilt = new THREE.Group();
    tilt.rotation.x = -1.12;
    spinner.add(tilt);

    // Dark-graphite contrast rim behind the golden bolt so the ⚡ silhouette pops like a badge!
    const backing = new THREE.Mesh(this.boltBackGeo, this.boltEdgeMat);
    backing.position.z = -1.4;
    backing.castShadow = true;
    tilt.add(backing);

    const bolt = new THREE.Mesh(this.boltGeo, this.boltMat);
    bolt.position.z = 0.8;
    bolt.castShadow = true;
    tilt.add(bolt);

    return root;
  }
}
