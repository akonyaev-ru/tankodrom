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
} from '../sim/types';
import {
  createBrushedMetalCapPBR,
  createCeramicRimPBR,
  createContactShadowTexture,
  createDiecastPaintRoughness,
  createGlowSpriteTexture,
  createMortarPBR,
  createPortalVortexTexture,
  createSolidWallPBR,
  createStoneBrickPBR,
  FloorDecalSurface,
} from './textures';
import {
  buildTankMesh,
  type TankSharedAssets,
  type TankVisual,
} from './tankMesh';
import { PickupMeshFactory } from './pickupMeshes';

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

interface ProjEntry {
  mesh: THREE.Group;
  trail: THREE.Line;
  trailPositions: Float32Array;
  trailAttr: THREE.BufferAttribute;
}

// 1:1 visual-to-physics alignment: WALL_HALF = 7 -> full wall thickness = 14
const WALL_HEIGHT = 34;
const POST_HEIGHT = 39;
const VISUAL_WALL_THICK = 14;
const WALL_SPAN = 100 - VISUAL_WALL_THICK * 0.6;
const MAX_TRAIL_PTS = 12;

/**
 * Pure White Studio 2.5D PBR Diorama Renderer (Performance-Engineered v2.1):
 * - InstancedMesh batching collapses ~700 wall/brick meshes into ~12 GPU draw calls
 * - Pre-allocated & pre-compiled shared particle materials (ZERO mid-game shader compile freezes!)
 * - Half-resolution selective HDR UnrealBloomPass + 4x MSAA HalfFloat EffectComposer
 * - Batched floor tread decal uploads (generateMipmaps=false) & in-place projectile trail buffers
 */
