import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { WeaponType } from '../sim/types';

export interface PickupFactoryAssets {
  chromeMat: THREE.MeshStandardMaterial;
  contactShadowMat: THREE.MeshBasicMaterial;
  shadowSquareGeo: THREE.PlaneGeometry;
}

/**
 * Iconic sculptural 3D pickup models engineered for top-down clarity and Apple/Nintendo polish:
 * - No harsh white coaster discs: clean floating translucent energy ring + soft shadow
 * - Speed Boost: sleek multi-faceted 3D Liquid-Gold Lightning Crystal (⚡) inside twin brushed-chrome
 *   & golden gyroscopic energy rings (zero flat black sticker backing!)
 * - 6 sculptural 3D weapon models (Shield, Laser Cannon, Guided Rocket, Brass Minigun, Bomb, Spiked Mine)
 */
export class PickupMeshFactory {
  private readonly assets: PickupFactoryAssets;

  private readonly darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#1E293B',
    roughness: 0.3,
    metalness: 0.72,
  });
  private readonly whiteBodyMat = new THREE.MeshStandardMaterial({
    color: '#FFFFFF',
    roughness: 0.22,
    metalness: 0.1,
  });
  private readonly brassMat = new THREE.MeshStandardMaterial({
    color: '#D97706',
    roughness: 0.22,
    metalness: 0.76,
  });
  private readonly redBodyMat = new THREE.MeshStandardMaterial({
    color: '#DC2626',
    emissive: '#B91C1C',
    emissiveIntensity: 0.55,
    roughness: 0.22,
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
    roughness: 0.24,
    metalness: 0.16,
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
    roughness: 0.12,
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

  // Sculpted Liquid-Gold Energy Lightning material (rich metallic amber + warm inner radiance!)
  private readonly boltGoldMat = new THREE.MeshPhysicalMaterial({
    color: '#FBBF24',
    emissive: '#D97706',
    emissiveIntensity: 1.25,
    roughness: 0.14,
    metalness: 0.62,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  private readonly boltGlowRingMat = new THREE.MeshStandardMaterial({
    color: '#FEF08A',
    emissive: '#F59E0B',
    emissiveIntensity: 3.0,
    roughness: 0.15,
    metalness: 0.3,
  });
  private readonly boltOrbMat = new THREE.MeshStandardMaterial({
    color: '#FFFBEB',
    emissive: '#FBBF24',
    emissiveIntensity: 3.8,
    roughness: 0.1,
  });

  // Sleek translucent frosted ground halo rings (no crude solid white coasters!)
  private readonly floorRingGeo = new THREE.RingGeometry(15.5, 18.8, 32);
  private readonly floorFillGeo = new THREE.CircleGeometry(15.5, 32);
  private readonly floorFillMat = new THREE.MeshBasicMaterial({
    color: '#FFFFFF',
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  private readonly floorRingMats: Record<string, THREE.MeshBasicMaterial> = {
    laser: new THREE.MeshBasicMaterial({ color: '#EF4444', transparent: true, opacity: 0.58, depthWrite: false }),
    homing: new THREE.MeshBasicMaterial({ color: '#F97316', transparent: true, opacity: 0.58, depthWrite: false }),
    gatling: new THREE.MeshBasicMaterial({ color: '#CA8A04', transparent: true, opacity: 0.58, depthWrite: false }),
    frag: new THREE.MeshBasicMaterial({ color: '#E11D48', transparent: true, opacity: 0.58, depthWrite: false }),
    mine: new THREE.MeshBasicMaterial({ color: '#475569', transparent: true, opacity: 0.58, depthWrite: false }),
    shield: new THREE.MeshBasicMaterial({ color: '#0EA5E9', transparent: true, opacity: 0.62, depthWrite: false }),
    turbo: new THREE.MeshBasicMaterial({ color: '#F59E0B', transparent: true, opacity: 0.72, depthWrite: false }),
  };

  private readonly shieldGeo: THREE.ExtrudeGeometry;
  private readonly boltGeo: THREE.ExtrudeGeometry;

  constructor(assets: PickupFactoryAssets) {
    this.assets = assets;
    this.shieldGeo = this.createShieldGeometry();
    this.boltGeo = this.createRefinedBoltGeometry();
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
      this.boltGoldMat,
      this.boltGlowRingMat,
      this.boltOrbMat,
      this.floorFillMat,
    ];
  }

  private createShieldGeometry(): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(0, 14.2);
    s.lineTo(12.0, 10.4);
    s.lineTo(11.2, -0.8);
    s.quadraticCurveTo(9.6, -10.5, 0, -14.8);
    s.quadraticCurveTo(-9.6, -10.5, -11.2, -0.8);
    s.lineTo(-12.0, 10.4);
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 3.8,
      bevelEnabled: true,
      bevelThickness: 1.5,
      bevelSize: 1.2,
      bevelSegments: 2,
    });
    geo.center();
    return geo;
  }

  /**
   * Refined, balanced Apple/SF-Symbol style 3D crystalline Lightning Bolt geometry:
   * crisp symmetric waist, clean tapered tips, deep sculptural bevels (looks great from every angle!).
   */
  private createRefinedBoltGeometry(): THREE.ExtrudeGeometry {
    const s = new THREE.Shape();
    s.moveTo(2.4, 15.8);   // crisp top peak
    s.lineTo(-9.2, 1.2);   // clean left shoulder
    s.lineTo(-1.4, 1.2);   // inner waist left
    s.lineTo(-3.4, -15.8); // crisp bottom tip
    s.lineTo(9.2, -1.2);   // clean right shoulder
    s.lineTo(1.4, -1.2);   // inner waist right
    s.closePath();

    const geo = new THREE.ExtrudeGeometry(s, {
      depth: 3.6,
      bevelEnabled: true,
      bevelThickness: 1.8,
      bevelSize: 1.15,
      bevelSegments: 3,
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

    const fill = new THREE.Mesh(this.floorFillGeo, this.floorFillMat);
    fill.rotation.x = -Math.PI / 2;
    fill.position.y = 0.9;
    root.add(fill);

    const floorRing = new THREE.Mesh(this.floorRingGeo, this.floorRingMats[ringKey]!);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = 1.05;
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
      const tilt = new THREE.Group();
      tilt.rotation.x = -0.82;
      spinner.add(tilt);

      const crest = new THREE.Mesh(this.shieldGeo, this.shieldMat);
      crest.castShadow = true;
      tilt.add(crest);

      const barV = new THREE.Mesh(new RoundedBoxGeometry(3.6, 15, 6.4, 1, 0.8), this.shieldCrossMat);
      tilt.add(barV);
      const barH = new THREE.Mesh(new RoundedBoxGeometry(13, 3.6, 6.4, 1, 0.8), this.shieldCrossMat);
      barH.position.y = 1.8;
      tilt.add(barH);
    } else if (weapon === 'laser') {
      const tilt = new THREE.Group();
      tilt.rotation.z = 0.22;
      spinner.add(tilt);

      const housing = new THREE.Mesh(new RoundedBoxGeometry(16, 9.6, 10.6, 2, 2), this.darkSteelMat);
      housing.position.x = -6;
      housing.castShadow = true;
      tilt.add(housing);

      const redStripe = new THREE.Mesh(new RoundedBoxGeometry(12, 10.2, 4.4, 1, 1), this.redBodyMat);
      redStripe.position.x = -6;
      tilt.add(redStripe);

      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.7, 14, 12), this.assets.chromeMat);
      barrel.rotation.z = -Math.PI / 2;
      barrel.position.x = 7.5;
      barrel.castShadow = true;
      tilt.add(barrel);

      for (const rx of [4, 10]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(4.3, 0.95, 8, 18), this.redGlowMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = rx;
        tilt.add(ring);
      }

      const emitterCore = new THREE.Mesh(new THREE.SphereGeometry(3.7, 12, 10), this.redGlowMat);
      emitterCore.position.x = 15.2;
      tilt.add(emitterCore);
    } else if (weapon === 'homing') {
      const tilt = new THREE.Group();
      tilt.rotation.z = 0.24;
      spinner.add(tilt);

      const body = new THREE.Mesh(new THREE.CylinderGeometry(5.0, 5.4, 19, 14), this.whiteBodyMat);
      body.rotation.z = -Math.PI / 2;
      body.castShadow = true;
      tilt.add(body);

      const band = new THREE.Mesh(new THREE.CylinderGeometry(5.3, 5.3, 3.8, 14), this.darkSteelMat);
      band.rotation.z = -Math.PI / 2;
      band.position.x = 1;
      tilt.add(band);

      const nose = new THREE.Mesh(new THREE.ConeGeometry(5.0, 10.5, 14), this.orangeMat);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 14.5;
      nose.castShadow = true;
      tilt.add(nose);

      const finGeo = new THREE.BoxGeometry(7.2, 15.0, 1.9);
      const finA = new THREE.Mesh(finGeo, this.orangeMat);
      finA.position.x = -8.2;
      tilt.add(finA);
      const finB = new THREE.Mesh(finGeo, this.orangeMat);
      finB.position.x = -8.2;
      finB.rotation.x = Math.PI / 2;
      tilt.add(finB);

      const thruster = new THREE.Mesh(new THREE.SphereGeometry(3.6, 10, 8), this.sparkTipMat);
      thruster.position.x = -11.5;
      tilt.add(thruster);
    } else if (weapon === 'gatling') {
      const tilt = new THREE.Group();
      tilt.rotation.z = 0.18;
      spinner.add(tilt);

      const drum = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 10.5, 14), this.darkSteelMat);
      drum.rotation.z = -Math.PI / 2;
      drum.position.x = -9.5;
      drum.castShadow = true;
      tilt.add(drum);

      const barrelGeo = new THREE.CylinderGeometry(1.35, 1.35, 20, 8);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const b = new THREE.Mesh(barrelGeo, this.brassMat);
        b.rotation.z = -Math.PI / 2;
        b.position.set(4.8, Math.cos(a) * 4.0, Math.sin(a) * 4.0);
        b.castShadow = true;
        tilt.add(b);
      }

      for (const cx of [1, 11.5]) {
        const clamp = new THREE.Mesh(new THREE.CylinderGeometry(6.0, 6.0, 2.5, 14), this.darkSteelMat);
        clamp.rotation.z = -Math.PI / 2;
        clamp.position.x = cx;
        tilt.add(clamp);
      }
    } else if (weapon === 'frag') {
      const bomb = new THREE.Mesh(new THREE.SphereGeometry(11.0, 18, 14), this.darkSteelMat);
      bomb.position.y = -2;
      bomb.castShadow = true;
      spinner.add(bomb);

      const collar = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 5.0, 4.0, 12), this.brassMat);
      collar.position.set(3.4, 8.8, 0);
      collar.rotation.z = -0.35;
      spinner.add(collar);

      const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 8.2, 8), this.whiteBodyMat);
      fuse.position.set(6.2, 13.4, 0);
      fuse.rotation.z = -0.6;
      spinner.add(fuse);

      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(4.2, 0), this.sparkTipMat);
      spark.position.set(9.4, 17.0, 0);
      spinner.add(spark);
    } else if (weapon === 'mine') {
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(10.6, 12.6, 6.5, 16), this.darkSteelMat);
      disc.castShadow = true;
      spinner.add(disc);

      const dome = new THREE.Mesh(new THREE.SphereGeometry(4.6, 12, 10), this.redGlowMat);
      dome.position.y = 3.8;
      spinner.add(dome);

      const hornGeo = new THREE.ConeGeometry(2.3, 7.2, 8);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const horn = new THREE.Mesh(hornGeo, this.assets.chromeMat);
        horn.position.set(Math.cos(a) * 12.5, 0.5, Math.sin(a) * 12.5);
        horn.rotation.z = -Math.PI / 2;
        horn.rotation.y = -a;
        tiltHorn(horn);
        spinner.add(horn);
      }
    }

    return root;
  }

  /**
   * Sculptural 3D Turbo Speed Core:
   * Sleek, chamfered Liquid-Gold Lightning Crystal (⚡) floating upright-angled inside
   * twin sleek gyroscopic brushed-steel & glowing-gold rings + orbiting spark crystals!
   */
  public buildTurboBoostPickup(): THREE.Group {
    const { root, spinner } = this.createBaseWrapper('turbo');

    // Clean upright-tilted sculptural 3D Lightning Bolt (no crude black backing!)
    const bolt = new THREE.Mesh(this.boltGeo, this.boltGoldMat);
    bolt.rotation.x = -0.62;
    bolt.castShadow = true;
    spinner.add(bolt);

    // Outer sleek brushed-chrome gyroscopic ring
    const outerGyro = new THREE.Mesh(new THREE.TorusGeometry(15.2, 1.05, 10, 36), this.assets.chromeMat);
    outerGyro.rotation.x = Math.PI / 2.6;
    outerGyro.rotation.y = 0.45;
    outerGyro.castShadow = true;
    spinner.add(outerGyro);

    // Inner glowing amber energy ring angled counter to outer gyro
    const innerGyro = new THREE.Mesh(new THREE.TorusGeometry(13.2, 0.8, 10, 32), this.boltGlowRingMat);
    innerGyro.rotation.x = -Math.PI / 2.8;
    innerGyro.rotation.z = 0.65;
    spinner.add(innerGyro);

    // 3 tiny luminous floating spark octahedrons around the perimeter
    const sparkGeo = new THREE.OctahedronGeometry(2.1, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const orb = new THREE.Mesh(sparkGeo, this.boltOrbMat);
      orb.position.set(Math.cos(a) * 14.5, (i - 1) * 4.5, Math.sin(a) * 14.5);
      spinner.add(orb);
    }

    return root;
  }
}

function tiltHorn(_mesh: THREE.Mesh): void {
  // Helper keeps clean orientation
}
