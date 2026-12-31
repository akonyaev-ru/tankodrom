import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type {
  Maze,
  SimEvent,
  SimState,
  TankSkin,
  WeaponType,
} from '../sim/types';
import type { BackdropTheme } from '../ui/storage';
import {
  createBackdropTexture,
  createBoostTexture,
  createCobblePatioTexture,
  createContactShadowTexture,
  createCrateIconTexture,
  createGlowSpriteTexture,
  createMeadowGroundTexture,
  createPortalVortexTexture,
  createSolidWallTexture,
  createTankDecalTexture,
  FloorDecalSurface,
} from './textures';

interface TankVisual {
  root: THREE.Group;
  bodyTiltGroup: THREE.Group;
  turretGroup: THREE.Group;
  barrelGroup: THREE.Group;
  antennaTip: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  weaponBadges: Record<Exclude<WeaponType, 'normal' | 'shield'>, THREE.Object3D>;
  skinKey: string;
  wobblePhase: number;
  smokeTimer: number;
  prevSpeed: number;
  pitchAngle: number;
}

interface DebrisParticle {
  mesh: THREE.Object3D;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  kind: 'brick' | 'spark' | 'puff' | 'ring' | 'chunk' | 'exhaust' | 'glow';
  startScale: number;
  endScale: number;
}

// 1:1 visual-to-physics alignment: WALL_HALF = 7 -> full wall thickness = 14
const WALL_HEIGHT = 34;
const POST_HEIGHT = 39;
const VISUAL_WALL_THICK = 14;

/**
 * Studio-grade 2.5D PBR Diorama Renderer:
 * - Selective UnrealBloomPass via EffectComposer (emissive portals, bullets, lasers, explosions bloom softly!)
 * - Lush rounded toy-park courtyard (cobblestone terrace, multi-sphere Link's-Awakening trees, flowering bushes,
 *   wooden fences, supply crates, barrels), plus bright Architectural Studio & cohesive Evening Dusk modes
 * - Two-tone architectural solid walls with base plinths & corner steel caps + true 3D staggered terracotta bricks
 * - Hero toy tanks with molded individual tread ribs, player floor ring halo, suspension pitch, and live weapon gear.
 */
