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
  WeaponType,
} from '../sim/types';
import {
  createBrushedMetalCapPBR,
  createCeramicRimPBR,
  createClayBrickPBR,
  createContactShadowTexture,
  createCrateIconTexture,
  createDiecastPaintRoughness,
  createGlowSpriteTexture,
  createMortarPBR,
  createPortalVortexTexture,
  createSolidWallPBR,
  FloorDecalSurface,
} from './textures';
import {
  buildTankMesh,
  createTankHullGeometry,
  type TankSharedAssets,
  type TankVisual,
} from './tankMesh';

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
 * Pure White Studio 2.5D PBR Diorama Renderer:
 * - Single seamless pure-white gallery studio backdrop (#FFFFFF) with soft ground drop-shadow
 * - Khronos NeutralToneMapping + 4x MSAA HalfFloat EffectComposer + selective HDR UnrealBloomPass
 * - Full procedural PBR texture sets (albedo + bump + roughness) for limestone floor, cast-slate walls,
 *   brushed metal caps, porous fired-clay 3D bricks, honed ceramic rim, and die-cast tanks
 * - Collectible 3D Nitro Canisters with glowing energy cores + twin tank afterburner flames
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

  private readonly tankVisuals = new Map<number, TankVisual>();
  private readonly projMeshes = new Map<number, { mesh: THREE.Group; trail: THREE.Line }>();
  private readonly mineMeshes = new Map<number, THREE.Group>();
  private readonly crateMeshes = new Map<number, THREE.Group>();
  private readonly nitroMeshes = new Map<number, THREE.Group>();
  private readonly laserLines: THREE.Line[] = [];
  private readonly aimLines: THREE.Line[] = [];
  private readonly portalRings: THREE.Mesh[] = [];
  private readonly portalVortices: THREE.Mesh[] = [];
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
  private readonly bulletGoldMat: THREE.MeshStandardMaterial;
  private readonly fragMat: THREE.MeshStandardMaterial;
  private readonly homingMat: THREE.MeshStandardMaterial;
  private readonly nitroCoreMat: THREE.MeshStandardMaterial;
  private readonly nitroCapMat: THREE.MeshStandardMaterial;
  private readonly portalCyanVortexMat: THREE.MeshBasicMaterial;
  private readonly portalMagentaVortexMat: THREE.MeshBasicMaterial;
  private readonly crateMats = new Map<Exclude<WeaponType, 'normal'>, THREE.MeshStandardMaterial[]>();
  private readonly tankAssets: TankSharedAssets;

  private readonly brickUnitGeo = new RoundedBoxGeometry(20.5, 9.2, VISUAL_WALL_THICK + 0.6, 2, 1.8);
  private readonly brickHalfGeo = new RoundedBoxGeometry(10.5, 9.2, VISUAL_WALL_THICK + 0.6, 2, 1.6);
  private readonly brickDebrisGeo = new RoundedBoxGeometry(10.5, 6.5, 6.2, 2, 1.2);
  private readonly chunkGeo = new RoundedBoxGeometry(7.2, 7.2, 7.2, 2, 1.4);
  private readonly puffGeo = new THREE.SphereGeometry(1, 14, 12);
  private readonly sparkGeo = new THREE.BoxGeometry(14, 2.6, 2.6);
  private readonly ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);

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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Khronos PBR Neutral keeps pure white backgrounds clean and colors vivid without ACES orange-shift
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // Pure gallery white studio background calibrated strictly below bloom threshold (2.08 < 2.25)
    this.scene.background = new THREE.Color('#FFFFFF');
    this.scene.backgroundIntensity = 2.08;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(28, 16 / 9, 50, 4600);

    // 4x MSAA HalfFloat HDR EffectComposer -> Selective UnrealBloomPass -> OutputPass
    const rt = new THREE.WebGLRenderTarget(
      Math.max(320, container.clientWidth),
      Math.max(240, container.clientHeight),
      { type: THREE.HalfFloatType, samples: 4 },
    );
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(320, container.clientWidth), Math.max(240, container.clientHeight)),
      0.38, // crisp selective glow strength
      0.42, // tight glow radius
      2.25, // strictly above pure-white studio backdrop (2.08) & lit floor -> ONLY HDR emissives bloom!
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Soft architectural gallery studio lighting
    this.hemiLight = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 0.56);
    this.scene.add(this.hemiLight);

    const sun = new THREE.DirectionalLight('#FFFBF2', 1.72);
    sun.position.set(-420, 620, -280);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 180;
    sun.shadow.camera.far = 2200;
    sun.shadow.camera.left = -920;
    sun.shadow.camera.right = 920;
    sun.shadow.camera.top = 920;
    sun.shadow.camera.bottom = -920;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 1.3;
    sun.shadow.radius = 2.8;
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

    // Rich procedural PBR materials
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
      color: '#374151',
      roughnessMap: rimPbr.roughnessMap,
      roughness: 0.62,
      metalness: 0.16,
    });

    const wallPbr = createSolidWallPBR();
    this.solidWallMat = new THREE.MeshPhysicalMaterial({
      map: wallPbr.map,
      bumpMap: wallPbr.bumpMap,
      bumpScale: 1.8,
      roughnessMap: wallPbr.roughnessMap,
      roughness: 0.54,
      metalness: 0.1,
      clearcoat: 0.26,
      clearcoatRoughness: 0.34,
    });

    this.solidPlinthMat = new THREE.MeshStandardMaterial({
      color: '#252E3A',
      roughnessMap: wallPbr.roughnessMap,
      roughness: 0.65,
      metalness: 0.16,
    });

    const metalPbr = createBrushedMetalCapPBR();
    this.solidPostMat = new THREE.MeshPhysicalMaterial({
      map: wallPbr.map,
      bumpMap: wallPbr.bumpMap,
      bumpScale: 1.2,
      roughnessMap: wallPbr.roughnessMap,
      color: '#A8B5C4',
      roughness: 0.44,
      metalness: 0.14,
      clearcoat: 0.32,
      clearcoatRoughness: 0.28,
    });
    this.solidCapMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      bumpMap: metalPbr.bumpMap,
      bumpScale: 0.85,
      roughnessMap: metalPbr.roughnessMap,
      roughness: 0.34,
      metalness: 0.38,
    });

    // 4 unique porous fired-clay brick PBR materials!
    const clayPalette: Array<[number, number, number]> = [
      [186, 76, 36],
      [201, 88, 44],
      [162, 62, 28],
      [190, 80, 38],
    ];
    this.brickShades = clayPalette.map((rgb, idx) => {
      const pbr = createClayBrickPBR(idx, rgb);
      return new THREE.MeshPhysicalMaterial({
        map: pbr.map,
        bumpMap: pbr.bumpMap,
        bumpScale: 2.2,
        roughnessMap: pbr.roughnessMap,
        roughness: 0.78,
        metalness: 0.02,
        clearcoat: 0.1,
        clearcoatRoughness: 0.62,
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

    // HDR emissive materials (> 2.15 threshold) trigger crisp selective UnrealBloomPass!
    this.bulletGoldMat = new THREE.MeshStandardMaterial({
      color: '#FEF08A',
      emissive: '#F59E0B',
      emissiveIntensity: 3.8,
      metalness: 0.45,
      roughness: 0.16,
    });
    this.fragMat = new THREE.MeshStandardMaterial({
      color: '#FDBA74',
      emissive: '#EA580C',
      emissiveIntensity: 4.0,
      roughness: 0.22,
      metalness: 0.14,
    });
    this.homingMat = new THREE.MeshStandardMaterial({
      color: '#F8FAFC',
      emissive: '#EF4444',
      emissiveIntensity: 2.9,
      roughness: 0.24,
      metalness: 0.28,
    });
    this.nitroCoreMat = new THREE.MeshStandardMaterial({
      color: '#E0F2FE',
      emissive: '#06B6D4',
      emissiveIntensity: 4.2,
      roughness: 0.15,
      metalness: 0.1,
    });
    this.nitroCapMat = new THREE.MeshStandardMaterial({
      map: metalPbr.map,
      roughnessMap: metalPbr.roughnessMap,
      color: '#334155',
      roughness: 0.3,
      metalness: 0.72,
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

    this.tankAssets = {
      hullGeo: createTankHullGeometry(),
      paintRoughnessMap: createDiecastPaintRoughness(),
      rubberMat,
      treadPadMat: this.solidPlinthMat,
      chromeMat,
      fragMat: this.fragMat,
      contactShadowMat: this.contactShadowMat,
    };

    const crateSide = new THREE.MeshStandardMaterial({
      map: rimPbr.map,
      roughnessMap: rimPbr.roughnessMap,
      color: '#F4EFE6',
      roughness: 0.44,
      metalness: 0.04,
    });
    const weapons: Array<Exclude<WeaponType, 'normal'>> = ['laser', 'homing', 'gatling', 'frag', 'mine', 'shield'];
    for (const w of weapons) {
      const topMat = new THREE.MeshStandardMaterial({
        map: createCrateIconTexture(w),
        roughness: 0.34,
        metalness: 0.04,
      });
      this.crateMats.set(w, [crateSide, crateSide, topMat, crateSide, crateSide, crateSide]);
    }

    this.resize();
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

    // Invisible pure-white shadow-catcher plane: casts a soft gallery drop shadow onto the #FFFFFF sweep!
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
    this.builtCols = maze.cols;
    this.builtRows = maze.rows;

    if (this.floorSurface) this.floorSurface.dispose();
    this.floorSurface = new FloorDecalSurface(maze.cols, maze.rows, maze.cellSize);
    this.floorSurface.compose(maze);

    // 1. High-res honed limestone paver floor with matching bump & roughness PBR maps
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

    // 2. Sculpted dark-graphite architectural chassis base (top at y=-3 -> zero Z-fighting!)
    const chassis = new THREE.Mesh(
      new RoundedBoxGeometry(worldW + 68, 18, worldH + 68, 4, 12),
      this.arenaChassisMat,
    );
    chassis.position.set(worldW * 0.5, -12, worldH * 0.5);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    this.platformGroup.add(chassis);

    // 3. Textured ceramic-stone outer bumper rails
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
    const cornerCapGeo = new THREE.CylinderGeometry(7.5, 8.2, 3, 18);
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

    // 4. Glowing Cyan & Magenta swirling vortex portals (triggers selective HDR Bloom!)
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
          emissiveIntensity: 4.0,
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

      const light = new THREE.PointLight(hex, 4200, 180, 2);
      light.position.set(p.x, 22, p.y);
      this.floorFxGroup.add(light);
    }

    this.rebuildStudioFloor(worldW, worldH);
    this.frameCamera(worldW, worldH);
  }

  private rebuildWalls(maze: Maze): void {
    this.clearGroup(this.wallGroup);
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
    const studGeo = new THREE.CylinderGeometry(5.2, 6, 3, 18);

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

  /** Builds a sleek floating 3D pressurized Nitro Canister pickup! */
  private buildNitroCanisterMesh(): THREE.Group {
    const g = new THREE.Group();

    const sh = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), this.contactShadowMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.8;
    g.add(sh);

    const spinner = new THREE.Group();
    spinner.name = 'spinner';
    spinner.position.y = 17;
    g.add(spinner);

    // Tilted pressurized metallic cylinder with glowing cyan nitro core
    const tilt = new THREE.Group();
    tilt.rotation.z = 0.36;
    spinner.add(tilt);

    const core = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 6.8, 16, 18), this.nitroCoreMat);
    core.castShadow = true;
    tilt.add(core);

    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 7.6, 4.2, 18), this.nitroCapMat);
    capTop.position.y = 9.2;
    capTop.castShadow = true;
    tilt.add(capTop);

    const capBot = new THREE.Mesh(new THREE.CylinderGeometry(7.6, 7.6, 4.2, 18), this.nitroCapMat);
    capBot.position.y = -9.2;
    capBot.castShadow = true;
    tilt.add(capBot);

    const valve = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.2, 4.5, 12), this.tankAssets.chromeMat);
    valve.position.y = 13.2;
    tilt.add(valve);

    // Center metallic retaining collar
    const band = new THREE.Mesh(new THREE.TorusGeometry(7.2, 1.0, 10, 24), this.tankAssets.chromeMat);
    band.rotation.x = Math.PI / 2;
    tilt.add(band);

    // Orbiting thin glowing cyan halo ring
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(13.5, 1.25, 10, 32),
      new THREE.MeshStandardMaterial({
        color: '#E0F2FE',
        emissive: '#06B6D4',
        emissiveIntensity: 3.4,
        roughness: 0.15,
      }),
    );
    halo.rotation.x = Math.PI / 2.2;
    spinner.add(halo);

    return g;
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
        opacity: 0.9,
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
      opacity: 0.9,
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

  private spawnExhaustWisp(x: number, y: number, angle: number, isNitro: boolean): void {
    const bx = x - Math.cos(angle) * 24;
    const by = y - Math.sin(angle) * 24;
    const mat = new THREE.MeshBasicMaterial({
      color: isNitro ? '#38BDF8' : '#CBD5E1',
      transparent: true,
      opacity: isNitro ? 0.65 : 0.34,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.puffGeo, mat);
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
      life: isNitro ? 0.24 : 0.3,
      maxLife: isNitro ? 0.24 : 0.3,
      kind: 'exhaust',
      startScale: isNitro ? 3.8 : 2.6,
      endScale: isNitro ? 1.2 : 6.8,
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
    const puffCount = Math.round(11 * scale);
    for (let i = 0; i < puffCount; i++) {
      const isCore = i < 4;
      const mat = new THREE.MeshStandardMaterial({
        color: isCore ? '#FFF3C4' : '#FFE8C8',
        emissive: isCore ? '#FF7A18' : '#EA580C',
        emissiveIntensity: isCore ? 4.0 : 0.45,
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
    const mat = new THREE.MeshPhysicalMaterial({ color: colorHex, clearcoat: 0.85, roughness: 0.24 });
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
        this.spawnSparks(ev.x, ev.y, 1, 0, '#06B6D4', 14);
        this.spawnGlowBurst(ev.x, ev.y, '#38BDF8', 48, 0.22);
        this.spawnShockwaveRing(ev.x, ev.y, '#06B6D4', 44);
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
        vis = buildTankMesh(tank.skin, this.tankAssets, {
          showFloorRing: true,
          showContactShadow: true,
          scale: 1.06,
        });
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

      // Twin Nitro Afterburner flames!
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
        : THREE.MathUtils.clamp(accel * 0.00018 + tank.recoil * 0.014, -0.09, 0.11);
      vis.pitchAngle = THREE.MathUtils.lerp(vis.pitchAngle, targetPitch, Math.min(1, dt * 14));
      vis.bodyTiltGroup.rotation.z = vis.pitchAngle;

      const spd = Math.hypot(tank.vx, tank.vy);
      vis.wobblePhase += dt * (4 + spd * 0.06);
      vis.antennaTip.position.x = -6.5 + Math.sin(vis.wobblePhase) * (spd > 5 ? 1.5 : 0.35);

      if ((spd > 35 || isNitro) && !this.reducedMotion) {
        vis.smokeTimer -= dt;
        if (vis.smokeTimer <= 0) {
          vis.smokeTimer = isNitro ? 0.045 : 0.16;
          this.spawnExhaustWisp(tank.x, tank.y, tank.angle, isNitro);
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
            opacity: 0.55,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        glow.scale.set(22, 22, 1);
        g.add(glow);

        const trailGeo = new THREE.BufferGeometry();
        const trailMat = new THREE.LineBasicMaterial({
          color: proj.kind === 'homing' ? '#FB923C' : '#F59E0B',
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
            emissiveIntensity: 3.2,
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
        const blink = mine.armed ? (Math.sin(state.time * 10) > 0.3 ? 3.4 : 0.25) : 1.0;
        (led.material as THREE.MeshStandardMaterial).emissiveIntensity = blink;
      }
    }
    for (const [id, g] of this.mineMeshes) {
      if (!activeMineIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.mineMeshes.delete(id);
      }
    }

    // Sync weapon crates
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

    // Sync collectible 3D Nitro Canisters!
    const activeNitroIds = new Set<number>();
    for (const nitro of state.nitros) {
      activeNitroIds.add(nitro.id);
      let g = this.nitroMeshes.get(nitro.id);
      if (!g) {
        g = this.buildNitroCanisterMesh();
        this.dynamicGroup.add(g);
        this.nitroMeshes.set(nitro.id, g);
      }
      g.position.set(nitro.x, 0, nitro.y);
      const spinner = g.getObjectByName('spinner');
      if (spinner) {
        spinner.position.y = this.reducedMotion ? 17 : 18 + Math.sin(nitro.bobPhase) * 4.2;
        spinner.rotation.y = this.reducedMotion ? 0.4 : nitro.bobPhase * 0.72;
      }
    }
    for (const [id, g] of this.nitroMeshes) {
      if (!activeNitroIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.nitroMeshes.delete(id);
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
        ((p.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.45);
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