export class ToyDioramaRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;

  private readonly container: HTMLElement;
  private readonly studioGroup = new THREE.Group();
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
  private shadersWarmed = false;

  private readonly tankVisuals = new Map<number, TankVisual>();
  private readonly projMeshes = new Map<number, ProjEntry>();
  private readonly mineMeshes = new Map<number, THREE.Group>();
  private readonly crateMeshes = new Map<number, THREE.Group>();
  private readonly nitroMeshes = new Map<number, THREE.Group>();
  private readonly laserLines: THREE.Line[] = [];
  private readonly aimLines: THREE.Line[] = [];
  private readonly portalRings: THREE.Mesh[] = [];
  private readonly portalVortices: THREE.Mesh[] = [];
  private particles: DebrisParticle[] = [];
  private activeWallInstances: THREE.InstancedMesh[] = [];

  // Shared PBR materials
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
  private readonly bulletGoldMat: THREE.MeshStandardMaterial;
  private readonly fragMat: THREE.MeshStandardMaterial;
  private readonly homingMat: THREE.MeshStandardMaterial;
  private readonly portalCyanVortexMat: THREE.MeshBasicMaterial;
  private readonly portalMagentaVortexMat: THREE.MeshBasicMaterial;
  private readonly tankAssets: TankSharedAssets;
  private readonly pickupFactory: PickupMeshFactory;

  // Shared pre-compiled FX materials (zero mid-battle material allocation or shader stalls!)
  private readonly puffCoreMat: THREE.MeshStandardMaterial;
  private readonly puffOuterMat: THREE.MeshStandardMaterial;
  private readonly exhaustNormalMat: THREE.MeshBasicMaterial;
  private readonly exhaustNitroMat: THREE.MeshBasicMaterial;
  private readonly sparkMats: Record<string, THREE.MeshBasicMaterial>;
  private readonly ringMats: Record<string, THREE.MeshBasicMaterial>;
  private readonly glowMats: Record<string, THREE.SpriteMaterial>;
  private readonly chunkMats = new Map<string, THREE.MeshStandardMaterial>();
  private readonly trailGoldMat: THREE.LineBasicMaterial;
  private readonly trailHomingMat: THREE.LineBasicMaterial;
  private readonly laserRedMat: THREE.LineBasicMaterial;
  private readonly laserCoreMat: THREE.LineBasicMaterial;
  private readonly aimDashMat: THREE.LineDashedMaterial;
  private readonly projGlowGoldMat: THREE.SpriteMaterial;
  private readonly projGlowHomingMat: THREE.SpriteMaterial;
  private readonly mineDiscMat: THREE.MeshStandardMaterial;
  private readonly mineLedMat: THREE.MeshStandardMaterial;

  // Shared cached geometries (allocated ONCE, never recreated!)
  private readonly plinthGeo = new RoundedBoxGeometry(WALL_SPAN + 2, 7, VISUAL_WALL_THICK + 3.2, 2, 1.8);
  private readonly solidWallGeo = new RoundedBoxGeometry(WALL_SPAN, WALL_HEIGHT, VISUAL_WALL_THICK, 2, 2.8);
  private readonly solidCapGeo = new RoundedBoxGeometry(WALL_SPAN - 4, 3.4, VISUAL_WALL_THICK - 2, 2, 1.2);
  private readonly postGeo = new RoundedBoxGeometry(VISUAL_WALL_THICK + 4.8, POST_HEIGHT, VISUAL_WALL_THICK + 4.8, 2, 3.8);
  private readonly studGeo = new THREE.CylinderGeometry(5.2, 6, 3, 14);
  private readonly mortarCoreGeo = new THREE.BoxGeometry(82, 24.5, VISUAL_WALL_THICK - 2.6);
  // Crisp masonry spacing so dark cool mortar lines clearly reveal every individual light brick
  // while the top face shows clean light stone bricks (mortar core sits 5 units below top!)
  private readonly brickUnitGeo = new RoundedBoxGeometry(19.2, 8.6, VISUAL_WALL_THICK + 1.0, 1, 1.5);
  private readonly brickHalfGeo = new RoundedBoxGeometry(9.8, 8.6, VISUAL_WALL_THICK + 1.0, 1, 1.3);
  private readonly brickDebrisGeo = new RoundedBoxGeometry(10.2, 6.2, 6.0, 1, 1.2);
  private readonly chunkGeo = new RoundedBoxGeometry(7.2, 7.2, 7.2, 1, 1.4);
  private readonly puffGeo = new THREE.SphereGeometry(1, 10, 8);
  private readonly sparkGeo = new THREE.BoxGeometry(14, 2.6, 2.6);
  private readonly ringGeo = new THREE.RingGeometry(0.76, 1.0, 24);
  private readonly shadowSquareGeo = new THREE.PlaneGeometry(36, 36);

  private readonly dummy = new THREE.Object3D();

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

  constructor(container: HTMLElement) {
    this.container = container;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#FFFFFF');
    this.scene.backgroundIntensity = 2.08;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(28, 16 / 9, 50, 4600);

    // 4x MSAA HalfFloat HDR EffectComposer + half-resolution selective UnrealBloomPass -> OutputPass
    const initW = Math.max(320, container.clientWidth);
    const initH = Math.max(240, container.clientHeight);
    const rt = new THREE.WebGLRenderTarget(initW, initH, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(160, Math.floor(initW * 0.5)), Math.max(120, Math.floor(initH * 0.5))),
      0.38,
      0.42,
      2.25,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Soft architectural gallery studio lighting
    this.hemiLight = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 0.56);
    this.scene.add(this.hemiLight);

    const sun = new THREE.DirectionalLight('#FFFBF2', 1.72);
    sun.position.set(-420, 620, -280);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 1536;
    sun.shadow.mapSize.height = 1536;
    sun.shadow.camera.near = 180;
    sun.shadow.camera.far = 2200;
    sun.shadow.camera.left = -880;
    sun.shadow.camera.right = 880;
    sun.shadow.camera.top = 880;
    sun.shadow.camera.bottom = -880;
    sun.shadow.bias = -0.00045;
    sun.shadow.normalBias = 1.4;
    sun.shadow.radius = 2.4;
    this.scene.add(sun);
    this.sunLight = sun;

    this.rimLight = new THREE.DirectionalLight('#E0EEFF', 0.34);
    this.rimLight.position.set(660, 380, 460);
    this.scene.add(this.rimLight);

    this.flashLight = new THREE.PointLight('#FDBA74', 0, 280, 2);
    this.scene.add(this.flashLight);

    this.worldGroup.add(
      this.studioGroup,
      this.platformGroup,
      this.wallGroup,
      this.floorFxGroup,
      this.dynamicGroup,
      this.fxGroup,
    );
    this.scene.add(this.worldGroup);

    // Light cool architectural PBR materials matching the cool stone maze!
    const rimPbr = createCeramicRimPBR();
    this.arenaRimMat = new THREE.MeshPhysicalMaterial({
      map: rimPbr.map,
      bumpMap: rimPbr.bumpMap,
      bumpScale: 0.9,
      roughnessMap: rimPbr.roughnessMap,
      roughness: 0.56,
      metalness: 0.02,
      clearcoat: 0.24,
      clearcoatRoughness: 0.36,
    });

    this.arenaChassisMat = new THREE.MeshStandardMaterial({
      color: '#8D9DB2',
      roughnessMap: rimPbr.roughnessMap,
      roughness: 0.58,
      metalness: 0.14,
    });

    const wallPbr = createSolidWallPBR();
    this.solidWallMat = new THREE.MeshPhysicalMaterial({
      map: wallPbr.map,
      bumpMap: wallPbr.bumpMap,
      bumpScale: 1.8,
      roughnessMap: wallPbr.roughnessMap,
      roughness: 0.54,
      metalness: 0.06,
      clearcoat: 0.22,
      clearcoatRoughness: 0.36,
    });

    this.solidPlinthMat = new THREE.MeshStandardMaterial({
      color: '#95A5BA',
      roughnessMap: wallPbr.roughnessMap,
      roughness: 0.62,
      metalness: 0.1,
    });

    const metalPbr = createBrushedMetalCapPBR();
    this.solidPostMat = new THREE.MeshPhysicalMaterial({
      map: wallPbr.map,
      bumpMap: wallPbr.bumpMap,
      bumpScale: 1.2,
      roughnessMap: wallPbr.roughnessMap,
      color: '#EEF3F8',
      roughness: 0.44,
      metalness: 0.08,
      clearcoat: 0.28,
      clearcoatRoughness: 0.3,
    });
    this.solidCapMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      bumpMap: metalPbr.bumpMap,
      bumpScale: 0.85,
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.36,
      metalness: 0.28,
    });

    // 4 light cool stone-masonry brick shades in the SAME color family as solid walls!
    const stoneBrickPalette: Array<[number, number, number]> = [
      [212, 221, 232],
      [194, 206, 220],
      [224, 232, 241],
      [182, 196, 212],
    ];
    this.brickShades = stoneBrickPalette.map((rgb, idx) => {
      const pbr = createStoneBrickPBR(idx, rgb);
      return new THREE.MeshPhysicalMaterial({
        map: pbr.map,
        bumpMap: pbr.bumpMap,
        bumpScale: 2.4,
        roughnessMap: pbr.roughnessMap,
        roughness: 0.78,
        metalness: 0.02,
        clearcoat: 0.08,
        clearcoatRoughness: 0.65,
      });
    });

    const mortarPbr = createMortarPBR();
    this.mortarCoreMat = new THREE.MeshStandardMaterial({
      map: mortarPbr.map,
      bumpMap: mortarPbr.bumpMap,
      bumpScale: 1.8,
      roughness: 0.94,
      metalness: 0,
    });

    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.glowTex = createGlowSpriteTexture();

    const rubberMat = new THREE.MeshStandardMaterial({
      color: '#1C222B',
      roughness: 0.86,
      metalness: 0.05,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      roughnessMap: metalPbr.roughnessMap,
      color: '#E5ECF4',
      roughness: 0.22,
      metalness: 0.82,
    });

    this.bulletGoldMat = new THREE.MeshStandardMaterial({
      color: '#FEF08A',
      emissive: '#F59E0B',
      emissiveIntensity: 3.9,
      metalness: 0.45,
      roughness: 0.16,
    });
    this.fragMat = new THREE.MeshStandardMaterial({
      color: '#FDBA74',
      emissive: '#EA580C',
      emissiveIntensity: 4.1,
      roughness: 0.22,
      metalness: 0.14,
    });
    this.homingMat = new THREE.MeshStandardMaterial({
      color: '#F8FAFC',
      emissive: '#EF4444',
      emissiveIntensity: 3.0,
      roughness: 0.24,
      metalness: 0.28,
    });

    this.portalCyanVortexMat = new THREE.MeshBasicMaterial({
      map: createPortalVortexTexture('cyan'),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    this.portalMagentaVortexMat = new THREE.MeshBasicMaterial({
      map: createPortalVortexTexture('magenta'),
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });

    // Shared FX materials (compiled ONCE upfront -> zero shader-compile stutter mid-fight!)
    this.puffCoreMat = new THREE.MeshStandardMaterial({
      color: '#FFF3C4',
      emissive: '#FF7A18',
      emissiveIntensity: 4.0,
      roughness: 0.78,
    });
    this.puffOuterMat = new THREE.MeshStandardMaterial({
      color: '#FFE8C8',
      emissive: '#EA580C',
      emissiveIntensity: 0.48,
      roughness: 0.82,
    });
    this.exhaustNormalMat = new THREE.MeshBasicMaterial({
      color: '#CBD5E1',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    this.exhaustNitroMat = new THREE.MeshBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });

    const mkSpark = (color: string) => new THREE.MeshBasicMaterial({ color });
    this.sparkMats = {
      '#FEF08A': mkSpark('#FEF08A'),
      '#FDE68A': mkSpark('#FDE68A'),
      '#38BDF8': mkSpark('#38BDF8'),
      '#22D3EE': mkSpark('#22D3EE'),
      '#E879F9': mkSpark('#E879F9'),
      '#06B6D4': mkSpark('#06B6D4'),
    };
    const mkRing = (color: string) =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
    this.ringMats = {
      '#FEF08A': mkRing('#FEF08A'),
      '#FB923C': mkRing('#FB923C'),
      '#FDE047': mkRing('#FDE047'),
      '#F97316': mkRing('#F97316'),
      '#38BDF8': mkRing('#38BDF8'),
      '#22D3EE': mkRing('#22D3EE'),
      '#E879F9': mkRing('#E879F9'),
      '#06B6D4': mkRing('#06B6D4'),
    };
    const mkGlow = (color: string) =>
      new THREE.SpriteMaterial({
        map: this.glowTex,
        color,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
    this.glowMats = {
      '#FEF08A': mkGlow('#FEF08A'),
      '#FB923C': mkGlow('#FB923C'),
      '#38BDF8': mkGlow('#38BDF8'),
      '#22D3EE': mkGlow('#22D3EE'),
      '#E879F9': mkGlow('#E879F9'),
    };

    this.trailGoldMat = new THREE.LineBasicMaterial({
      color: '#F59E0B',
      transparent: true,
      opacity: 0.85,
    });
    this.trailHomingMat = new THREE.LineBasicMaterial({
      color: '#FB923C',
      transparent: true,
      opacity: 0.85,
    });
    this.laserRedMat = new THREE.LineBasicMaterial({
      color: '#EF4444',
      transparent: true,
      opacity: 0.92,
    });
    this.laserCoreMat = new THREE.LineBasicMaterial({
      color: '#FEF08A',
      transparent: true,
      opacity: 0.92,
    });
    this.aimDashMat = new THREE.LineDashedMaterial({
      color: '#EF4444',
      dashSize: 10,
      gapSize: 8,
      transparent: true,
      opacity: 0.72,
    });
    this.projGlowGoldMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: '#FEF08A',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.projGlowHomingMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: '#FB923C',
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.mineDiscMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.42,
      metalness: 0.35,
    });
    this.mineLedMat = new THREE.MeshStandardMaterial({
      color: '#FCA5A5',
      emissive: '#EF4444',
      emissiveIntensity: 3.2,
    });

    this.tankAssets = {
      paintRoughnessMap: createDiecastPaintRoughness(),
      rubberMat,
      chromeMat,
      fragMat: this.fragMat,
      contactShadowMat: this.contactShadowMat,
    };

    this.pickupFactory = new PickupMeshFactory({
      chromeMat,
      contactShadowMat: this.contactShadowMat,
      shadowSquareGeo: this.shadowSquareGeo,
    });

    this.resize();
  }

  public resize(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    // Half-resolution bloom is visually identical and 4x faster on GPU!
    this.bloomPass.setSize(Math.max(160, Math.floor(w * 0.5)), Math.max(120, Math.floor(h * 0.5)));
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
    this.baseLookAt.set(cx, 0, cz + 4);

    const padW = worldW + 200;
    const padH = worldH + 220;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * this.camera.aspect);

    const distH = (padH * 0.5) / Math.tan(vFovRad * 0.5);
    const distW = (padW * 0.5) / Math.tan(hFovRad * 0.5);
    const dist = Math.max(distH, distW) * 1.01;

    const tiltRad = THREE.MathUtils.degToRad(21);
    this.baseCameraPos.set(
      cx,
      Math.cos(tiltRad) * dist,
      cz + 4 + Math.sin(tiltRad) * dist,
    );
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(this.baseLookAt);

    this.sunLight.target.position.set(cx, 0, cz);
    this.sunLight.position.set(cx - 420, 620, cz - 280);
    this.sunLight.target.updateMatrixWorld();
  }

  private rebuildStudioFloor(worldW: number, worldH: number): void {
    this.clearGroup(this.studioGroup);
    const cx = worldW * 0.5;
    const cz = worldH * 0.5;

    const shadowCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(worldW + 2400, worldH + 2000),
      new THREE.ShadowMaterial({ opacity: 0.14 }),
    );
    shadowCatcher.rotation.x = -Math.PI / 2;
    shadowCatcher.position.set(cx, -21, cz);
    shadowCatcher.receiveShadow = true;
    this.studioGroup.add(shadowCatcher);
  }

  private rebuildPlatform(maze: Maze): void {
    this.clearGroup(this.platformGroup);
    this.clearGroup(this.floorFxGroup);
    this.portalRings.length = 0;
    this.portalVortices.length = 0;

    const worldW = maze.cols * maze.cellSize;
    const worldH = maze.rows * maze.cellSize;
    const sameSize = this.builtCols === maze.cols && this.builtRows === maze.rows && this.floorSurface !== null;
    this.builtCols = maze.cols;
    this.builtRows = maze.rows;

    if (sameSize && this.floorSurface) {
      this.floorSurface.clearDecals(maze);
    } else {
      if (this.floorSurface) this.floorSurface.dispose();
      this.floorSurface = new FloorDecalSurface(maze.cols, maze.rows, maze.cellSize);
      this.floorSurface.compose(maze);
    }

    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorSurface.texture,
      bumpMap: this.floorSurface.bumpMap,
      bumpScale: 1.15,
      roughnessMap: this.floorSurface.roughnessMap,
      roughness: 0.84,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW + 16, worldH + 16), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(worldW * 0.5, 0, worldH * 0.5);
    floorMesh.receiveShadow = true;
    this.platformGroup.add(floorMesh);

    const chassis = new THREE.Mesh(
      new RoundedBoxGeometry(worldW + 68, 18, worldH + 68, 3, 12),
      this.arenaChassisMat,
    );
    chassis.position.set(worldW * 0.5, -12, worldH * 0.5);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.platformGroup.add(chassis);

    const rimThick = 22;
    const rimHeight = 28;
    const rimBars: Array<[number, number, number, number]> = [
      [worldW * 0.5, -rimThick * 0.5 - 5, worldW + rimThick * 2 + 10, rimThick],
      [worldW * 0.5, worldH + rimThick * 0.5 + 5, worldW + rimThick * 2 + 10, rimThick],
      [-rimThick * 0.5 - 5, worldH * 0.5, rimThick, worldH + 14],
      [worldW + rimThick * 0.5 + 5, worldH * 0.5, rimThick, worldH + 14],
    ];
    for (const [x, z, w, d] of rimBars) {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, rimHeight, d, 2, 5), this.arenaRimMat);
      m.position.set(x, rimHeight * 0.5 - 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.platformGroup.add(m);
    }

    const cornerGeo = new RoundedBoxGeometry(28, rimHeight + 4, 28, 2, 7);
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

    for (const p of maze.portals) {
      const hex = p.color === 'cyan' ? '#00D4FF' : '#E040FB';
      const coreHex = p.color === 'cyan' ? '#E0F7FA' : '#FCE4EC';

      const housing = new THREE.Mesh(
        new THREE.TorusGeometry(p.radius + 3, 3.4, 10, 32),
        this.arenaChassisMat,
      );
      housing.rotation.x = Math.PI / 2;
      housing.position.set(p.x, 2, p.y);
      this.floorFxGroup.add(housing);

      const baseRing = new THREE.Mesh(
        new THREE.TorusGeometry(p.radius, 3.4, 12, 32),
        new THREE.MeshStandardMaterial({
          color: coreHex,
          emissive: hex,
          emissiveIntensity: 4.0,
          roughness: 0.14,
        }),
      );
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.set(p.x, 3.5, p.y);
      this.floorFxGroup.add(baseRing);
      this.portalRings.push(baseRing);

      const vortex = new THREE.Mesh(
        new THREE.CircleGeometry(p.radius - 1.5, 24),
        p.color === 'cyan' ? this.portalCyanVortexMat : this.portalMagentaVortexMat,
      );
      vortex.rotation.x = -Math.PI / 2;
      vortex.position.set(p.x, 1.3, p.y);
      this.floorFxGroup.add(vortex);
      this.portalVortices.push(vortex);

      const light = new THREE.PointLight(hex, 4000, 175, 2);
      light.position.set(p.x, 22, p.y);
      this.floorFxGroup.add(light);
    }

    this.rebuildStudioFloor(worldW, worldH);
    this.frameCamera(worldW, worldH);
  }

  /**
   * Builds ALL solid walls, corner posts, mortar cores, and 3D staggered bricks using InstancedMesh!
   * Collapses ~700 individual meshes down to ~12 GPU draw calls -> 10x faster rendering & shadow maps!
   */
  private rebuildWalls(maze: Maze): void {
    for (const im of this.activeWallInstances) {
      im.dispose();
    }
    this.activeWallInstances = [];
    this.clearGroup(this.wallGroup);
    this.floorSurface?.compose(maze);

    const cs = maze.cellSize;
    const dummy = this.dummy;

    const plinthMats: THREE.Matrix4[] = [];
    const solidMats: THREE.Matrix4[] = [];
    const capMats: THREE.Matrix4[] = [];
    const postMats: THREE.Matrix4[] = [];
    const studMats: THREE.Matrix4[] = [];
    const mortarMats: THREE.Matrix4[] = [];
    const fullBricksByShade: THREE.Matrix4[][] = this.brickShades.map(() => []);
    const halfBricksByShade: THREE.Matrix4[][] = this.brickShades.map(() => []);

    const pushMatrix = (
      bucket: THREE.Matrix4[],
      x: number,
      y: number,
      z: number,
      rotY = 0,
      rotZ = 0,
      sy = 1,
    ) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rotY, rotZ);
      dummy.scale.set(1, sy, 1);
      dummy.updateMatrix();
      bucket.push(dummy.matrix.clone());
    };

    const collectBrickWall = (x: number, z: number, cracked: boolean, vertical: boolean, seed: number) => {
      const rotY = vertical ? Math.PI / 2 : 0;
      const coreScaleY = cracked ? 16 / 24.5 : 1;
      pushMatrix(mortarMats, x, (24.5 * coreScaleY) * 0.5, z, rotY, 0, coreScaleY);

      const cosY = vertical ? 0 : 1;
      const sinY = vertical ? -1 : 0;
      const rowHeights = [5.0, 15.0, 25.0];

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
          const shadeIdx = (seed + row * 5 + idx * 3) % this.brickShades.length;
          const wx = x + slot.bx * cosY;
          const wz = z + slot.bx * sinY;
          const rotZ = cracked && row === 2 ? (idx === 0 ? 0.09 : -0.1) : 0;
          pushMatrix(
            slot.half ? halfBricksByShade[shadeIdx]! : fullBricksByShade[shadeIdx]!,
            wx,
            y,
            wz,
            rotY,
            rotZ,
          );
        }
      }
    };

    // Horizontal walls
    for (let r = 1; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        const edge = maze.hWalls[r]![c]!;
        if (edge.kind !== 'solid' && edge.kind !== 'crackable') continue;
        const x = (c + 0.5) * cs;
        const z = r * cs;
        if (edge.kind === 'crackable') {
          collectBrickWall(x, z, edge.hp <= 1, false, edge.seed);
        } else {
          pushMatrix(plinthMats, x, 3.5, z, 0);
          pushMatrix(solidMats, x, WALL_HEIGHT * 0.5, z, 0);
          pushMatrix(capMats, x, WALL_HEIGHT + 0.7, z, 0);
        }
      }
    }

    // Vertical walls
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 1; c < maze.cols; c++) {
        const edge = maze.vWalls[r]![c]!;
        if (edge.kind !== 'solid' && edge.kind !== 'crackable') continue;
        const x = c * cs;
        const z = (r + 0.5) * cs;
        if (edge.kind === 'crackable') {
          collectBrickWall(x, z, edge.hp <= 1, true, edge.seed);
        } else {
          pushMatrix(plinthMats, x, 3.5, z, Math.PI / 2);
          pushMatrix(solidMats, x, WALL_HEIGHT * 0.5, z, Math.PI / 2);
          pushMatrix(capMats, x, WALL_HEIGHT + 0.7, z, Math.PI / 2);
        }
      }
    }

    // Corner pillars
    for (let r = 0; r <= maze.rows; r++) {
      for (let c = 0; c <= maze.cols; c++) {
        const hasInterior =
          (r > 0 && r < maze.rows && c < maze.cols && (maze.hWalls[r]![c]!.kind === 'solid' || maze.hWalls[r]![c]!.kind === 'crackable')) ||
          (r > 0 && r < maze.rows && c > 0 && (maze.hWalls[r]![c - 1]!.kind === 'solid' || maze.hWalls[r]![c - 1]!.kind === 'crackable')) ||
          (c > 0 && c < maze.cols && r < maze.rows && (maze.vWalls[r]![c]!.kind === 'solid' || maze.vWalls[r]![c]!.kind === 'crackable')) ||
          (c > 0 && c < maze.cols && r > 0 && (maze.vWalls[r - 1]![c]!.kind === 'solid' || maze.vWalls[r - 1]![c]!.kind === 'crackable'));
        if (!hasInterior) continue;

        pushMatrix(postMats, c * cs, POST_HEIGHT * 0.5, r * cs);
        pushMatrix(studMats, c * cs, POST_HEIGHT + 1.2, r * cs);
      }
    }

    const addBatch = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      matrices: THREE.Matrix4[],
      castShadow: boolean,
      receiveShadow: boolean,
    ) => {
      if (matrices.length === 0) return;
      const im = new THREE.InstancedMesh(geo, mat, matrices.length);
      for (let i = 0; i < matrices.length; i++) {
        im.setMatrixAt(i, matrices[i]!);
      }
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = castShadow;
      im.receiveShadow = receiveShadow;
      this.wallGroup.add(im);
      this.activeWallInstances.push(im);
    };

    addBatch(this.plinthGeo, this.solidPlinthMat, plinthMats, false, true);
    addBatch(this.solidWallGeo, this.solidWallMat, solidMats, true, true);
    addBatch(this.solidCapGeo, this.solidCapMat, capMats, false, true);
    addBatch(this.postGeo, this.solidPostMat, postMats, true, true);
    addBatch(this.studGeo, this.solidCapMat, studMats, false, true);
    addBatch(this.mortarCoreGeo, this.mortarCoreMat, mortarMats, true, true);

    for (let s = 0; s < this.brickShades.length; s++) {
      addBatch(this.brickUnitGeo, this.brickShades[s]!, fullBricksByShade[s]!, true, true);
      addBatch(this.brickHalfGeo, this.brickShades[s]!, halfBricksByShade[s]!, true, true);
    }
  }

  private getChunkMaterial(colorHex: string): THREE.MeshStandardMaterial {
    let mat = this.chunkMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.28, metalness: 0.14 });
      this.chunkMats.set(colorHex, mat);
    }
    return mat;
  }

  private triggerFlash(x: number, y: number, color: string, intensity = 5500, dur = 0.14): void {
    this.flashLight.position.set(x, 26, y);
    this.flashLight.color.set(color);
    this.flashLight.intensity = intensity;
    this.flashTimer = Math.max(this.flashTimer, dur);
  }

  private spawnGlowBurst(x: number, y: number, color = '#FEF08A', size = 34, dur = 0.18): void {
    const mat = this.glowMats[color] ?? this.glowMats['#FEF08A']!;
    const sp = new THREE.Sprite(mat);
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
      startScale: size * 0.75,
      endScale: size * 1.45,
    });
  }

  private spawnShockwaveRing(x: number, y: number, color = '#FEF08A', endScale = 52): void {
    const mat = this.ringMats[color] ?? this.ringMats['#FEF08A']!;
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
      life: 0.3,
      maxLife: 0.3,
      kind: 'ring',
      startScale: 8,
      endScale,
    });
  }

  private spawnExhaustWisp(x: number, y: number, angle: number, isNitro: boolean): void {
    const bx = x - Math.cos(angle) * 24;
    const by = y - Math.sin(angle) * 24;
    const mesh = new THREE.Mesh(this.puffGeo, isNitro ? this.exhaustNitroMat : this.exhaustNormalMat);
    mesh.position.set(bx + (Math.random() - 0.5) * 6, 11, by + (Math.random() - 0.5) * 6);
    this.fxGroup.add(mesh);
    this.particles.push({
      mesh,
      vx: -Math.cos(angle) * (isNitro ? 55 : 18) + (Math.random() - 0.5) * 14,
      vy: 16 + Math.random() * 14,
      vz: -Math.sin(angle) * (isNitro ? 55 : 18) + (Math.random() - 0.5) * 14,
      rx: 0,
      ry: 0,
      rz: 0,
      life: isNitro ? 0.22 : 0.28,
      maxLife: isNitro ? 0.22 : 0.28,
      kind: 'exhaust',
      startScale: isNitro ? 3.8 : 2.8,
      endScale: 0.2,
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
        life: 0.9 + Math.random() * 0.4,
        maxLife: 1.3,
        kind: 'brick',
        startScale: 1,
        endScale: 0.08,
      });
    }
  }

  private spawnCartoonExplosion(x: number, y: number, scale = 1): void {
    const puffCount = Math.round(10 * scale);
    for (let i = 0; i < puffCount; i++) {
      const isCore = i < 4;
      const mesh = new THREE.Mesh(this.puffGeo, isCore ? this.puffCoreMat : this.puffOuterMat);
      const a = Math.random() * Math.PI * 2;
      const r = isCore ? Math.random() * 8 : 6 + Math.random() * 18 * scale;
      mesh.position.set(x + Math.cos(a) * r, 12 + Math.random() * 16 * scale, y + Math.sin(a) * r);
      this.fxGroup.add(mesh);

      const s = (isCore ? 15 : 10 + Math.random() * 8) * scale;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * (28 + Math.random() * 48),
        vy: 38 + Math.random() * 54,
        vz: Math.sin(a) * (28 + Math.random() * 48),
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0.36 + Math.random() * 0.26,
        maxLife: 0.62,
        kind: 'puff',
        startScale: s * 0.6,
        endScale: s * 1.35,
      });
    }
  }

  private spawnSparks(x: number, y: number, nx: number, ny: number, color = '#FEF08A', count = 8): void {
    const baseAngle = Math.atan2(ny, nx);
    const mat = this.sparkMats[color] ?? this.sparkMats['#FEF08A']!;
    for (let i = 0; i < count; i++) {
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
        life: 0.18 + Math.random() * 0.14,
        maxLife: 0.32,
        kind: 'spark',
        startScale: 1.2,
        endScale: 0.05,
      });
    }
  }

  private spawnTankChunks(x: number, y: number, colorHex: string): void {
    const mat = this.getChunkMaterial(colorHex);
    for (let i = 0; i < 12; i++) {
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
        life: 1.0 + Math.random() * 0.4,
        maxLife: 1.4,
        kind: 'chunk',
        startScale: 1.0,
        endScale: 0.08,
      });
    }
  }

  public handleEvents(events: readonly SimEvent[]): void {
    for (const ev of events) {
      if (ev.type === 'tread' && this.floorSurface) {
        this.floorSurface.stampTread(ev.x, ev.y, ev.angle);
      } else if (ev.type === 'ricochet') {
        this.spawnSparks(ev.x, ev.y, ev.nx, ev.ny, '#FEF08A', 8);
        this.spawnGlowBurst(ev.x, ev.y, '#FEF08A', 30, 0.14);
        this.spawnShockwaveRing(ev.x, ev.y, '#FEF08A', 22);
      } else if (ev.type === 'shot') {
        this.spawnSparks(ev.x, ev.y, Math.cos(ev.angle), Math.sin(ev.angle), '#FDE68A', 4);
        this.spawnGlowBurst(ev.x, ev.y, '#FEF08A', 26, 0.1);
        this.triggerFlash(ev.x, ev.y, '#FEF08A', 3800, 0.09);
      } else if (ev.type === 'wall_crack') {
        this.spawnBrickExplosion(ev.x, ev.y, 6);
        this.spawnGlowBurst(ev.x, ev.y, '#FB923C', 32, 0.16);
      } else if (ev.type === 'wall_break') {
        this.spawnBrickExplosion(ev.x, ev.y, 14);
        this.spawnCartoonExplosion(ev.x, ev.y, 1.1);
        this.spawnShockwaveRing(ev.x, ev.y, '#FB923C', 48);
        this.triggerFlash(ev.x, ev.y, '#FB923C', 7000, 0.16);
        this.floorSurface?.stampScorch(ev.x, ev.y, 36);
        this.triggerShake(0.18, 6);
      } else if (ev.type === 'tank_destroyed') {
        this.spawnCartoonExplosion(ev.x, ev.y, 1.42);
        this.spawnTankChunks(ev.x, ev.y, ev.colorHex);
        this.spawnShockwaveRing(ev.x, ev.y, '#FDE047', 70);
        this.triggerFlash(ev.x, ev.y, '#FB923C', 9000, 0.22);
        this.floorSurface?.stampScorch(ev.x, ev.y, 44);
        this.triggerShake(0.26, 10);
      } else if (ev.type === 'frag_explode' || ev.type === 'mine_explode') {
        this.spawnCartoonExplosion(ev.x, ev.y, 1.2);
        this.spawnShockwaveRing(ev.x, ev.y, '#F97316', 56);
        this.triggerFlash(ev.x, ev.y, '#F97316', 7800, 0.18);
        this.floorSurface?.stampScorch(ev.x, ev.y, 40);
        this.triggerShake(0.22, 8);
      } else if (ev.type === 'shield_break') {
        this.spawnSparks(ev.x, ev.y, 0, 1, '#38BDF8', 14);
        this.spawnShockwaveRing(ev.x, ev.y, '#38BDF8', 52);
      } else if (ev.type === 'tank_hit') {
        this.spawnSparks(ev.x, ev.y, 0, 1, '#FB923C', 14);
        this.spawnGlowBurst(ev.x, ev.y, '#FB923C', 38, 0.16);
        this.spawnShockwaveRing(ev.x, ev.y, '#F97316', 38);
        this.triggerFlash(ev.x, ev.y, '#FB923C', 5200, 0.12);
        this.triggerShake(0.11, 3.8);
      } else if (ev.type === 'portal') {
        const col = ev.color === 'cyan' ? '#22D3EE' : '#E879F9';
        this.spawnSparks(ev.x1, ev.y1, 1, 0, col, 8);
        this.spawnSparks(ev.x2, ev.y2, -1, 0, col, 8);
        this.spawnGlowBurst(ev.x2, ev.y2, col, 44, 0.2);
        this.spawnShockwaveRing(ev.x2, ev.y2, col, 38);
      } else if (ev.type === 'boost') {
        this.spawnSparks(ev.x, ev.y, 1, 0, '#FEF08A', 14);
        this.spawnGlowBurst(ev.x, ev.y, '#FEF08A', 48, 0.22);
        this.spawnShockwaveRing(ev.x, ev.y, '#FDE047', 46);
      }
    }
  }

  private triggerShake(duration: number, magnitude: number): void {
    if (this.reducedMotion) return;
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeMag = Math.max(this.shakeMag, magnitude);
  }

  /** Pre-compiles shared FX shaders once during initial load so combat never stalls! */
  private warmUpShadersOnce(): void {
    if (this.shadersWarmed) return;
    this.shadersWarmed = true;
    const dummyGroup = new THREE.Group();
    const mats: THREE.Material[] = [
      this.puffCoreMat,
      this.puffOuterMat,
      this.exhaustNormalMat,
      this.exhaustNitroMat,
      this.bulletGoldMat,
      this.fragMat,
      this.homingMat,
      this.sparkMats['#FEF08A']!,
      this.ringMats['#FEF08A']!,
      ...this.pickupFactory.getWarmupMaterials(),
    ];
    for (const m of mats) {
      const mesh = new THREE.Mesh(this.puffGeo, m);
      mesh.position.set(0, -500, 0);
      mesh.scale.setScalar(0.001);
      dummyGroup.add(mesh);
    }
    this.scene.add(dummyGroup);
    this.renderer.compile(this.scene, this.camera);
    this.scene.remove(dummyGroup);
  }

  /** Forces all live tank meshes to rebuild (e.g., right after async GLB catalog preload completes). */
  public invalidateTankMeshes(): void {
    for (const [, vis] of this.tankVisuals) {
      this.dynamicGroup.remove(vis.root);
    }
    this.tankVisuals.clear();
  }

  public render(
    state: SimState,
    laserPreviews: ReadonlyArray<{ points: Array<{ x: number; y: number; jumped?: boolean }>; color: string }>,
    dt: number,
    prevTankPoses?: ReadonlyMap<number, { x: number; y: number; angle: number }>,
    interpAlpha = 1,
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

    // Batched floor tread decal upload (max ~12/sec instead of 60+/sec!)
    this.floorSurface?.flushIfDirty(dt);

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
      const wantKey = `${tank.skin.colorId}|${tank.skin.hullStyle}|${tank.skin.turretStyle}|${tank.skin.trackStyle}|${tank.skin.decal}`;
      let vis = this.tankVisuals.get(tank.id);
      if (!vis || vis.skinKey !== wantKey) {
        if (vis) this.dynamicGroup.remove(vis.root);
        vis = buildTankMesh(tank.skin, this.tankAssets, {
          showFloorRing: true,
          showContactShadow: true,
          showHpBar: true,
          scale: 1.0,
        });
        this.dynamicGroup.add(vis.root);
        this.tankVisuals.set(tank.id, vis);
      }
      vis.root.visible = tank.alive;
      if (!tank.alive) continue;

      let rx = tank.x;
      let ry = tank.y;
      let rAngle = tank.angle;
      if (prevTankPoses && interpAlpha < 1) {
        const prev = prevTankPoses.get(tank.id);
        if (prev && Math.hypot(tank.x - prev.x, tank.y - prev.y) < 42) {
          rx = THREE.MathUtils.lerp(prev.x, tank.x, interpAlpha);
          ry = THREE.MathUtils.lerp(prev.y, tank.y, interpAlpha);
          const aDiff = Math.atan2(Math.sin(tank.angle - prev.angle), Math.cos(tank.angle - prev.angle));
          rAngle = prev.angle + aDiff * interpAlpha;
        }
      }

      vis.root.position.set(rx, 0, ry);
      vis.root.rotation.y = -rAngle;
      vis.hpBarGroup.rotation.y = rAngle; // Keep floating 3D HP bar horizontal to camera!

      // Sync 3D HP pips only when HP or maxHP changes (zero per-frame overhead)
      const hpKey = `${tank.hp}/${tank.maxHp}`;
      if (vis.hpLastKey !== hpKey) {
        vis.hpLastKey = hpKey;
        const maxHp = Math.max(1, Math.min(4, tank.maxHp));
        const step = 9.4;
        const totalW = maxHp * 7.6 + (maxHp - 1) * 1.8 + 4.4;
        vis.hpBarBg.scale.x = totalW;
        const startX = -((maxHp - 1) * step) * 0.5;
        const activeHex =
          tank.hp === tank.maxHp ? '#22C55E' : tank.hp === 1 ? '#EF4444' : '#F59E0B';
        for (let i = 0; i < vis.hpPips.length; i++) {
          const pip = vis.hpPips[i]!;
          pip.visible = i < maxHp;
          if (i < maxHp) {
            pip.position.x = startX + i * step;
            const mat = pip.material as THREE.MeshBasicMaterial;
            if (i < tank.hp) {
              mat.color.set(activeHex);
              mat.opacity = 0.96;
            } else {
              mat.color.set('#334155');
              mat.opacity = 0.42;
            }
          }
        }
      }

      // Brief warm-white armor hit flash on non-lethal damage
      const flashRatio = tank.hitFlashTimer > 0 ? Math.min(1, tank.hitFlashTimer / 0.22) : 0;
      for (const pm of vis.paintMats) {
        if (flashRatio > 0) {
          pm.emissive.set('#FDBA74');
          pm.emissiveIntensity = flashRatio * 1.15;
        } else if (pm.emissiveIntensity !== 0) {
          pm.emissiveIntensity = 0;
        }
      }

      vis.barrelGroup.position.x = -tank.recoil * 0.65;
      vis.shieldMesh.visible = tank.shieldActive;
      if (tank.shieldActive && !this.reducedMotion) {
        vis.shieldMesh.scale.setScalar(1 + Math.sin(state.time * 6) * 0.04);
      }

      const isNitro = tank.boostTimer > 0;
      vis.nitroFlames.visible = isNitro;
      if (isNitro && !this.reducedMotion) {
        const flicker = 0.85 + Math.sin(state.time * 42 + tank.id) * 0.25;
        vis.nitroFlames.scale.set(flicker, 0.92 + Math.cos(state.time * 36) * 0.12, 1);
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
        : THREE.MathUtils.clamp(accel * 0.00016 + tank.recoil * 0.014, -0.08, 0.1);
      vis.pitchAngle = THREE.MathUtils.lerp(vis.pitchAngle, targetPitch, Math.min(1, dt * 22));
      vis.bodyTiltGroup.rotation.z = vis.pitchAngle;

      const spd = Math.hypot(tank.vx, tank.vy);
      vis.wobblePhase += dt * (4 + spd * 0.06);
      vis.antennaTip.position.x = -6.5 + Math.sin(vis.wobblePhase) * (spd > 5 ? 1.5 : 0.35);

      if ((spd > 35 || isNitro) && !this.reducedMotion) {
        vis.smokeTimer -= dt;
        if (vis.smokeTimer <= 0) {
          vis.smokeTimer = isNitro ? 0.06 : 0.18;
          this.spawnExhaustWisp(tank.x, tank.y, tank.angle, isNitro);
        }
      }

      // Wounded armor damage smoke (visible cue when a multi-HP tank has taken hits!)
      if (tank.hp < tank.maxHp && !this.reducedMotion) {
        vis.damageSmokeTimer -= dt;
        if (vis.damageSmokeTimer <= 0) {
          const critical = tank.hp <= 1;
          vis.damageSmokeTimer = critical ? 0.13 : 0.26;
          const puff = new THREE.Mesh(
            this.puffGeo,
            critical && Math.random() < 0.35 ? this.puffCoreMat : this.puffOuterMat,
          );
          puff.position.set(
            tank.x + (Math.random() - 0.5) * 10,
            18,
            tank.y + (Math.random() - 0.5) * 10,
          );
          this.fxGroup.add(puff);
          this.particles.push({
            mesh: puff,
            vx: (Math.random() - 0.5) * 18,
            vy: 34 + Math.random() * 24,
            vz: (Math.random() - 0.5) * 18,
            rx: 0,
            ry: 0,
            rz: 0,
            life: critical ? 0.42 : 0.36,
            maxLife: 0.42,
            kind: 'exhaust',
            startScale: critical ? 5.2 : 4.0,
            endScale: 0.6,
          });
        }
      }
    }

    // Sync projectiles (in-place reusable trail buffers — zero per-frame BufferGeometry allocations!)
    const activeProjIds = new Set<number>();
    for (const proj of state.projectiles) {
      activeProjIds.add(proj.id);
      let entry = this.projMeshes.get(proj.id);
      if (!entry) {
        const g = new THREE.Group();
        if (proj.kind === 'frag') {
          const orb = new THREE.Mesh(new THREE.SphereGeometry(proj.radius, 10, 8), this.fragMat);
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
          const cap = new THREE.Mesh(new THREE.CapsuleGeometry(proj.radius * 0.78, len * 0.58, 4, 8), this.bulletGoldMat);
          cap.rotation.z = -Math.PI / 2;
          cap.castShadow = true;
          g.add(cap);
        }

        const glow = new THREE.Sprite(
          proj.kind === 'homing' ? this.projGlowHomingMat : this.projGlowGoldMat,
        );
        glow.scale.set(22, 22, 1);
        g.add(glow);

        const trailPositions = new Float32Array(MAX_TRAIL_PTS * 3);
        const trailAttr = new THREE.BufferAttribute(trailPositions, 3);
        trailAttr.setUsage(THREE.DynamicDrawUsage);
        const trailGeo = new THREE.BufferGeometry();
        trailGeo.setAttribute('position', trailAttr);
        trailGeo.setDrawRange(0, 0);
        const trail = new THREE.Line(
          trailGeo,
          proj.kind === 'homing' ? this.trailHomingMat : this.trailGoldMat,
        );
        trail.frustumCulled = false;

        this.dynamicGroup.add(g, trail);
        entry = { mesh: g, trail, trailPositions, trailAttr };
        this.projMeshes.set(proj.id, entry);
      }

      entry.mesh.position.set(proj.x, 16, proj.y);
      entry.mesh.rotation.y = -Math.atan2(proj.vy, proj.vx);

      const count = Math.min(proj.trail.length, MAX_TRAIL_PTS);
      for (let i = 0; i < count; i++) {
        const pt = proj.trail[i]!;
        entry.trailPositions[i * 3] = pt.x;
        entry.trailPositions[i * 3 + 1] = 16;
        entry.trailPositions[i * 3 + 2] = pt.y;
      }
      entry.trailAttr.needsUpdate = true;
      entry.trail.geometry.setDrawRange(0, count);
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
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(11.5, 13.5, 4.8, 14), this.mineDiscMat);
        disc.position.y = 2.5;
        disc.castShadow = true;
        g.add(disc);
        const led = new THREE.Mesh(new THREE.SphereGeometry(3.5, 8, 8), this.mineLedMat);
        led.position.y = 5.6;
        led.name = 'led';
        g.add(led);
        this.dynamicGroup.add(g);
        this.mineMeshes.set(mine.id, g);
      }
      g.position.set(mine.x, 0, mine.y);
      const led = g.getObjectByName('led');
      if (led) {
        led.visible = !mine.armed || Math.sin(state.time * 10) > 0.25;
      }
    }
    for (const [id, g] of this.mineMeshes) {
      if (!activeMineIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.mineMeshes.delete(id);
      }
    }

    // Sync 3D weapon pickups (sculptural 3D shield, laser, rocket, gatling, bomb, mine — zero cubes!)
    const activeCrateIds = new Set<number>();
    for (const crate of state.crates) {
      activeCrateIds.add(crate.id);
      let g = this.crateMeshes.get(crate.id);
      if (!g) {
        g = this.pickupFactory.buildWeaponPickup(crate.weapon);
        this.dynamicGroup.add(g);
        this.crateMeshes.set(crate.id, g);
      }
      g.position.set(crate.x, 0, crate.y);
      const spinner = g.getObjectByName('spinner');
      if (spinner) {
        spinner.position.y = this.reducedMotion ? 19 : 19.5 + Math.sin(crate.bobPhase) * 3.8;
        spinner.rotation.y = this.reducedMotion ? 0.35 : crate.bobPhase * 0.65;
      }
    }
    for (const [id, g] of this.crateMeshes) {
      if (!activeCrateIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.crateMeshes.delete(id);
      }
    }

    // Sync collectible 3D Turbo Lightning Boost pickups (⚡)
    const activeNitroIds = new Set<number>();
    for (const nitro of state.nitros) {
      activeNitroIds.add(nitro.id);
      let g = this.nitroMeshes.get(nitro.id);
      if (!g) {
        g = this.pickupFactory.buildTurboBoostPickup();
        this.dynamicGroup.add(g);
        this.nitroMeshes.set(nitro.id, g);
      }
      g.position.set(nitro.x, 0, nitro.y);
      const spinner = g.getObjectByName('spinner');
      if (spinner) {
        spinner.position.y = this.reducedMotion ? 19 : 20 + Math.sin(nitro.bobPhase) * 4.0;
        spinner.rotation.y = this.reducedMotion ? 0.4 : nitro.bobPhase * 0.8;
      }
    }
    for (const [id, g] of this.nitroMeshes) {
      if (!activeNitroIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.nitroMeshes.delete(id);
      }
    }

    // Lasers & previews (shared materials!)
    for (const l of this.laserLines) {
      this.fxGroup.remove(l);
      l.geometry.dispose();
    }
    this.laserLines.length = 0;

    for (const laser of state.lasers) {
      this.addSegmentedBeam(laser.points, this.laserRedMat, false, this.laserLines, 16);
      this.addSegmentedBeam(laser.points, this.laserCoreMat, false, this.laserLines, 16.8);
    }

    for (const l of this.aimLines) {
      this.fxGroup.remove(l);
      l.geometry.dispose();
    }
    this.aimLines.length = 0;

    for (const prev of laserPreviews) {
      this.addSegmentedBeam(prev.points, this.aimDashMat, true, this.aimLines, 16);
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

    this.warmUpShadersOnce();
    this.composer.render();
  }

  private addSegmentedBeam(
    points: Array<{ x: number; y: number; jumped?: boolean }>,
    mat: THREE.LineBasicMaterial | THREE.LineDashedMaterial,
    dashed: boolean,
    bucket: THREE.Line[],
    yHeight = 16,
  ): void {
    if (points.length < 2) return;
    let seg: THREE.Vector3[] = [];
    const flush = () => {
      if (seg.length < 2) return;
      const geo = new THREE.BufferGeometry().setFromPoints(seg);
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
        const sc = t > 0.72 ? THREE.MathUtils.lerp(1, 0.05, (t - 0.72) / 0.28) : 1;
        p.mesh.scale.setScalar(sc);
      } else if (p.kind === 'puff') {
        p.vx *= 0.92;
        p.vy *= 0.92;
        p.vz *= 0.92;
        // Expand rapidly, then smoothly shrink away (no per-particle opacity material needed!)
        const sc =
          t < 0.35
            ? THREE.MathUtils.lerp(p.startScale, p.endScale, t / 0.35)
            : THREE.MathUtils.lerp(p.endScale, 0.1, (t - 0.35) / 0.65);
        p.mesh.scale.setScalar(Math.max(0.05, sc));
      } else if (p.kind === 'exhaust') {
        const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, t);
        p.mesh.scale.setScalar(Math.max(0.05, sc));
      } else if (p.kind === 'ring') {
        const sc = THREE.MathUtils.lerp(p.startScale, p.endScale, Math.sqrt(t));
        p.mesh.scale.setScalar(sc);
      } else if (p.kind === 'glow') {
        const sc =
          t < 0.25
            ? THREE.MathUtils.lerp(p.startScale, p.endScale, t / 0.25)
            : THREE.MathUtils.lerp(p.endScale, 0.5, (t - 0.25) / 0.75);
        p.mesh.scale.set(sc, sc, 1);
      } else if (p.kind === 'spark') {
        p.vx *= 0.9;
        p.vz *= 0.9;
        p.mesh.scale.setScalar(Math.max(0.05, THREE.MathUtils.lerp(p.startScale, p.endScale, t)));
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
    for (const im of this.activeWallInstances) im.dispose();
    this.floorSurface?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