export class ToyDioramaRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;

  private readonly container: HTMLElement;
  private readonly backdropGroup = new THREE.Group();
  private readonly worldGroup = new THREE.Group();
  private readonly platformGroup = new THREE.Group();
  private readonly wallGroup = new THREE.Group();
  private readonly floorFxGroup = new THREE.Group();
  private readonly dynamicGroup = new THREE.Group();
  private readonly fxGroup = new THREE.Group();

  private floorSurface: FloorDecalSurface | null = null;
  private builtMazeSeed = -1;
  private builtMazeVersion = -1;
  private builtCols = 0;
  private builtRows = 0;
  private lastMazeRef: Maze | null = null;
  private currentBackdrop: BackdropTheme = 'courtyard';

  private readonly tankVisuals = new Map<number, TankVisual>();
  private readonly projMeshes = new Map<number, { mesh: THREE.Group; trail: THREE.Line }>();
  private readonly mineMeshes = new Map<number, THREE.Group>();
  private readonly crateMeshes = new Map<number, THREE.Group>();
  private readonly laserLines: THREE.Line[] = [];
  private readonly aimLines: THREE.Line[] = [];
  private readonly portalRings: THREE.Mesh[] = [];
  private readonly portalVortices: THREE.Mesh[] = [];
  private readonly boostMeshes: THREE.Mesh[] = [];
  private particles: DebrisParticle[] = [];

  // Shared PBR materials & geometries
  private readonly arenaRimMat: THREE.MeshPhysicalMaterial;
  private readonly arenaChassisMat: THREE.MeshStandardMaterial;
  private readonly solidWallMat: THREE.MeshPhysicalMaterial;
  private readonly solidPlinthMat: THREE.MeshStandardMaterial;
  private readonly solidPostMat: THREE.MeshPhysicalMaterial;
  private readonly solidCapMat: THREE.MeshStandardMaterial;
  private readonly brickShades: THREE.MeshPhysicalMaterial[];
  private readonly mortarCoreMat: THREE.MeshStandardMaterial;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly glowTex: THREE.CanvasTexture;
  private readonly meadowTex: THREE.CanvasTexture;
  private readonly cobbleTex: { map: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture };
  private readonly rubberMat: THREE.MeshStandardMaterial;
  private readonly chromeMat: THREE.MeshStandardMaterial;
  private readonly bulletGoldMat: THREE.MeshStandardMaterial;
  private readonly fragMat: THREE.MeshStandardMaterial;
  private readonly homingMat: THREE.MeshStandardMaterial;
  private readonly boostMat: THREE.MeshBasicMaterial;
  private readonly portalCyanVortexMat: THREE.MeshBasicMaterial;
  private readonly portalMagentaVortexMat: THREE.MeshBasicMaterial;
  private readonly crateMats = new Map<Exclude<WeaponType, 'normal'>, THREE.MeshStandardMaterial[]>();

  private readonly brickUnitGeo = new RoundedBoxGeometry(20.5, 9.2, VISUAL_WALL_THICK + 0.6, 2, 1.8);
  private readonly brickHalfGeo = new RoundedBoxGeometry(10.5, 9.2, VISUAL_WALL_THICK + 0.6, 2, 1.6);
  private readonly brickDebrisGeo = new RoundedBoxGeometry(10.5, 6.5, 6.2, 2, 1.2);
  private readonly chunkGeo = new RoundedBoxGeometry(7.2, 7.2, 7.2, 2, 1.4);
  private readonly puffGeo = new THREE.SphereGeometry(1, 14, 12);
  private readonly sparkGeo = new THREE.BoxGeometry(14, 2.6, 2.6);
  private readonly ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);
  private readonly tankHullGeo: THREE.ExtrudeGeometry;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private flashLight: THREE.PointLight;
  private flashTimer = 0;

  private shakeTime = 0;
  private shakeMag = 0;
  private reducedMotion: boolean;
  private baseCameraPos = new THREE.Vector3(450, 760, 560);
  private baseLookAt = new THREE.Vector3(450, 0, 300);

  constructor(container: HTMLElement, initialBackdrop: BackdropTheme = 'courtyard') {
    this.container = container;
    this.currentBackdrop = initialBackdrop;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.26;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(29, 16 / 9, 50, 4600);

    // True HDR + 4x MSAA post-processing pipeline: RenderPass -> selective UnrealBloomPass -> OutputPass
    const rt = new THREE.WebGLRenderTarget(
      Math.max(320, container.clientWidth),
      Math.max(240, container.clientHeight),
      { type: THREE.HalfFloatType, samples: 4 },
    );
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(320, container.clientWidth), Math.max(240, container.clientHeight)),
      0.38, // punchy emissive bloom strength
      0.46, // crisp tight glow spread
      1.65, // strictly above sunlit diffuse white so ONLY HDR emissives bloom (zero milky washout!)
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.hemiLight = new THREE.HemisphereLight('#FFFDF4', '#4E6E46', 0.4);
    this.scene.add(this.hemiLight);

    const sun = new THREE.DirectionalLight('#FFF3D8', 1.85);
    sun.position.set(-440, 560, -280);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 180;
    sun.shadow.camera.far = 2200;
    sun.shadow.camera.left = -920;
    sun.shadow.camera.right = 920;
    sun.shadow.camera.top = 920;
    sun.shadow.camera.bottom = -920;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 1.4;
    sun.shadow.radius = 2.6;
    this.scene.add(sun);
    this.sunLight = sun;

    this.rimLight = new THREE.DirectionalLight('#CFE5FF', 0.32);
    this.rimLight.position.set(660, 340, 440);
    this.scene.add(this.rimLight);

    this.flashLight = new THREE.PointLight('#FDBA74', 0, 280, 2);
    this.scene.add(this.flashLight);

    this.worldGroup.add(
      this.backdropGroup,
      this.platformGroup,
      this.wallGroup,
      this.floorFxGroup,
      this.dynamicGroup,
      this.fxGroup,
    );
    this.scene.add(this.worldGroup);

    // Sculpted chamfered toy-tank hull silhouette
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

    this.tankHullGeo = new THREE.ExtrudeGeometry(hullShape, {
      depth: 8.2,
      bevelEnabled: true,
      bevelThickness: 2.3,
      bevelSize: 2.1,
      bevelSegments: 3,
      curveSegments: 8,
    });
    this.tankHullGeo.rotateX(-Math.PI / 2);
    this.tankHullGeo.translate(0, 6.2, 0);

    // Shared materials
    this.arenaRimMat = new THREE.MeshPhysicalMaterial({
      color: '#F2E9D8',
      roughness: 0.4,
      metalness: 0.03,
      clearcoat: 0.34,
      clearcoatRoughness: 0.28,
    });
    this.arenaChassisMat = new THREE.MeshStandardMaterial({
      color: '#4B5766',
      roughness: 0.54,
      metalness: 0.12,
    });

    const wallTex = createSolidWallTexture(initialBackdrop === 'evening');
    this.solidWallMat = new THREE.MeshPhysicalMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 1.2,
      roughness: 0.4,
      metalness: 0.06,
      clearcoat: 0.3,
      clearcoatRoughness: 0.3,
    });
    this.solidPlinthMat = new THREE.MeshStandardMaterial({
      color: '#2B3542',
      roughness: 0.56,
      metalness: 0.14,
    });
    this.solidPostMat = new THREE.MeshPhysicalMaterial({
      color: '#4D5B6B',
      roughness: 0.34,
      metalness: 0.1,
      clearcoat: 0.42,
      clearcoatRoughness: 0.22,
    });
    this.solidCapMat = new THREE.MeshStandardMaterial({
      color: '#7A8A9C',
      roughness: 0.28,
      metalness: 0.24,
    });

    this.brickShades = ['#BA4B1F', '#C95727', '#9F3C17', '#BE4F22'].map(
      (hex) =>
        new THREE.MeshPhysicalMaterial({
          color: hex,
          roughness: 0.56,
          metalness: 0.02,
          clearcoat: 0.2,
          clearcoatRoughness: 0.42,
        }),
    );
    this.mortarCoreMat = new THREE.MeshStandardMaterial({
      color: '#3A170A',
      roughness: 0.92,
      metalness: 0,
    });

    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.glowTex = createGlowSpriteTexture();
    this.meadowTex = createMeadowGroundTexture();
    this.cobbleTex = createCobblePatioTexture();

    this.rubberMat = new THREE.MeshStandardMaterial({
      color: '#1C2129',
      roughness: 0.85,
      metalness: 0.05,
    });
    this.chromeMat = new THREE.MeshStandardMaterial({
      color: '#DCE4EE',
      roughness: 0.18,
      metalness: 0.85,
    });
    // High HDR emissive intensity (> 1.65 threshold) triggers crisp selective UnrealBloomPass!
    this.bulletGoldMat = new THREE.MeshStandardMaterial({
      color: '#FEF08A',
      emissive: '#F59E0B',
      emissiveIntensity: 3.1,
      metalness: 0.5,
      roughness: 0.16,
    });
    this.fragMat = new THREE.MeshStandardMaterial({
      color: '#FDBA74',
      emissive: '#EA580C',
      emissiveIntensity: 3.3,
      roughness: 0.22,
      metalness: 0.14,
    });
    this.homingMat = new THREE.MeshStandardMaterial({
      color: '#F8FAFC',
      emissive: '#EF4444',
      emissiveIntensity: 2.4,
      roughness: 0.24,
      metalness: 0.28,
    });
    this.boostMat = new THREE.MeshBasicMaterial({
      map: createBoostTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.portalCyanVortexMat = new THREE.MeshBasicMaterial({
      map: createPortalVortexTexture('cyan'),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    this.portalMagentaVortexMat = new THREE.MeshBasicMaterial({
      map: createPortalVortexTexture('magenta'),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });

    const crateSide = new THREE.MeshStandardMaterial({
      color: '#F7F1E5',
      roughness: 0.34,
      metalness: 0.05,
    });
    const weapons: Array<Exclude<WeaponType, 'normal'>> = ['laser', 'homing', 'gatling', 'frag', 'mine', 'shield'];
    for (const w of weapons) {
      const topMat = new THREE.MeshStandardMaterial({
        map: createCrateIconTexture(w),
        roughness: 0.28,
        metalness: 0.04,
      });
      this.crateMats.set(w, [crateSide, crateSide, topMat, crateSide, crateSide, crateSide]);
    }

    this.applyBackdropTheme(initialBackdrop);
    this.resize();
  }

  public setBackdropTheme(theme: BackdropTheme): void {
    if (this.currentBackdrop === theme) return;
    this.currentBackdrop = theme;
    this.applyBackdropTheme(theme);
    if (this.floorSurface) {
      this.floorSurface.setEvening(theme === 'evening', this.lastMazeRef ?? undefined);
    }
    if (this.builtCols > 0) {
      this.rebuildBackdropScenery(this.builtCols * 100, this.builtRows * 100);
    }
  }

  private applyBackdropTheme(theme: BackdropTheme): void {
    const tex = createBackdropTexture(theme);
    if (this.scene.background instanceof THREE.Texture) {
      this.scene.background.dispose();
    }
    this.scene.background = tex;

    const isEvening = theme === 'evening';
    const wt = createSolidWallTexture(isEvening);
    this.solidWallMat.map?.dispose();
    this.solidWallMat.bumpMap?.dispose();
    this.solidWallMat.map = wt.map;
    this.solidWallMat.bumpMap = wt.bumpMap;
    this.solidWallMat.needsUpdate = true;

    if (theme === 'courtyard') {
      this.hemiLight.color.set('#FFFDF5');
      this.hemiLight.groundColor.set('#4E6E46');
      this.hemiLight.intensity = 0.4;
      this.sunLight.color.set('#FFF3D8');
      this.sunLight.intensity = 1.85;
      this.rimLight.color.set('#C7E0FF');
      this.rimLight.intensity = 0.26;
      this.bloomPass.threshold = 1.65;
      this.bloomPass.strength = 0.38;
      this.bloomPass.radius = 0.46;
      this.arenaRimMat.color.set('#E8DEC9');
      this.arenaChassisMat.color.set('#3E4A59');
      this.solidPlinthMat.color.set('#2B3542');
      this.solidPostMat.color.set('#4D5B6B');
      this.solidCapMat.color.set('#7A8A9C');
      this.scene.fog = new THREE.Fog('#5E8F58', 2500, 4400);
    } else if (theme === 'studio') {
      this.hemiLight.color.set('#FFFFFF');
      this.hemiLight.groundColor.set('#9EADB8');
      this.hemiLight.intensity = 0.46;
      this.sunLight.color.set('#FFF6E6');
      this.sunLight.intensity = 1.75;
      this.rimLight.color.set('#DBEAFE');
      this.rimLight.intensity = 0.28;
      this.bloomPass.threshold = 1.65;
      this.bloomPass.strength = 0.34;
      this.bloomPass.radius = 0.44;
      this.arenaRimMat.color.set('#EFEAE0');
      this.arenaChassisMat.color.set('#4B5A6D');
      this.solidPlinthMat.color.set('#303C4C');
      this.solidPostMat.color.set('#4C5B6C');
      this.solidCapMat.color.set('#7B8B9E');
      this.scene.fog = new THREE.Fog('#D8E1EC', 2500, 4400);
    } else {
      this.hemiLight.color.set('#93C5FD');
      this.hemiLight.groundColor.set('#141B2B');
      this.hemiLight.intensity = 0.36;
      this.sunLight.color.set('#FFE0B0');
      this.sunLight.intensity = 1.95;
      this.rimLight.color.set('#60A5FA');
      this.rimLight.intensity = 0.42;
      this.bloomPass.threshold = 1.12;
      this.bloomPass.strength = 0.52;
      this.bloomPass.radius = 0.5;
      this.arenaRimMat.color.set('#323D52');
      this.arenaChassisMat.color.set('#161D2C');
      this.solidPlinthMat.color.set('#80796D');
      this.solidPostMat.color.set('#D4CCBC');
      this.solidCapMat.color.set('#EEE8DC');
      this.scene.fog = new THREE.Fog('#182032', 2500, 4400);
    }
  }

  /** Builds a charming Link's-Awakening / Nintendo-style rounded puffy tree! */
  private createStylizedRoundedTree(
    trunkMat: THREE.Material,
    leafA: THREE.Material,
    leafB: THREE.Material,
    scale: number,
  ): THREE.Group {
    const tree = new THREE.Group();

    const sh = new THREE.Mesh(new THREE.PlaneGeometry(66, 66), this.contactShadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.6;
    tree.add(sh);

    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 7.8, 24, 10), trunkMat);
    trunk.position.y = 12;
    trunk.castShadow = true;
    tree.add(trunk);

    const puffs: Array<[number, number, number, number, boolean]> = [
      [0, 38, 0, 21, true],
      [-13, 31, 8, 15, false],
      [14, 32, 6, 14.5, false],
      [2, 33, -12, 15.5, true],
      [0, 50, 2, 13.5, true],
    ];
    for (const [px, py, pz, r, useA] of puffs) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 2), useA ? leafA : leafB);
      m.position.set(px, py, pz);
      m.castShadow = true;
      m.receiveShadow = true;
      tree.add(m);
    }

    tree.scale.setScalar(scale);
    return tree;
  }

  private rebuildBackdropScenery(worldW: number, worldH: number): void {
    this.clearGroup(this.backdropGroup);
    const cx = worldW * 0.5;
    const cz = worldH * 0.5;

    if (this.currentBackdrop === 'courtyard') {
      // Painterly meadow ground
      const grass = new THREE.Mesh(
        new THREE.PlaneGeometry(worldW + 2800, worldH + 2400),
        new THREE.MeshStandardMaterial({ map: this.meadowTex, roughness: 0.9, metalness: 0 }),
      );
      grass.rotation.x = -Math.PI / 2;
      grass.position.set(cx, -18, cz);
      grass.receiveShadow = true;
      this.backdropGroup.add(grass);

      // Cobblestone terrace walkway framing the arena
      const patio = new THREE.Mesh(
        new RoundedBoxGeometry(worldW + 136, 10, worldH + 136, 4, 18),
        new THREE.MeshStandardMaterial({
          map: this.cobbleTex.map,
          bumpMap: this.cobbleTex.bumpMap,
          bumpScale: 1.5,
          roughness: 0.78,
          metalness: 0.02,
        }),
      );
      patio.position.set(cx, -14, cz);
      patio.receiveShadow = true;
      this.backdropGroup.add(patio);

      // Lush rounded toy trees, flowering bushes, fence posts, crates & oil barrels!
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#835431', roughness: 0.84 });
      const leafA = new THREE.MeshStandardMaterial({ color: '#479A5A', roughness: 0.72 });
      const leafB = new THREE.MeshStandardMaterial({ color: '#357D48', roughness: 0.76 });
      const bushMat = new THREE.MeshStandardMaterial({ color: '#58AA5E', roughness: 0.74 });
      const stoneMat = new THREE.MeshStandardMaterial({ color: '#C8D0D8', roughness: 0.72 });
      const crateMat = new THREE.MeshStandardMaterial({ color: '#C9965B', roughness: 0.74 });
      const barrelRed = new THREE.MeshPhysicalMaterial({ color: '#DC2626', roughness: 0.35, clearcoat: 0.5 });
      const fenceWood = new THREE.MeshStandardMaterial({ color: '#D6B083', roughness: 0.78 });
      const bloomPink = new THREE.MeshStandardMaterial({ color: '#F472B6', roughness: 0.5 });
      const bloomGold = new THREE.MeshStandardMaterial({ color: '#FACC15', roughness: 0.5 });

      const treeSpots: Array<[number, number, number]> = [
        [-132, -80, 1.08],
        [-162, 165, 0.94],
        [-135, worldH - 135, 1.15],
        [-112, worldH + 92, 0.86],
        [worldW + 136, -74, 1.04],
        [worldW + 162, 198, 1.18],
        [worldW + 132, worldH - 120, 0.92],
        [worldW + 118, worldH + 90, 1.02],
        [cx - 310, -135, 0.94],
        [cx + 325, -128, 1.05],
      ];

      for (let i = 0; i < treeSpots.length; i++) {
        const [x, z, sc] = treeSpots[i]!;
        const tree = this.createStylizedRoundedTree(trunkMat, leafA, leafB, sc);
        tree.position.set(x, -18, z);
        this.backdropGroup.add(tree);

        if (i % 2 === 0) {
          const bush = new THREE.Group();
          const b1 = new THREE.Mesh(new THREE.IcosahedronGeometry(14 * sc, 2), bushMat);
          b1.scale.set(1.25, 0.75, 1.05);
          b1.castShadow = true;
          bush.add(b1);
          // Tiny bright flowers perched on bush!
          for (let f = 0; f < 3; f++) {
            const fl = new THREE.Mesh(
              new THREE.SphereGeometry(2.6, 8, 8),
              (i + f) % 2 === 0 ? bloomPink : bloomGold,
            );
            fl.position.set((f - 1) * 7, 7 * sc, (f % 2 === 0 ? 1 : -1) * 5);
            bush.add(fl);
          }
          bush.position.set(x + 34, -10, z + 24);
          this.backdropGroup.add(bush);
        } else {
          const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(12 * sc, 1), stoneMat);
          stone.scale.set(1.3, 0.62, 1.0);
          stone.position.set(x - 26, -12, z + 26);
          stone.castShadow = true;
          this.backdropGroup.add(stone);
        }
      }

      // Cute miniature wooden picket fence segments near left & right flanks
      const addFence = (x: number, z: number, count: number, rotY: number) => {
        const fg = new THREE.Group();
        for (let i = 0; i < count; i++) {
          const post = new THREE.Mesh(new RoundedBoxGeometry(4.5, 22, 4.5, 2, 1), fenceWood);
          post.position.set(i * 18, 11, 0);
          post.castShadow = true;
          fg.add(post);
        }
        const railLen = (count - 1) * 18 + 6;
        for (const ry of [7, 15]) {
          const rail = new THREE.Mesh(new RoundedBoxGeometry(railLen, 3.2, 2.6, 2, 0.8), fenceWood);
          rail.position.set(((count - 1) * 18) * 0.5, ry, 0);
          rail.castShadow = true;
          fg.add(rail);
        }
        fg.position.set(x, -18, z);
        fg.rotation.y = rotY;
        this.backdropGroup.add(fg);
      };
      addFence(-108, 250, 4, Math.PI / 2);
      addFence(worldW + 108, 80, 4, Math.PI / 2);

      // Toy supply crates + shiny red fuel barrels outside courtyard walls
      const crateSpots: Array<[number, number, number]> = [
        [-96, 48, 0.25],
        [-96, 74, -0.16],
        [worldW + 96, worldH - 42, 0.38],
      ];
      for (const [x, z, rot] of crateSpots) {
        const box = new THREE.Mesh(new RoundedBoxGeometry(22, 18, 22, 2, 2.5), crateMat);
        box.position.set(x, -9, z);
        box.rotation.y = rot;
        box.castShadow = true;
        box.receiveShadow = true;
        this.backdropGroup.add(box);
      }

      const barrelSpots: Array<[number, number]> = [
        [-102, worldH - 45],
        [worldW + 102, 290],
      ];
      for (const [x, z] of barrelSpots) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 20, 14), barrelRed);
        barrel.position.set(x, -8, z);
        barrel.castShadow = true;
        this.backdropGroup.add(barrel);
      }
    } else if (this.currentBackdrop === 'studio') {
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(worldW + 2800, worldH + 2400),
        new THREE.MeshStandardMaterial({ color: '#E3E9F0', roughness: 0.85, metalness: 0 }),
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(cx, -24, cz);
      floor.receiveShadow = true;
      this.backdropGroup.add(floor);

      const plinth = new THREE.Mesh(
        new RoundedBoxGeometry(worldW + 128, 12, worldH + 128, 4, 18),
        new THREE.MeshStandardMaterial({ color: '#F5F7FA', roughness: 0.56, metalness: 0.04 }),
      );
      plinth.position.set(cx, -18, cz);
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      this.backdropGroup.add(plinth);
    } else {
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(worldW + 2800, worldH + 2400),
        new THREE.MeshStandardMaterial({ color: '#1A2133', roughness: 0.88, metalness: 0.08 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(cx, -24, cz);
      ground.receiveShadow = true;
      this.backdropGroup.add(ground);

      const plinth = new THREE.Mesh(
        new RoundedBoxGeometry(worldW + 122, 12, worldH + 122, 4, 18),
        new THREE.MeshStandardMaterial({ color: '#273148', roughness: 0.5, metalness: 0.16 }),
      );
      plinth.position.set(cx, -18, cz);
      plinth.receiveShadow = true;
      this.backdropGroup.add(plinth);
    }
  }

  public resize(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.builtCols > 0) {
      this.frameCamera(this.builtCols * 100, this.builtRows * 100);
    }
  }

  public screenToWorld(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(plane, hit)) {
      return { x: hit.x, y: hit.z };
    }
    return null;
  }

  private frameCamera(worldW: number, worldH: number): void {
    const cx = worldW * 0.5;
    const cz = worldH * 0.5;
    this.baseLookAt.set(cx, 0, cz + 6);

    const padW = worldW + 220;
    const padH = worldH + 230;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * this.camera.aspect);

    const distH = (padH * 0.5) / Math.tan(vFovRad * 0.5);
    const distW = (padW * 0.5) / Math.tan(hFovRad * 0.5);
    const dist = Math.max(distH, distW) * 1.01;

    const tiltRad = THREE.MathUtils.degToRad(22);
    this.baseCameraPos.set(
      cx,
      Math.cos(tiltRad) * dist,
      cz + 6 + Math.sin(tiltRad) * dist,
    );
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(this.baseLookAt);

    this.sunLight.target.position.set(cx, 0, cz);
    this.sunLight.position.set(cx - 440, 560, cz - 280);
    this.sunLight.target.updateMatrixWorld();
  }

  private rebuildPlatform(maze: Maze): void {
    this.clearGroup(this.platformGroup);
    this.clearGroup(this.floorFxGroup);
    this.portalRings.length = 0;
    this.portalVortices.length = 0;
    this.boostMeshes.length = 0;

    const worldW = maze.cols * maze.cellSize;
    const worldH = maze.rows * maze.cellSize;
    this.builtCols = maze.cols;
    this.builtRows = maze.rows;
    this.lastMazeRef = maze;

    if (this.floorSurface) this.floorSurface.dispose();
    this.floorSurface = new FloorDecalSurface(
      maze.cols,
      maze.rows,
      maze.cellSize,
      this.currentBackdrop === 'evening',
    );
    this.floorSurface.compose(maze);

    // 1. Arena floor plane with rounded stone pavers + baked wall AO + tread/scorch decals
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorSurface.texture,
      roughness: 0.58,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW + 16, worldH + 16), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(worldW * 0.5, 0, worldH * 0.5);
    floorMesh.receiveShadow = true;
    this.platformGroup.add(floorMesh);

    // 2. Sculpted arena chassis base seated cleanly at y=-12 (top at y=-3, zero Z-fighting!)
    const chassis = new THREE.Mesh(
      new RoundedBoxGeometry(worldW + 72, 18, worldH + 72, 4, 14),
      this.arenaChassisMat,
    );
    chassis.position.set(worldW * 0.5, -12, worldH * 0.5);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.platformGroup.add(chassis);

    // 3. Clean rounded perimeter bumper rails
    const rimThick = 22;
    const rimHeight = 28;
    const rimBars: Array<[number, number, number, number]> = [
      [worldW * 0.5, -rimThick * 0.5 - 5, worldW + rimThick * 2 + 10, rimThick],
      [worldW * 0.5, worldH + rimThick * 0.5 + 5, worldW + rimThick * 2 + 10, rimThick],
      [-rimThick * 0.5 - 5, worldH * 0.5, rimThick, worldH + 14],
      [worldW + rimThick * 0.5 + 5, worldH * 0.5, rimThick, worldH + 14],
    ];
    for (const [x, z, w, d] of rimBars) {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, rimHeight, d, 3, 5), this.arenaRimMat);
      m.position.set(x, rimHeight * 0.5 - 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.platformGroup.add(m);
    }

    // Corner bollards with brushed-steel top cap
    const cornerGeo = new RoundedBoxGeometry(28, rimHeight + 4, 28, 3, 7);
    const cornerCapGeo = new THREE.CylinderGeometry(7.5, 8.2, 3, 16);
    const corners: Array<[number, number]> = [
      [-16, -16],
      [worldW + 16, -16],
      [-16, worldH + 16],
      [worldW + 16, worldH + 16],
    ];
    for (const [x, z] of corners) {
      const cMesh = new THREE.Mesh(cornerGeo, this.solidPostMat);
      cMesh.position.set(x, (rimHeight + 4) * 0.5 - 2, z);
      cMesh.castShadow = true;
      cMesh.receiveShadow = true;
      this.platformGroup.add(cMesh);

      const cap = new THREE.Mesh(cornerCapGeo, this.solidCapMat);
      cap.position.set(x, rimHeight + 3.2, z);
      this.platformGroup.add(cap);
    }

    // 4. Boost pads
    for (const pad of maze.boostPads) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(64, 64), this.boostMat);
      plane.rotation.x = -Math.PI / 2;
      plane.rotation.z = -Math.atan2(pad.dirY, pad.dirX);
      plane.position.set(pad.x, 0.9, pad.y);
      this.floorFxGroup.add(plane);
      this.boostMeshes.push(plane);
    }

    // 5. Glowing Cyan & Magenta swirling vortex portals (triggers selective UnrealBloomPass!)
    for (const p of maze.portals) {
      const hex = p.color === 'cyan' ? '#00D4FF' : '#E040FB';
      const coreHex = p.color === 'cyan' ? '#E0F7FA' : '#FCE4EC';

      const housing = new THREE.Mesh(
        new THREE.TorusGeometry(p.radius + 3, 3.4, 12, 36),
        this.arenaChassisMat,
      );
      housing.rotation.x = Math.PI / 2;
      housing.position.set(p.x, 2, p.y);
      this.floorFxGroup.add(housing);

      const baseRing = new THREE.Mesh(
        new THREE.TorusGeometry(p.radius, 3.4, 14, 36),
        new THREE.MeshStandardMaterial({
          color: coreHex,
          emissive: hex,
          emissiveIntensity: 3.4,
          roughness: 0.14,
        }),
      );
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.set(p.x, 3.5, p.y);
      this.floorFxGroup.add(baseRing);
      this.portalRings.push(baseRing);

      const vortex = new THREE.Mesh(
        new THREE.CircleGeometry(p.radius - 1.5, 28),
        p.color === 'cyan' ? this.portalCyanVortexMat : this.portalMagentaVortexMat,
      );
      vortex.rotation.x = -Math.PI / 2;
      vortex.position.set(p.x, 1.3, p.y);
      this.floorFxGroup.add(vortex);
      this.portalVortices.push(vortex);

      const light = new THREE.PointLight(hex, 4400, 180, 2);
      light.position.set(p.x, 22, p.y);
      this.floorFxGroup.add(light);
    }

    this.rebuildBackdropScenery(worldW, worldH);
    this.frameCamera(worldW, worldH);
  }

  private rebuildWalls(maze: Maze): void {
    this.clearGroup(this.wallGroup);
    this.lastMazeRef = maze;
    this.floorSurface?.compose(maze);

    const cs = maze.cellSize;
    const thick = VISUAL_WALL_THICK;
    const wLen = cs - thick * 0.6;

    const plinthHGeo = new RoundedBoxGeometry(wLen + 2, 7, thick + 3.2, 2, 1.8);
    const plinthVGeo = new RoundedBoxGeometry(thick + 3.2, 7, wLen + 2, 2, 1.8);
    const solidHGeo = new RoundedBoxGeometry(wLen, WALL_HEIGHT, thick, 3, 3);
    const solidVGeo = new RoundedBoxGeometry(thick, WALL_HEIGHT, wLen, 3, 3);
    const capHGeo = new RoundedBoxGeometry(wLen - 4, 3.4, thick - 2, 2, 1.2);
    const capVGeo = new RoundedBoxGeometry(thick - 2, 3.4, wLen - 4, 2, 1.2);

    // Horizontal walls
    for (let r = 1; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        const edge = maze.hWalls[r]![c]!;
        if (edge.kind !== 'solid' && edge.kind !== 'crackable') continue;

        if (edge.kind === 'crackable') {
          this.addSculpted3DBrickWall((c + 0.5) * cs, r * cs, edge.hp <= 1, false, edge.seed);
        } else {
          const plinth = new THREE.Mesh(plinthHGeo, this.solidPlinthMat);
          plinth.position.set((c + 0.5) * cs, 3.5, r * cs);
          plinth.receiveShadow = true;
          this.wallGroup.add(plinth);

          const mesh = new THREE.Mesh(solidHGeo, this.solidWallMat);
          mesh.position.set((c + 0.5) * cs, WALL_HEIGHT * 0.5, r * cs);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.wallGroup.add(mesh);

          const cap = new THREE.Mesh(capHGeo, this.solidCapMat);
          cap.position.set((c + 0.5) * cs, WALL_HEIGHT + 0.7, r * cs);
          cap.castShadow = true;
          this.wallGroup.add(cap);
        }
      }
    }

    // Vertical walls
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 1; c < maze.cols; c++) {
        const edge = maze.vWalls[r]![c]!;
        if (edge.kind !== 'solid' && edge.kind !== 'crackable') continue;

        if (edge.kind === 'crackable') {
          this.addSculpted3DBrickWall(c * cs, (r + 0.5) * cs, edge.hp <= 1, true, edge.seed);
        } else {
          const plinth = new THREE.Mesh(plinthVGeo, this.solidPlinthMat);
          plinth.position.set(c * cs, 3.5, (r + 0.5) * cs);
          plinth.receiveShadow = true;
          this.wallGroup.add(plinth);

          const mesh = new THREE.Mesh(solidVGeo, this.solidWallMat);
          mesh.position.set(c * cs, WALL_HEIGHT * 0.5, (r + 0.5) * cs);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.wallGroup.add(mesh);

          const cap = new THREE.Mesh(capVGeo, this.solidCapMat);
          cap.position.set(c * cs, WALL_HEIGHT + 0.7, (r + 0.5) * cs);
          cap.castShadow = true;
          this.wallGroup.add(cap);
        }
      }
    }

    // Beveled molded corner pillars with brushed-steel top rivet stud
    const postGeo = new RoundedBoxGeometry(thick + 4.8, POST_HEIGHT, thick + 4.8, 3, 4);
    const studGeo = new THREE.CylinderGeometry(5.2, 6, 3, 16);

    for (let r = 0; r <= maze.rows; r++) {
      for (let c = 0; c <= maze.cols; c++) {
        const hasInterior =
          (r > 0 && r < maze.rows && c < maze.cols && (maze.hWalls[r]![c]!.kind === 'solid' || maze.hWalls[r]![c]!.kind === 'crackable')) ||
          (r > 0 && r < maze.rows && c > 0 && (maze.hWalls[r]![c - 1]!.kind === 'solid' || maze.hWalls[r]![c - 1]!.kind === 'crackable')) ||
          (c > 0 && c < maze.cols && r < maze.rows && (maze.vWalls[r]![c]!.kind === 'solid' || maze.vWalls[r]![c]!.kind === 'crackable')) ||
          (c > 0 && c < maze.cols && r > 0 && (maze.vWalls[r - 1]![c]!.kind === 'solid' || maze.vWalls[r - 1]![c]!.kind === 'crackable'));

        if (!hasInterior) continue;

        const post = new THREE.Mesh(postGeo, this.solidPostMat);
        post.position.set(c * cs, POST_HEIGHT * 0.5, r * cs);
        post.castShadow = true;
        post.receiveShadow = true;
        this.wallGroup.add(post);

        const stud = new THREE.Mesh(studGeo, this.solidCapMat);
        stud.position.set(c * cs, POST_HEIGHT + 1.2, r * cs);
        this.wallGroup.add(stud);
      }
    }
  }

  private addSculpted3DBrickWall(
    x: number,
    z: number,
    cracked: boolean,
    vertical: boolean,
    seed: number,
  ): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    if (vertical) group.rotation.y = Math.PI / 2;

    const coreH = cracked ? 19 : 29;
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(82, coreH, VISUAL_WALL_THICK - 2.4),
      this.mortarCoreMat,
    );
    core.position.y = coreH * 0.5;
    core.castShadow = true;
    core.receiveShadow = true;
    group.add(core);

    const rowHeights = [5.2, 15.2, 25.2];
    for (let row = 0; row < rowHeights.length; row++) {
      const y = rowHeights[row]!;
      const staggered = row % 2 === 1;
      const slots: Array<{ bx: number; half: boolean }> = staggered
        ? [
            { bx: -36.5, half: true },
            { bx: -21, half: false },
            { bx: 0, half: false },
            { bx: 21, half: false },
            { bx: 36.5, half: true },
          ]
        : [
            { bx: -31.5, half: false },
            { bx: -10.5, half: false },
            { bx: 10.5, half: false },
            { bx: 31.5, half: false },
          ];

      for (let idx = 0; idx < slots.length; idx++) {
        if (cracked && row === 2 && (idx === 1 || idx === 2)) continue;
        if (cracked && row === 1 && idx === 2) continue;

        const slot = slots[idx]!;
        const mat = this.brickShades[(seed + row * 5 + idx * 3) % this.brickShades.length]!;
        const brick = new THREE.Mesh(slot.half ? this.brickHalfGeo : this.brickUnitGeo, mat);
        brick.position.set(slot.bx, y, 0);
        if (cracked && row === 2) {
          brick.rotation.z = idx === 0 ? 0.09 : -0.1;
        }
        brick.castShadow = true;
        brick.receiveShadow = true;
        group.add(brick);
      }
    }

    this.wallGroup.add(group);
  }

  private buildTankVisual(skin: TankSkin): TankVisual {
    const root = new THREE.Group();

    // Soft grounded contact shadow
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(54, 44), this.contactShadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(2.5, 0.7, 2.5);
    root.add(shadowPlane);

    // Subtle crisp player-color ring on the ground for effortless 4-player readability!
    const playerRing = new THREE.Mesh(
      new THREE.RingGeometry(24, 27, 32),
      new THREE.MeshBasicMaterial({
        color: skin.bodyHex,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      }),
    );
    playerRing.rotation.x = -Math.PI / 2;
    playerRing.position.y = 0.85;
    root.add(playerRing);

    const bodyTiltGroup = new THREE.Group();
    bodyTiltGroup.scale.setScalar(1.06);
    root.add(bodyTiltGroup);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: skin.bodyHex,
      roughness: 0.16,
      metalness: 0.06,
      clearcoat: 0.98,
      clearcoatRoughness: 0.07,
    });
    const turretMat = new THREE.MeshPhysicalMaterial({
      color: skin.turretHex,
      roughness: 0.15,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: skin.accentHex,
      roughness: 0.24,
      metalness: 0.18,
    });

    // Sculpted treads with individual molded rubber tread ribs + chrome rollers + curved side skirts!
    const ribGeo = new THREE.BoxGeometry(2.4, 1.4, 8.6);
    for (const side of [-1, 1] as const) {
      const tread = new THREE.Mesh(new RoundedBoxGeometry(40, 9.2, 8.2, 3, 3.2), this.rubberMat);
      tread.position.set(0, 4.9, side * 13.8);
      tread.castShadow = true;
      tread.receiveShadow = true;
      bodyTiltGroup.add(tread);

      // Visible top/front track pads so treads look super tactile from above
      for (const rx of [-15, -9, -3, 3, 9, 15]) {
        const rib = new THREE.Mesh(ribGeo, this.solidPlinthMat);
        rib.position.set(rx, 9.6, side * 13.8);
        bodyTiltGroup.add(rib);
      }

      const fender = new THREE.Mesh(new RoundedBoxGeometry(36, 2.8, 7.6, 2, 1.2), bodyMat);
      fender.position.set(0, 10.6, side * 12.6);
      fender.castShadow = true;
      bodyTiltGroup.add(fender);

      for (const wx of [-12.5, 0, 12.5]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 8.9, 12), this.chromeMat);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 4.5, side * 13.8);
        bodyTiltGroup.add(wheel);
      }
    }

    // Smooth chamfered extruded glossy ABS hull
    const hull = new THREE.Mesh(this.tankHullGeo, bodyMat);
    hull.castShadow = true;
    hull.receiveShadow = true;
    bodyTiltGroup.add(hull);

    // Blooming warm headlights & red tail lights
    const headLampMat = new THREE.MeshStandardMaterial({
      color: '#FEFCE8',
      emissive: '#FDE047',
      emissiveIntensity: 2.4,
      roughness: 0.15,
    });
    const tailLampMat = new THREE.MeshStandardMaterial({
      color: '#FECACA',
      emissive: '#EF4444',
      emissiveIntensity: 2.1,
      roughness: 0.2,
    });
    for (const lz of [-7.2, 7.2]) {
      const hLamp = new THREE.Mesh(new THREE.SphereGeometry(2.3, 10, 10), headLampMat);
      hLamp.position.set(19.5, 11.4, lz);
      bodyTiltGroup.add(hLamp);

      const tLamp = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 3.8), tailLampMat);
      tLamp.position.set(-19.5, 11.2, lz);
      bodyTiltGroup.add(tLamp);
    }

    // Rear engine louvers + stowage box + dual chrome exhausts
    const grille = new THREE.Mesh(new RoundedBoxGeometry(7.5, 1.8, 15, 2, 0.5), this.rubberMat);
    grille.position.set(-12, 16.5, 0);
    bodyTiltGroup.add(grille);

    const stowage = new THREE.Mesh(new RoundedBoxGeometry(4.5, 4.5, 9, 2, 1), accentMat);
    stowage.position.set(-17.8, 14.5, 0);
    stowage.castShadow = true;
    bodyTiltGroup.add(stowage);

    for (const ez of [-6.4, 6.4]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.7, 6.2, 8), this.chromeMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.set(-20.4, 10.6, ez);
      bodyTiltGroup.add(pipe);
    }

    // Top decal plate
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

    // Turret group (4 styles)
    const turretGroup = new THREE.Group();
    turretGroup.position.set(1.5, 16.6, 0);
    bodyTiltGroup.add(turretGroup);

    if (skin.turretStyle === 'heavy') {
      const base = new THREE.Mesh(new RoundedBoxGeometry(21, 10.6, 19.5, 3, 3.4), turretMat);
      base.position.y = 4.6;
      base.castShadow = true;
      turretGroup.add(base);
    } else if (skin.turretStyle === 'buggy') {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(10.8, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
        turretMat,
      );
      dome.scale.set(1.25, 0.9, 1.0);
      dome.castShadow = true;
      turretGroup.add(dome);
      const wing = new THREE.Mesh(new RoundedBoxGeometry(5, 2.4, 21, 2, 0.8), accentMat);
      wing.position.set(-14, 2.8, 0);
      turretGroup.add(wing);
    } else {
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(9.2, 11.9, 8.8, 24), turretMat);
      dome.position.y = 4.2;
      dome.castShadow = true;
      turretGroup.add(dome);
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(9.3, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.44),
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

    // Wobbling spring antenna
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 13, 6), this.rubberMat);
    stem.position.set(-6.5, 14.5, 5.5);
    turretGroup.add(stem);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(2.3, 10, 10), accentMat);
    antennaTip.position.set(-6.5, 21.5, 5.5);
    turretGroup.add(antennaTip);

    // Recoiling barrel group with recoil collar + flared muzzle brake
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(8.5, 4.8, 0);
    turretGroup.add(barrelGroup);

    const addBarrel = (zOff: number, rad: number, len: number) => {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.38, rad * 1.44, 4.2, 14), this.chromeMat);
      collar.rotation.z = -Math.PI / 2;
      collar.position.set(3.2, 0, zOff);
      barrelGroup.add(collar);

      const tube = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 1.18, len, 14), turretMat);
      tube.rotation.z = -Math.PI / 2;
      tube.position.set(len * 0.5, 0, zOff);
      tube.castShadow = true;
      barrelGroup.add(tube);

      const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.46, rad * 1.32, 4.2, 14), this.rubberMat);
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

    // Live mounted special-weapon attachments
    const laserBadge = new THREE.Mesh(
      new THREE.SphereGeometry(3.6, 10, 10),
      new THREE.MeshStandardMaterial({ color: '#FCA5A5', emissive: '#EF4444', emissiveIntensity: 2.6 }),
    );
    laserBadge.position.set(17, 4.2, 0);
    laserBadge.visible = false;
    barrelGroup.add(laserBadge);

    const homingBadge = new THREE.Mesh(
      new RoundedBoxGeometry(10, 5.5, 7, 2, 1.4),
      new THREE.MeshStandardMaterial({ color: '#F97316', emissive: '#EA580C', emissiveIntensity: 1.2 }),
    );
    homingBadge.position.set(1, 11.4, 6.5);
    homingBadge.visible = false;
    turretGroup.add(homingBadge);

    const gatlingBadge = new THREE.Mesh(
      new THREE.CylinderGeometry(4.2, 4.2, 14, 12),
      new THREE.MeshStandardMaterial({ color: '#FACC15', metalness: 0.75, roughness: 0.22 }),
    );
    gatlingBadge.rotation.z = -Math.PI / 2;
    gatlingBadge.position.set(13, 0, 0);
    gatlingBadge.visible = false;
    barrelGroup.add(gatlingBadge);

    const fragBadge = new THREE.Mesh(new THREE.SphereGeometry(4.6, 12, 10), this.fragMat);
    fragBadge.position.set(0, 13.5, 0);
    fragBadge.visible = false;
    turretGroup.add(fragBadge);

    const mineBadge = new THREE.Mesh(
      new THREE.CylinderGeometry(4.5, 5, 3, 12),
      new THREE.MeshStandardMaterial({ color: '#475569', emissive: '#EF4444', emissiveIntensity: 1.4 }),
    );
    mineBadge.position.set(-8, 11, 0);
    mineBadge.visible = false;
    turretGroup.add(mineBadge);

    const shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(29, 24, 18),
      new THREE.MeshPhysicalMaterial({
        color: '#38BDF8',
        emissive: '#0284C7',
        emissiveIntensity: 1.15,
        transparent: true,
        opacity: 0.3,
        roughness: 0.08,
        metalness: 0.1,
        depthWrite: false,
      }),
    );
    shieldMesh.position.y = 14;
    shieldMesh.visible = false;
    root.add(shieldMesh);

    const skinKey = `${skin.colorId}|${skin.turretStyle}|${skin.decal}`;
    return {
      root,
      bodyTiltGroup,
      turretGroup,
      barrelGroup,
      antennaTip,
      shieldMesh,
      weaponBadges: {
        laser: laserBadge,
        homing: homingBadge,
        gatling: gatlingBadge,
        frag: fragBadge,
        mine: mineBadge,
      },
      skinKey,
      wobblePhase: 0,
      smokeTimer: 0,
      prevSpeed: 0,
      pitchAngle: 0,
    };
  }

  private triggerFlash(x: number, y: number, color: string, intensity = 5500, dur = 0.14): void {
    this.flashLight.position.set(x, 26, y);
    this.flashLight.color.set(color);
    this.flashLight.intensity = intensity;
    this.flashTimer = Math.max(this.flashTimer, dur);
  }

  private spawnGlowBurst(x: number, y: number, color = '#FEF08A', size = 34, dur = 0.18): void {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sp.position.set(x, 16, y);
    sp.scale.set(size, size, 1);
    this.fxGroup.add(sp);
    this.particles.push({
      mesh: sp,
      vx: 0,
      vy: 8,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      life: dur,
      maxLife: dur,
      kind: 'glow',
      startScale: size * 0.7,
      endScale: size * 1.6,
    });
  }

  private spawnShockwaveRing(x: number, y: number, color = '#FEF08A', endScale = 52): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 3, y);
    this.fxGroup.add(mesh);
    this.particles.push({
      mesh,
      vx: 0,
      vy: 0,
      vz: 0,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.34,
      maxLife: 0.34,
      kind: 'ring',
      startScale: 8,
      endScale,
    });
  }

  private spawnExhaustWisp(x: number, y: number, angle: number): void {
    const bx = x - Math.cos(angle) * 22;
    const by = y - Math.sin(angle) * 22;
    const mat = new THREE.MeshBasicMaterial({
      color: '#F8FAFC',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.puffGeo, mat);
    mesh.position.set(bx + (Math.random() - 0.5) * 6, 11, by + (Math.random() - 0.5) * 6);
    this.fxGroup.add(mesh);
    this.particles.push({
      mesh,
      vx: -Math.cos(angle) * 18 + (Math.random() - 0.5) * 12,
      vy: 18 + Math.random() * 14,
      vz: -Math.sin(angle) * 18 + (Math.random() - 0.5) * 12,
      rx: 0,
      ry: 0,
      rz: 0,
      life: 0.3,
      maxLife: 0.3,
      kind: 'exhaust',
      startScale: 2.6,
      endScale: 7.0,
    });
  }

  private spawnBrickExplosion(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const mat = this.brickShades[i % this.brickShades.length]!;
      const mesh = new THREE.Mesh(this.brickDebrisGeo, mat);
      mesh.castShadow = true;
      mesh.position.set(x + (Math.random() - 0.5) * 18, 10 + Math.random() * 16, y + (Math.random() - 0.5) * 18);
      this.fxGroup.add(mesh);

      const a = Math.random() * Math.PI * 2;
      const spd = 75 + Math.random() * 155;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 130 + Math.random() * 175,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 14,
        ry: (Math.random() - 0.5) * 14,
        rz: (Math.random() - 0.5) * 14,
        life: 0.95 + Math.random() * 0.45,
        maxLife: 1.4,
        kind: 'brick',
        startScale: 1,
        endScale: 0.1,
      });
    }
  }

  private spawnCartoonExplosion(x: number, y: number, scale = 1): void {
    this.spawnGlowBurst(x, y, '#FDBA74', 84 * scale, 0.34);
    const puffCount = Math.round(12 * scale);
    for (let i = 0; i < puffCount; i++) {
      const isCore = i < 4;
      const mat = new THREE.MeshStandardMaterial({
        color: isCore ? '#FFF3C4' : '#FFE8C8',
        emissive: isCore ? '#FF7A18' : '#EA580C',
        emissiveIntensity: isCore ? 3.2 : 0.48,
        roughness: 0.78,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(this.puffGeo, mat);
      const a = Math.random() * Math.PI * 2;
      const r = isCore ? Math.random() * 8 : 6 + Math.random() * 18 * scale;
      mesh.position.set(x + Math.cos(a) * r, 12 + Math.random() * 16 * scale, y + Math.sin(a) * r);
      this.fxGroup.add(mesh);

      const s = (isCore ? 15 : 10 + Math.random() * 9) * scale;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * (28 + Math.random() * 48),
        vy: 38 + Math.random() * 54,
        vz: Math.sin(a) * (28 + Math.random() * 48),
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0.38 + Math.random() * 0.3,
        maxLife: 0.68,
        kind: 'puff',
        startScale: s * 0.5,
        endScale: s * 1.5,
      });
    }
  }

  private spawnSparks(x: number, y: number, nx: number, ny: number, color = '#FEF08A', count = 9): void {
    const baseAngle = Math.atan2(ny, nx);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      const a = baseAngle + (Math.random() - 0.5) * 1.7;
      mesh.position.set(x, 15 + (Math.random() - 0.5) * 4, y);
      mesh.rotation.y = -a;
      this.fxGroup.add(mesh);
      const spd = 140 + Math.random() * 200;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 35 + Math.random() * 70,
        vz: Math.sin(a) * spd,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0.18 + Math.random() * 0.15,
        maxLife: 0.33,
        kind: 'spark',
        startScale: 1.25,
        endScale: 0.08,
      });
    }
  }

  private spawnTankChunks(x: number, y: number, colorHex: string): void {
    const mat = new THREE.MeshPhysicalMaterial({ color: colorHex, clearcoat: 0.85, roughness: 0.22 });
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(this.chunkGeo, mat);
      mesh.castShadow = true;
      mesh.position.set(x, 15, y);
      this.fxGroup.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const spd = 95 + Math.random() * 175;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 150 + Math.random() * 195,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 16,
        ry: (Math.random() - 0.5) * 16,
        rz: (Math.random() - 0.5) * 16,
        life: 1.05 + Math.random() * 0.45,
        maxLife: 1.5,
        kind: 'chunk',
        startScale: 1.0,
        endScale: 0.1,
      });
    }
  }

  public handleEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'tread' && this.floorSurface) {
        this.floorSurface.stampTread(ev.x, ev.y, ev.angle);
      } else if (ev.type === 'ricochet') {
        this.spawnSparks(ev.x, ev.y, ev.nx, ev.ny, '#FEF08A', 9);
        this.spawnGlowBurst(ev.x, ev.y, '#FEF08A', 32, 0.16);
        this.spawnShockwaveRing(ev.x, ev.y, '#FEF08A', 22);
      } else if (ev.type === 'shot') {
        this.spawnSparks(ev.x, ev.y, Math.cos(ev.angle), Math.sin(ev.angle), '#FDE68A', 5);
        this.spawnGlowBurst(ev.x, ev.y, '#FEF08A', 28, 0.11);
        this.triggerFlash(ev.x, ev.y, '#FEF08A', 3800, 0.09);
      } else if (ev.type === 'wall_crack') {
        this.spawnBrickExplosion(ev.x, ev.y, 7);
        this.spawnGlowBurst(ev.x, ev.y, '#FB923C', 34, 0.18);
      } else if (ev.type === 'wall_break') {
        this.spawnBrickExplosion(ev.x, ev.y, 16);
        this.spawnCartoonExplosion(ev.x, ev.y, 1.15);
        this.spawnShockwaveRing(ev.x, ev.y, '#FB923C', 50);
        this.triggerFlash(ev.x, ev.y, '#FB923C', 7000, 0.16);
        this.floorSurface?.stampScorch(ev.x, ev.y, 36);
        this.triggerShake(0.18, 6);
      } else if (ev.type === 'tank_destroyed') {
        this.spawnCartoonExplosion(ev.x, ev.y, 1.48);
        this.spawnTankChunks(ev.x, ev.y, ev.colorHex);
        this.spawnShockwaveRing(ev.x, ev.y, '#FDE047', 74);
        this.triggerFlash(ev.x, ev.y, '#FB923C', 9000, 0.22);
        this.floorSurface?.stampScorch(ev.x, ev.y, 44);
        this.triggerShake(0.28, 11);
      } else if (ev.type === 'frag_explode' || ev.type === 'mine_explode') {
        this.spawnCartoonExplosion(ev.x, ev.y, 1.25);
        this.spawnShockwaveRing(ev.x, ev.y, '#F97316', 58);
        this.triggerFlash(ev.x, ev.y, '#F97316', 7800, 0.18);
        this.floorSurface?.stampScorch(ev.x, ev.y, 40);
        this.triggerShake(0.22, 8);
      } else if (ev.type === 'shield_break') {
        this.spawnSparks(ev.x, ev.y, 0, 1, '#38BDF8', 16);
        this.spawnShockwaveRing(ev.x, ev.y, '#38BDF8', 54);
      } else if (ev.type === 'portal') {
        const col = ev.color === 'cyan' ? '#22D3EE' : '#E879F9';
        this.spawnSparks(ev.x1, ev.y1, 1, 0, col, 9);
        this.spawnSparks(ev.x2, ev.y2, -1, 0, col, 9);
        this.spawnGlowBurst(ev.x2, ev.y2, col, 48, 0.22);
        this.spawnShockwaveRing(ev.x2, ev.y2, col, 40);
      } else if (ev.type === 'boost') {
        this.spawnSparks(ev.x, ev.y, 1, 0, '#FACC15', 7);
      }
    }
  }

  private triggerShake(duration: number, magnitude: number): void {
    if (this.reducedMotion) return;
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeMag = Math.max(this.shakeMag, magnitude);
  }

  public render(
    state: SimState,
    laserPreviews: ReadonlyArray<{ points: Array<{ x: number; y: number; jumped?: boolean }>; color: string }>,
    dt: number,
  ): void {
    if (state.maze.seed !== this.builtMazeSeed || state.maze.cols !== this.builtCols || state.maze.rows !== this.builtRows) {
      this.builtMazeSeed = state.maze.seed;
      this.builtMazeVersion = -1;
      this.rebuildPlatform(state.maze);
      this.clearParticles();
    }
    if (state.maze.version !== this.builtMazeVersion) {
      this.builtMazeVersion = state.maze.version;
      this.rebuildWalls(state.maze);
    }

    for (let i = 0; i < this.portalRings.length; i++) {
      const ring = this.portalRings[i]!;
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(state.time * 4.5 + i * Math.PI) * 0.06;
      ring.scale.set(pulse, pulse, 1);
    }
    for (let i = 0; i < this.portalVortices.length; i++) {
      const v = this.portalVortices[i]!;
      if (!this.reducedMotion) {
        v.rotation.z = state.time * (i % 2 === 0 ? 2.4 : -2.4);
      }
    }
    for (const bm of this.boostMeshes) {
      const pulse = this.reducedMotion ? 0.94 : 0.82 + Math.sin(state.time * 7.5) * 0.18;
      (bm.material as THREE.MeshBasicMaterial).opacity = pulse;
    }

    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      if (this.flashTimer <= 0) this.flashLight.intensity = 0;
      else this.flashLight.intensity *= 0.84;
    }

    // Sync tanks
    const aliveIds = new Set(state.tanks.map((t) => t.id));
    for (const [id, vis] of this.tankVisuals) {
      if (!aliveIds.has(id)) {
        this.dynamicGroup.remove(vis.root);
        this.tankVisuals.delete(id);
      }
    }

    for (const tank of state.tanks) {
      const wantKey = `${tank.skin.colorId}|${tank.skin.turretStyle}|${tank.skin.decal}`;
      let vis = this.tankVisuals.get(tank.id);
      if (!vis || vis.skinKey !== wantKey) {
        if (vis) this.dynamicGroup.remove(vis.root);
        vis = this.buildTankVisual(tank.skin);
        this.dynamicGroup.add(vis.root);
        this.tankVisuals.set(tank.id, vis);
      }
      vis.root.visible = tank.alive;
      if (!tank.alive) continue;

      vis.root.position.set(tank.x, 0, tank.y);
      vis.root.rotation.y = -tank.angle;
      vis.barrelGroup.position.x = 8.5 - tank.recoil;
      vis.shieldMesh.visible = tank.shieldActive;
      if (tank.shieldActive && !this.reducedMotion) {
        vis.shieldMesh.scale.setScalar(1 + Math.sin(state.time * 6) * 0.04);
      }

      vis.weaponBadges.laser.visible = tank.weapon === 'laser';
      vis.weaponBadges.homing.visible = tank.weapon === 'homing';
      vis.weaponBadges.gatling.visible = tank.weapon === 'gatling';
      vis.weaponBadges.frag.visible = tank.weapon === 'frag';
      vis.weaponBadges.mine.visible = tank.weapon === 'mine';

      const fwdSpeed = tank.vx * Math.cos(tank.angle) + tank.vy * Math.sin(tank.angle);
      const accel = (fwdSpeed - vis.prevSpeed) / Math.max(dt, 0.008);
      vis.prevSpeed = fwdSpeed;
      const targetPitch = this.reducedMotion
        ? 0
        : THREE.MathUtils.clamp(accel * 0.00018 + tank.recoil * 0.014, -0.09, 0.11);
      vis.pitchAngle = THREE.MathUtils.lerp(vis.pitchAngle, targetPitch, Math.min(1, dt * 14));
      vis.bodyTiltGroup.rotation.z = vis.pitchAngle;

      const spd = Math.hypot(tank.vx, tank.vy);
      vis.wobblePhase += dt * (4 + spd * 0.06);
      vis.antennaTip.position.x = -6.5 + Math.sin(vis.wobblePhase) * (spd > 5 ? 1.5 : 0.35);

      if (spd > 35 && !this.reducedMotion) {
        vis.smokeTimer -= dt;
        if (vis.smokeTimer <= 0) {
          vis.smokeTimer = tank.boostTimer > 0 ? 0.06 : 0.16;
          this.spawnExhaustWisp(tank.x, tank.y, tank.angle);
        }
      }
    }

    // Sync projectiles
    const activeProjIds = new Set<number>();
    for (const proj of state.projectiles) {
      activeProjIds.add(proj.id);
      let entry = this.projMeshes.get(proj.id);
      if (!entry) {
        const g = new THREE.Group();
        if (proj.kind === 'frag') {
          const orb = new THREE.Mesh(new THREE.SphereGeometry(proj.radius, 12, 10), this.fragMat);
          orb.castShadow = true;
          g.add(orb);
        } else if (proj.kind === 'homing') {
          const body = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.4, 17, 10), this.homingMat);
          body.rotation.z = -Math.PI / 2;
          g.add(body);
          const nose = new THREE.Mesh(new THREE.ConeGeometry(3.6, 7.5, 10), this.fragMat);
          nose.rotation.z = -Math.PI / 2;
          nose.position.x = 11.5;
          g.add(nose);
        } else {
          const len = proj.kind === 'gatling' ? 7 : 13;
          const cap = new THREE.Mesh(new THREE.CapsuleGeometry(proj.radius * 0.78, len * 0.58, 6, 10), this.bulletGoldMat);
          cap.rotation.z = -Math.PI / 2;
          cap.castShadow = true;
          g.add(cap);
        }

        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTex,
            color: proj.kind === 'homing' ? '#FB923C' : '#FEF08A',
            transparent: true,
            opacity: 0.62,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        glow.scale.set(24, 24, 1);
        g.add(glow);

        const trailGeo = new THREE.BufferGeometry();
        const trailMat = new THREE.LineBasicMaterial({
          color: proj.kind === 'homing' ? '#FB923C' : '#FEF08A',
          transparent: true,
          opacity: 0.85,
        });
        const trail = new THREE.Line(trailGeo, trailMat);
        this.dynamicGroup.add(g, trail);
        entry = { mesh: g, trail };
        this.projMeshes.set(proj.id, entry);
      }

      entry.mesh.position.set(proj.x, 16, proj.y);
      entry.mesh.rotation.y = -Math.atan2(proj.vy, proj.vx);

      const pts = proj.trail.map((p) => new THREE.Vector3(p.x, 16, p.y));
      entry.trail.geometry.dispose();
      entry.trail.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    }

    for (const [id, entry] of this.projMeshes) {
      if (!activeProjIds.has(id)) {
        this.dynamicGroup.remove(entry.mesh, entry.trail);
        entry.trail.geometry.dispose();
        this.projMeshes.delete(id);
      }
    }

    // Sync mines
    const activeMineIds = new Set<number>();
    for (const mine of state.mines) {
      activeMineIds.add(mine.id);
      let g = this.mineMeshes.get(mine.id);
      if (!g) {
        g = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(11.5, 13.5, 4.8, 16),
          new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.42, metalness: 0.35 }),
        );
        disc.position.y = 2.5;
        disc.castShadow = true;
        g.add(disc);
        const led = new THREE.Mesh(
          new THREE.SphereGeometry(3.5, 10, 8),
          new THREE.MeshStandardMaterial({
            color: '#FCA5A5',
            emissive: '#EF4444',
            emissiveIntensity: 2.2,
          }),
        );
        led.position.y = 5.6;
        led.name = 'led';
        g.add(led);
        this.dynamicGroup.add(g);
        this.mineMeshes.set(mine.id, g);
      }
      g.position.set(mine.x, 0, mine.y);
      const led = g.getObjectByName('led') as THREE.Mesh | undefined;
      if (led) {
        const blink = mine.armed ? (Math.sin(state.time * 10) > 0.3 ? 2.4 : 0.25) : 0.9;
        (led.material as THREE.MeshStandardMaterial).emissiveIntensity = blink;
      }
    }
    for (const [id, g] of this.mineMeshes) {
      if (!activeMineIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.mineMeshes.delete(id);
      }
    }

    // Sync crates
    const activeCrateIds = new Set<number>();
    for (const crate of state.crates) {
      activeCrateIds.add(crate.id);
      let g = this.crateMeshes.get(crate.id);
      if (!g) {
        g = new THREE.Group();
        const mats = this.crateMats.get(crate.weapon)!;
        const box = new THREE.Mesh(new THREE.BoxGeometry(25, 25, 25), mats);
        box.castShadow = true;
        box.receiveShadow = true;
        box.name = 'box';
        g.add(box);

        const sh = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), this.contactShadowMat);
        sh.rotation.x = -Math.PI / 2;
        sh.position.y = 0.8;
        g.add(sh);

        this.dynamicGroup.add(g);
        this.crateMeshes.set(crate.id, g);
      }
      g.position.set(crate.x, 0, crate.y);
      const box = g.getObjectByName('box');
      if (box) {
        box.position.y = this.reducedMotion ? 15 : 16 + Math.sin(crate.bobPhase) * 3.8;
        box.rotation.y = this.reducedMotion ? 0.35 : crate.bobPhase * 0.48;
      }
    }
    for (const [id, g] of this.crateMeshes) {
      if (!activeCrateIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.crateMeshes.delete(id);
      }
    }

    // Lasers & previews
    for (const l of this.laserLines) {
      this.fxGroup.remove(l);
      l.geometry.dispose();
    }
    this.laserLines.length = 0;

    for (const laser of state.lasers) {
      const alpha = Math.max(0, laser.life / laser.maxLife);
      this.addSegmentedBeam(laser.points, '#EF4444', alpha, false, this.laserLines);
      this.addSegmentedBeam(laser.points, '#FEF08A', alpha * 0.94, false, this.laserLines, 16.8);
    }

    for (const l of this.aimLines) {
      this.fxGroup.remove(l);
      l.geometry.dispose();
    }
    this.aimLines.length = 0;

    for (const prev of laserPreviews) {
      this.addSegmentedBeam(prev.points, '#EF4444', 0.72, true, this.aimLines);
    }

    this.updateParticles(dt);

    if (this.shakeTime > 0 && !this.reducedMotion) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const k = this.shakeTime * 4;
      this.camera.position.set(
        this.baseCameraPos.x + (Math.random() - 0.5) * this.shakeMag * k,
        this.baseCameraPos.y + (Math.random() - 0.5) * this.shakeMag * k * 0.5,
        this.baseCameraPos.z + (Math.random() - 0.5) * this.shakeMag * k,
      );
    } else {
      this.camera.position.copy(this.baseCameraPos);
    }
    this.camera.lookAt(this.baseLookAt);

    // Render through selective UnrealBloomPass composer!
    this.composer.render();
  }

  private addSegmentedBeam(
    points: Array<{ x: number; y: number; jumped?: boolean }>,
    color: string,
    opacity: number,
    dashed: boolean,
    bucket: THREE.Line[],
    yHeight = 16,
  ): void {
    if (points.length < 2) return;
    let seg: THREE.Vector3[] = [];
    const flush = () => {
      if (seg.length < 2) return;
      const geo = new THREE.BufferGeometry().setFromPoints(seg);
      const mat = dashed
        ? new THREE.LineDashedMaterial({ color, dashSize: 10, gapSize: 8, transparent: true, opacity })
        : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      const line = new THREE.Line(geo, mat);
      if (dashed) line.computeLineDistances();
      this.fxGroup.add(line);
      bucket.push(line);
    };

    for (const pt of points) {
      if (pt.jumped) {
        flush();
        seg = [new THREE.Vector3(pt.x, yHeight, pt.y)];
      } else {
        seg.push(new THREE.Vector3(pt.x, yHeight, pt.y));
      }
    }
    flush();
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.fxGroup.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }

      const t = 1 - p.life / p.maxLife;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;

      if (p.kind === 'brick' || p.kind === 'chunk') {
        p.vy -= 580 * dt;
        if (p.mesh.position.y < 3.4) {
          p.mesh.position.y = 3.4;
          p.vy = Math.abs(p.vy) * 0.44;
          p.vx *= 0.72;
          p.vz *= 0.72;
          p.rx *= 0.7;
          p.ry *= 0.7;
          p.rz *= 0.7;
        }
        p.mesh.rotation.x += p.rx * dt;
        p.mesh.rotation.y += p.ry * dt;
        p.mesh.rotation.z += p.rz * dt;
        const sc = t > 0.75 ? THREE.MathUtils.lerp(1, 0.05, (t - 0.75) / 0.25) : 1;
        p.mesh.scale.setScalar(sc);
      } else if (p.kind === 'puff') {
        p.vx *= 0.92;
        p.vy *= 0.92;
        p.vz *= 0.92;
        const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.sqrt(t));
        p.mesh.scale.setScalar(sc);
        ((p.mesh as THREE.Mesh).material as THREE.MeshStandardMaterial).opacity = Math.max(0, (1 - t) * 0.95);
      } else if (p.kind === 'exhaust') {
        const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
        p.mesh.scale.setScalar(sc);
        ((p.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.34);
      } else if (p.kind === 'ring') {
        const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.sqrt(t));
        p.mesh.scale.setScalar(sc);
        ((p.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.85);
      } else if (p.kind === 'glow') {
        const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.sqrt(t));
        p.mesh.scale.set(sc, sc, 1);
        ((p.mesh as THREE.Sprite).material as THREE.SpriteMaterial).opacity = Math.max(0, (1 - t) * 0.9);
      } else if (p.kind === 'spark') {
        p.vx *= 0.9;
        p.vz *= 0.9;
        p.mesh.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, t));
        ((p.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
      }
    }
  }

  private clearParticles(): void {
    for (const p of this.particles) {
      this.fxGroup.remove(p.mesh);
    }
    this.particles = [];
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0]!;
      group.remove(child);
    }
  }

  public dispose(): void {
    this.floorSurface?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
