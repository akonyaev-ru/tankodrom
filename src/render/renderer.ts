import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  Maze,
  SimEvent,
  SimState,
  TankSkin,
  WeaponType,
} from '../sim/types';
import {
  createBirchWoodTexture,
  createBoostTexture,
  createBrickTextures,
  createBrickTopTexture,
  createContactShadowTexture,
  createCrateIconTexture,
  createTankDecalTexture,
  FloorDecalSurface,
} from './textures';

interface TankVisual {
  root: THREE.Group;
  turretGroup: THREE.Group;
  barrelGroup: THREE.Group;
  antennaTip: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  skinKey: string;
  wobblePhase: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  life: number;
  maxLife: number;
  kind: 'brick' | 'spark' | 'puff' | 'ring' | 'chunk';
  startScale: number;
  endScale: number;
}

const WALL_HEIGHT = 36;
const POST_HEIGHT = 40;
const VISUAL_WALL_THICK = 16;

/**
 * Three.js WebGL 2.5D PBR tabletop diorama renderer faithful to `docs/reference-visual.jpg`:
 * warm birch tabletop frame, molded cream ABS tray with live tread/scorch decals,
 * matte slate beveled walls with corner posts, textured terracotta brick walls that shatter into
 * bouncing 3D bricks, glossy clearcoat toy tanks, glowing portals, chevron boosts, and cartoon puffs.
 */
export class ToyDioramaRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private readonly container: HTMLElement;
  private readonly worldGroup = new THREE.Group();
  private readonly trayGroup = new THREE.Group();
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
  private readonly laserLines: THREE.Line[] = [];
  private readonly aimLines: THREE.Line[] = [];
  private readonly portalRings: THREE.Mesh[] = [];
  private readonly boostMeshes: THREE.Mesh[] = [];
  private particles: DebrisParticle[] = [];

  // Shared PBR materials & geometries
  private readonly woodMat: THREE.MeshStandardMaterial;
  private readonly trayRimMat: THREE.MeshStandardMaterial;
  private readonly solidWallMat: THREE.MeshStandardMaterial;
  private readonly solidPostMat: THREE.MeshStandardMaterial;
  private readonly brickMat: THREE.MeshStandardMaterial;
  private readonly brickCrackedMat: THREE.MeshStandardMaterial;
  private readonly brickTopMat: THREE.MeshStandardMaterial;
  private readonly brickTopCrackedMat: THREE.MeshStandardMaterial;
  private readonly contactShadowMat: THREE.MeshBasicMaterial;
  private readonly rubberMat: THREE.MeshStandardMaterial;
  private readonly bulletGoldMat: THREE.MeshStandardMaterial;
  private readonly fragMat: THREE.MeshStandardMaterial;
  private readonly homingMat: THREE.MeshStandardMaterial;
  private readonly boostMat: THREE.MeshBasicMaterial;
  private readonly crateMats = new Map<Exclude<WeaponType, 'normal'>, THREE.MeshStandardMaterial[]>();

  private readonly brickDebrisGeo = new THREE.BoxGeometry(10, 6.5, 6);
  private readonly chunkGeo = new THREE.BoxGeometry(7, 7, 7);
  private readonly puffGeo = new THREE.SphereGeometry(1, 14, 12);
  private readonly sparkGeo = new THREE.BoxGeometry(10, 2.2, 2.2);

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
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#CBA270');

    // Calibrated studio environment: glossy reflections without washing out shadows!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.28;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(30, 16 / 9, 50, 4000);

    // Rich sunlit tabletop lighting (casts warm grounded shadows like docs/reference-visual.jpg)
    const hemi = new THREE.HemisphereLight('#FFF5E2', '#9B8060', 0.34);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#FFF3DA', 2.45);
    sun.position.set(-420, 560, -240);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 180;
    sun.shadow.camera.far = 1900;
    sun.shadow.camera.left = -740;
    sun.shadow.camera.right = 740;
    sun.shadow.camera.top = 740;
    sun.shadow.camera.bottom = -740;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 1.6;
    sun.shadow.radius = 3.0;
    this.scene.add(sun);
    this.sunLight = sun;

    const rim = new THREE.DirectionalLight('#D9E8FF', 0.18);
    rim.position.set(620, 320, 420);
    this.scene.add(rim);

    this.worldGroup.add(this.trayGroup, this.wallGroup, this.floorFxGroup, this.dynamicGroup, this.fxGroup);
    this.scene.add(this.worldGroup);

    // Shared materials tuned to docs/reference-visual.jpg
    this.woodMat = new THREE.MeshStandardMaterial({
      map: createBirchWoodTexture(),
      roughness: 0.64,
      metalness: 0.02,
    });
    this.trayRimMat = new THREE.MeshStandardMaterial({
      color: '#DDD0B8',
      roughness: 0.54,
      metalness: 0.03,
    });
    this.solidWallMat = new THREE.MeshStandardMaterial({
      color: '#525E6C',
      roughness: 0.4,
      metalness: 0.08,
    });
    this.solidPostMat = new THREE.MeshStandardMaterial({
      color: '#637080',
      roughness: 0.34,
      metalness: 0.1,
    });

    const brickIntact = createBrickTextures(false);
    this.brickMat = new THREE.MeshStandardMaterial({
      map: brickIntact.map,
      bumpMap: brickIntact.bumpMap,
      bumpScale: 2.2,
      roughness: 0.68,
      metalness: 0.02,
    });
    const brickCrack = createBrickTextures(true);
    this.brickCrackedMat = new THREE.MeshStandardMaterial({
      map: brickCrack.map,
      bumpMap: brickCrack.bumpMap,
      bumpScale: 2.8,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.brickTopMat = new THREE.MeshStandardMaterial({
      map: createBrickTopTexture(false),
      roughness: 0.62,
      metalness: 0.02,
    });
    this.brickTopCrackedMat = new THREE.MeshStandardMaterial({
      map: createBrickTopTexture(true),
      roughness: 0.66,
      metalness: 0.02,
    });
    this.contactShadowMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      depthWrite: false,
    });

    this.rubberMat = new THREE.MeshStandardMaterial({
      color: '#1A1F26',
      roughness: 0.85,
      metalness: 0.05,
    });
    this.bulletGoldMat = new THREE.MeshStandardMaterial({
      color: '#F5C443',
      emissive: '#B45309',
      emissiveIntensity: 0.35,
      metalness: 0.78,
      roughness: 0.22,
    });
    this.fragMat = new THREE.MeshStandardMaterial({
      color: '#F97316',
      emissive: '#EA580C',
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.2,
    });
    this.homingMat = new THREE.MeshStandardMaterial({
      color: '#F8FAFC',
      emissive: '#EF4444',
      emissiveIntensity: 0.28,
      roughness: 0.3,
      metalness: 0.3,
    });
    this.boostMat = new THREE.MeshBasicMaterial({
      map: createBoostTexture(),
      transparent: true,
      depthWrite: false,
    });

    const crateSide = new THREE.MeshStandardMaterial({
      color: '#F5EFE2',
      roughness: 0.38,
      metalness: 0.05,
    });
    const weapons: Array<Exclude<WeaponType, 'normal'>> = ['laser', 'homing', 'gatling', 'frag', 'mine', 'shield'];
    for (const w of weapons) {
      const topMat = new THREE.MeshStandardMaterial({
        map: createCrateIconTexture(w),
        roughness: 0.32,
        metalness: 0.04,
      });
      this.crateMats.set(w, [crateSide, crateSide, topMat, crateSide, crateSide, crateSide]);
    }

    this.resize();
  }

  private sunLight: THREE.DirectionalLight;

  public resize(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.builtCols > 0) {
      this.frameCamera(this.builtCols * 100, this.builtRows * 100);
    }
  }

  /** Converts client pointer coordinates to 2D world coordinates on the floor plane (Y = 0). */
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
    this.baseLookAt.set(cx, 0, cz + 10);

    // Frame the full birch tray tightly so it fills the viewport like docs/reference-visual.jpg
    const padW = worldW + 135;
    const padH = worldH + 150;
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const hFovRad = 2 * Math.atan(Math.tan(vFovRad * 0.5) * this.camera.aspect);

    const distH = (padH * 0.5) / Math.tan(vFovRad * 0.5);
    const distW = (padW * 0.5) / Math.tan(hFovRad * 0.5);
    const dist = Math.max(distH, distW) * 1.02;

    // 22° tabletop angle shows chunky brick facades & grounded shadows while keeping corridors 100% readable
    const tiltRad = THREE.MathUtils.degToRad(21.5);
    this.baseCameraPos.set(
      cx,
      Math.cos(tiltRad) * dist,
      cz + 10 + Math.sin(tiltRad) * dist,
    );
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(this.baseLookAt);

    // Directional sunlight from top-left casting rich shadows to bottom-right
    this.sunLight.target.position.set(cx, 0, cz);
    this.sunLight.position.set(cx - 420, 560, cz - 260);
    this.sunLight.target.updateMatrixWorld();
  }

  private rebuildTray(maze: Maze): void {
    this.clearGroup(this.trayGroup);
    this.clearGroup(this.floorFxGroup);
    this.portalRings.length = 0;
    this.boostMeshes.length = 0;

    const worldW = maze.cols * maze.cellSize;
    const worldH = maze.rows * maze.cellSize;
    this.builtCols = maze.cols;
    this.builtRows = maze.rows;

    if (this.floorSurface) this.floorSurface.dispose();
    this.floorSurface = new FloorDecalSurface(maze.cols, maze.rows, maze.cellSize);

    // 1. Arena floor plane with live decal texture
    const floorMat = new THREE.MeshStandardMaterial({
      map: this.floorSurface.texture,
      roughness: 0.62,
      metalness: 0.02,
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW + 24, worldH + 24), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(worldW * 0.5, 0, worldH * 0.5);
    floorMesh.receiveShadow = true;
    this.trayGroup.add(floorMesh);

    // 2. Molded cream ABS inner tray rim (4 sloped/thick border bars around the playfield)
    const rimThick = 28;
    const rimHeight = 26;
    const rimBars: Array<[number, number, number, number]> = [
      [worldW * 0.5, -rimThick * 0.5 - 8, worldW + rimThick * 2 + 16, rimThick],
      [worldW * 0.5, worldH + rimThick * 0.5 + 8, worldW + rimThick * 2 + 16, rimThick],
      [-rimThick * 0.5 - 8, worldH * 0.5, rimThick, worldH + 16],
      [worldW + rimThick * 0.5 + 8, worldH * 0.5, rimThick, worldH + 16],
    ];
    for (const [x, z, w, d] of rimBars) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, rimHeight, d), this.trayRimMat);
      m.position.set(x, rimHeight * 0.5 - 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.trayGroup.add(m);
    }

    // 3. Outer warm birch tabletop wood frame surrounding the cream tray
    const woodThick = 68;
    const woodHeight = 30;
    const outerOffset = rimThick + 8;
    const woodBars: Array<[number, number, number, number]> = [
      [worldW * 0.5, -outerOffset - woodThick * 0.5, worldW + (outerOffset + woodThick) * 2, woodThick],
      [worldW * 0.5, worldH + outerOffset + woodThick * 0.5, worldW + (outerOffset + woodThick) * 2, woodThick],
      [-outerOffset - woodThick * 0.5, worldH * 0.5, woodThick, worldH + outerOffset * 2],
      [worldW + outerOffset + woodThick * 0.5, worldH * 0.5, woodThick, worldH + outerOffset * 2],
    ];
    for (const [x, z, w, d] of woodBars) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, woodHeight, d), this.woodMat);
      m.position.set(x, woodHeight * 0.5 - 2, z);
      m.castShadow = true;
      m.receiveShadow = true;
      this.trayGroup.add(m);
    }

    // Extended warm tabletop surface outside frame
    const tablePlane = new THREE.Mesh(new THREE.PlaneGeometry(worldW + 1800, worldH + 1400), this.woodMat);
    tablePlane.rotation.x = -Math.PI / 2;
    tablePlane.position.set(worldW * 0.5, -4, worldH * 0.5);
    tablePlane.receiveShadow = true;
    this.trayGroup.add(tablePlane);

    // 4. Boost pads
    for (const pad of maze.boostPads) {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(66, 66), this.boostMat);
      plane.rotation.x = -Math.PI / 2;
      plane.rotation.z = -Math.atan2(pad.dirY, pad.dirX);
      plane.position.set(pad.x, 0.8, pad.y);
      this.floorFxGroup.add(plane);
      this.boostMeshes.push(plane);
    }

    // 5. Glowing Cyan & Magenta floor ring portals (vibrant acrylic ring + dark groove + colored bounce light!)
    for (const p of maze.portals) {
      const hex = p.color === 'cyan' ? '#00D4FF' : '#E040FB';
      const coreHex = p.color === 'cyan' ? '#E0F7FA' : '#FCE4EC';

      // Dark recessed floor bezel so portal pops sharply off the cream tray
      const groove = new THREE.Mesh(
        new THREE.RingGeometry(p.radius - 5.5, p.radius + 5.5, 32),
        new THREE.MeshBasicMaterial({
          color: '#3A3228',
          transparent: true,
          opacity: 0.38,
          depthWrite: false,
        }),
      );
      groove.rotation.x = -Math.PI / 2;
      groove.position.set(p.x, 0.7, p.y);
      this.floorFxGroup.add(groove);

      const baseRing = new THREE.Mesh(
        new THREE.TorusGeometry(p.radius, 4.2, 14, 36),
        new THREE.MeshStandardMaterial({
          color: coreHex,
          emissive: hex,
          emissiveIntensity: 2.35,
          roughness: 0.15,
        }),
      );
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.set(p.x, 2.6, p.y);
      this.floorFxGroup.add(baseRing);
      this.portalRings.push(baseRing);

      // Soft inner disc glow
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(p.radius - 3, 24),
        new THREE.MeshBasicMaterial({
          color: hex,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(p.x, 0.95, p.y);
      this.floorFxGroup.add(disc);

      // Real local bounce light illuminating nearby grey walls like the reference!
      const light = new THREE.PointLight(hex, 4200, 165, 2);
      light.position.set(p.x, 22, p.y);
      this.floorFxGroup.add(light);
    }

    this.frameCamera(worldW, worldH);
  }

  private rebuildWalls(maze: Maze): void {
    this.clearGroup(this.wallGroup);
    const cs = maze.cellSize;
    const thick = VISUAL_WALL_THICK;

    // Horizontal walls
    for (let r = 1; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        const edge = maze.hWalls[r]![c]!;
        if (edge.kind !== 'solid' && edge.kind !== 'crackable') continue;

        const isBrick = edge.kind === 'crackable';
        const wLen = cs - thick * 0.45;
        const h = isBrick ? WALL_HEIGHT - 3 : WALL_HEIGHT;

        if (isBrick) {
          const sideMat = edge.hp <= 1 ? this.brickCrackedMat : this.brickMat;
          const topMat = edge.hp <= 1 ? this.brickTopCrackedMat : this.brickTopMat;
          // Material order on BoxGeometry: +X, -X, +Y (top), -Y, +Z (front), -Z (back)
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(wLen, h, thick), [
            sideMat,
            sideMat,
            topMat,
            sideMat,
            sideMat,
            sideMat,
          ]);
          mesh.position.set((c + 0.5) * cs, h * 0.5, r * cs);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.wallGroup.add(mesh);
        } else {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(wLen, h, thick), this.solidWallMat);
          mesh.position.set((c + 0.5) * cs, h * 0.5, r * cs);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.wallGroup.add(mesh);

          const cap = new THREE.Mesh(new THREE.BoxGeometry(wLen - 2, 3.2, thick + 1.8), this.solidPostMat);
          cap.position.set((c + 0.5) * cs, h + 1.1, r * cs);
          cap.castShadow = true;
          this.wallGroup.add(cap);
        }
      }
    }

    // Vertical walls (rotate BoxGeometry by 90° so brick top & side UVs align cleanly without stretching!)
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 1; c < maze.cols; c++) {
        const edge = maze.vWalls[r]![c]!;
        if (edge.kind !== 'solid' && edge.kind !== 'crackable') continue;

        const isBrick = edge.kind === 'crackable';
        const wLen = cs - thick * 0.45;
        const h = isBrick ? WALL_HEIGHT - 3 : WALL_HEIGHT;

        if (isBrick) {
          const sideMat = edge.hp <= 1 ? this.brickCrackedMat : this.brickMat;
          const topMat = edge.hp <= 1 ? this.brickTopCrackedMat : this.brickTopMat;
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(wLen, h, thick), [
            sideMat,
            sideMat,
            topMat,
            sideMat,
            sideMat,
            sideMat,
          ]);
          mesh.rotation.y = Math.PI / 2;
          mesh.position.set(c * cs, h * 0.5, (r + 0.5) * cs);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.wallGroup.add(mesh);
        } else {
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(thick, h, wLen), this.solidWallMat);
          mesh.position.set(c * cs, h * 0.5, (r + 0.5) * cs);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.wallGroup.add(mesh);

          const cap = new THREE.Mesh(new THREE.BoxGeometry(thick + 1.8, 3.2, wLen - 2), this.solidPostMat);
          cap.position.set(c * cs, h + 1.1, (r + 0.5) * cs);
          cap.castShadow = true;
          this.wallGroup.add(cap);
        }
      }
    }

    // Chunky molded corner posts at every interior wall junction (exact match to reference!)
    const postGeo = new THREE.BoxGeometry(thick + 4.5, POST_HEIGHT, thick + 4.5);
    const postTopGeo = new THREE.BoxGeometry(thick + 2.5, 3, thick + 2.5);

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

        const cap = new THREE.Mesh(postTopGeo, this.solidPostMat);
        cap.position.set(c * cs, POST_HEIGHT + 1.2, r * cs);
        this.wallGroup.add(cap);
      }
    }
  }

  private buildTankVisual(skin: TankSkin): TankVisual {
    const root = new THREE.Group();
    const modelGroup = new THREE.Group();
    modelGroup.scale.setScalar(1.18);
    root.add(modelGroup);

    // Grounded soft contact shadow right under the tank
    const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(58, 48), this.contactShadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(3, 0.65, 3);
    root.add(shadowPlane);

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: skin.bodyHex,
      roughness: 0.22,
      metalness: 0.06,
      clearcoat: 0.92,
      clearcoatRoughness: 0.12,
    });
    const turretMat = new THREE.MeshPhysicalMaterial({
      color: skin.turretHex,
      roughness: 0.2,
      metalness: 0.08,
      clearcoat: 0.94,
      clearcoatRoughness: 0.1,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: skin.accentHex,
      roughness: 0.3,
      metalness: 0.15,
    });

    // Left & right chunky rubber treads with molded wheel hubs
    for (const side of [-1, 1] as const) {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(40, 9.5, 8.5), this.rubberMat);
      tread.position.set(0, 5.2, side * 14.2);
      tread.castShadow = true;
      tread.receiveShadow = true;
      modelGroup.add(tread);

      for (const wx of [-12, 0, 12]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.6, 9.2, 10), bodyMat);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 4.6, side * 14.2);
        modelGroup.add(wheel);
      }
    }

    // Main glossy ABS hull (sloped front toy look)
    const hull = new THREE.Mesh(new THREE.BoxGeometry(37, 11.5, 24), bodyMat);
    hull.position.set(0, 10.5, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    modelGroup.add(hull);

    // Front bumper / headlights
    const frontSlope = new THREE.Mesh(new THREE.BoxGeometry(8, 7.5, 22), bodyMat);
    frontSlope.position.set(17.5, 8.5, 0);
    frontSlope.rotation.z = -0.35;
    frontSlope.castShadow = true;
    modelGroup.add(frontSlope);

    const lampMat = new THREE.MeshStandardMaterial({
      color: '#FEF9C3',
      emissive: '#FDE047',
      emissiveIntensity: 0.65,
      roughness: 0.2,
    });
    for (const lz of [-7.5, 7.5]) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(2.1, 8, 8), lampMat);
      lamp.position.set(19.5, 11.5, lz);
      modelGroup.add(lamp);
    }

    // Top decal plate on rear deck
    const decalTex = createTankDecalTexture(skin.decal, skin.accentHex);
    if (decalTex) {
      const decalPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(13, 13),
        new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false }),
      );
      decalPlane.rotation.x = -Math.PI / 2;
      decalPlane.rotation.z = -Math.PI / 2;
      decalPlane.position.set(-10.5, 16.5, 0);
      modelGroup.add(decalPlane);
    }

    // Turret group (4 distinct styles from Garage!)
    const turretGroup = new THREE.Group();
    turretGroup.position.set(1, 16.5, 0);
    modelGroup.add(turretGroup);

    if (skin.turretStyle === 'heavy') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(21, 10, 19), turretMat);
      base.position.y = 4.5;
      base.castShadow = true;
      turretGroup.add(base);
    } else if (skin.turretStyle === 'buggy') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(10.5, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), turretMat);
      dome.scale.set(1.25, 0.85, 1.0);
      dome.castShadow = true;
      turretGroup.add(dome);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(5, 2.2, 20), accentMat);
      wing.position.set(-14, 2, 0);
      turretGroup.add(wing);
    } else {
      // Classic & Twin rounded toy dome turret (like docs/reference-visual.jpg!)
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(9.5, 11.5, 9, 18), turretMat);
      dome.position.y = 4.5;
      dome.castShadow = true;
      turretGroup.add(dome);
      const hatch = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.2, 2.5, 14), accentMat);
      hatch.position.set(-2, 9.5, -2.5);
      turretGroup.add(hatch);
    }

    // Spring antenna with shiny toy tip
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 13, 6), this.rubberMat);
    stem.position.set(-6.5, 14.5, 5.5);
    turretGroup.add(stem);
    const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(2.1, 10, 10), accentMat);
    antennaTip.position.set(-6.5, 21.5, 5.5);
    turretGroup.add(antennaTip);

    // Barrel group (recoil slides along -X)
    const barrelGroup = new THREE.Group();
    barrelGroup.position.set(8, 5, 0);
    turretGroup.add(barrelGroup);

    const addBarrel = (zOff: number, rad: number, len: number) => {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 1.12, len, 12), turretMat);
      tube.rotation.z = -Math.PI / 2;
      tube.position.set(len * 0.5, 0, zOff);
      tube.castShadow = true;
      barrelGroup.add(tube);

      const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(rad * 1.32, rad * 1.28, 3.6, 12), this.rubberMat);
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

    // Energy shield bubble
    const shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(28, 22, 16),
      new THREE.MeshPhysicalMaterial({
        color: '#38BDF8',
        emissive: '#0284C7',
        emissiveIntensity: 0.45,
        transparent: true,
        opacity: 0.28,
        roughness: 0.1,
        metalness: 0.1,
        depthWrite: false,
      }),
    );
    shieldMesh.position.y = 14;
    shieldMesh.visible = false;
    root.add(shieldMesh);

    const skinKey = `${skin.colorId}|${skin.turretStyle}|${skin.decal}`;
    return { root, turretGroup, barrelGroup, antennaTip, shieldMesh, skinKey, wobblePhase: 0 };
  }

  private spawnBrickExplosion(x: number, y: number, count: number): void {
    const colors = ['#D36B40', '#C45B32', '#B54E27', '#E07A4F'];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: colors[i % colors.length],
        roughness: 0.72,
      });
      const mesh = new THREE.Mesh(this.brickDebrisGeo, mat);
      mesh.castShadow = true;
      mesh.position.set(x + (Math.random() - 0.5) * 18, 8 + Math.random() * 14, y + (Math.random() - 0.5) * 18);
      this.fxGroup.add(mesh);

      const a = Math.random() * Math.PI * 2;
      const spd = 70 + Math.random() * 145;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 120 + Math.random() * 165,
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

  /** Puffy stylized cream-orange-white explosion cloud matching docs/reference-visual.jpg! */
  private spawnCartoonExplosion(x: number, y: number, scale = 1): void {
    const puffCount = Math.round(9 * scale);
    for (let i = 0; i < puffCount; i++) {
      const isCore = i < 3;
      const mat = new THREE.MeshStandardMaterial({
        color: isCore ? '#FFF7D6' : '#FFFDF8',
        emissive: isCore ? '#FB923C' : '#FDBA74',
        emissiveIntensity: isCore ? 1.4 : 0.45,
        roughness: 0.85,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(this.puffGeo, mat);
      const a = Math.random() * Math.PI * 2;
      const r = isCore ? Math.random() * 8 : 6 + Math.random() * 16 * scale;
      mesh.position.set(x + Math.cos(a) * r, 12 + Math.random() * 14 * scale, y + Math.sin(a) * r);
      this.fxGroup.add(mesh);

      const s = (isCore ? 14 : 9 + Math.random() * 8) * scale;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * (25 + Math.random() * 45),
        vy: 35 + Math.random() * 50,
        vz: Math.sin(a) * (25 + Math.random() * 45),
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0.36 + Math.random() * 0.28,
        maxLife: 0.64,
        kind: 'puff',
        startScale: s * 0.55,
        endScale: s * 1.45,
      });
    }
  }

  private spawnSparks(x: number, y: number, nx: number, ny: number, color = '#FEF08A', count = 7): void {
    const baseAngle = Math.atan2(ny, nx);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      const a = baseAngle + (Math.random() - 0.5) * 1.6;
      mesh.position.set(x, 14 + (Math.random() - 0.5) * 4, y);
      mesh.rotation.y = -a;
      this.fxGroup.add(mesh);
      const spd = 120 + Math.random() * 180;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 30 + Math.random() * 65,
        vz: Math.sin(a) * spd,
        rx: 0,
        ry: 0,
        rz: 0,
        life: 0.18 + Math.random() * 0.14,
        maxLife: 0.32,
        kind: 'spark',
        startScale: 1.1,
        endScale: 0.1,
      });
    }
  }

  private spawnTankChunks(x: number, y: number, colorHex: string): void {
    const mat = new THREE.MeshPhysicalMaterial({ color: colorHex, clearcoat: 0.8, roughness: 0.25 });
    for (let i = 0; i < 12; i++) {
      const mesh = new THREE.Mesh(this.chunkGeo, mat);
      mesh.castShadow = true;
      mesh.position.set(x, 14, y);
      this.fxGroup.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const spd = 90 + Math.random() * 160;
      this.particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 140 + Math.random() * 180,
        vz: Math.sin(a) * spd,
        rx: (Math.random() - 0.5) * 16,
        ry: (Math.random() - 0.5) * 16,
        rz: (Math.random() - 0.5) * 16,
        life: 1.0 + Math.random() * 0.45,
        maxLife: 1.45,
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
        this.spawnSparks(ev.x, ev.y, ev.nx, ev.ny, '#FEF08A', 8);
      } else if (ev.type === 'shot') {
        this.spawnSparks(ev.x, ev.y, Math.cos(ev.angle), Math.sin(ev.angle), '#FDE68A', 4);
      } else if (ev.type === 'wall_crack') {
        this.spawnBrickExplosion(ev.x, ev.y, 5);
      } else if (ev.type === 'wall_break') {
        this.spawnBrickExplosion(ev.x, ev.y, 15);
        this.spawnCartoonExplosion(ev.x, ev.y, 1.05);
        this.floorSurface?.stampScorch(ev.x, ev.y, 34);
        this.triggerShake(0.18, 6);
      } else if (ev.type === 'tank_destroyed') {
        this.spawnCartoonExplosion(ev.x, ev.y, 1.35);
        this.spawnTankChunks(ev.x, ev.y, ev.colorHex);
        this.floorSurface?.stampScorch(ev.x, ev.y, 42);
        this.triggerShake(0.28, 11);
      } else if (ev.type === 'frag_explode' || ev.type === 'mine_explode') {
        this.spawnCartoonExplosion(ev.x, ev.y, 1.15);
        this.floorSurface?.stampScorch(ev.x, ev.y, 38);
        this.triggerShake(0.22, 8);
      } else if (ev.type === 'shield_break') {
        this.spawnSparks(ev.x, ev.y, 0, 1, '#38BDF8', 14);
      } else if (ev.type === 'portal') {
        const col = ev.color === 'cyan' ? '#22D3EE' : '#E879F9';
        this.spawnSparks(ev.x1, ev.y1, 1, 0, col, 8);
        this.spawnSparks(ev.x2, ev.y2, -1, 0, col, 8);
      } else if (ev.type === 'boost') {
        this.spawnSparks(ev.x, ev.y, 1, 0, '#FACC15', 6);
      }
    }
  }

  private triggerShake(duration: number, magnitude: number): void {
    if (this.reducedMotion) return;
    this.shakeTime = Math.max(this.shakeTime, duration);
    this.shakeMag = Math.max(this.shakeMag, magnitude);
  }

  /** Syncs 3D scene objects with the authoritative 2D `SimState` and renders a frame. */
  public render(
    state: SimState,
    laserPreviews: ReadonlyArray<{ points: Array<{ x: number; y: number; jumped?: boolean }>; color: string }>,
    dt: number,
  ): void {
    // 1. Rebuild tray on new round/seed, walls on mazeVersion change
    if (state.maze.seed !== this.builtMazeSeed || state.maze.cols !== this.builtCols || state.maze.rows !== this.builtRows) {
      this.builtMazeSeed = state.maze.seed;
      this.builtMazeVersion = -1;
      this.rebuildTray(state.maze);
      this.clearParticles();
    }
    if (state.maze.version !== this.builtMazeVersion) {
      this.builtMazeVersion = state.maze.version;
      this.rebuildWalls(state.maze);
    }

    // 2. Animate portals & boost pads
    for (let i = 0; i < this.portalRings.length; i++) {
      const ring = this.portalRings[i]!;
      const pulse = this.reducedMotion ? 1 : 1 + Math.sin(state.time * 4.2 + i * Math.PI) * 0.06;
      ring.scale.set(pulse, pulse, 1);
    }
    for (const bm of this.boostMeshes) {
      const pulse = this.reducedMotion ? 0.92 : 0.78 + Math.sin(state.time * 7) * 0.22;
      (bm.material as THREE.MeshBasicMaterial).opacity = pulse;
    }

    // 3. Sync tanks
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
      vis.barrelGroup.position.x = 8 - tank.recoil;
      vis.shieldMesh.visible = tank.shieldActive;
      if (tank.shieldActive && !this.reducedMotion) {
        const sc = 1 + Math.sin(state.time * 6) * 0.04;
        vis.shieldMesh.scale.setScalar(sc);
      }

      // Cute subtle toy antenna wobble when driving
      const spd = Math.hypot(tank.vx, tank.vy);
      vis.wobblePhase += dt * (4 + spd * 0.06);
      vis.antennaTip.position.x = -6.5 + Math.sin(vis.wobblePhase) * (spd > 5 ? 1.4 : 0.35);
    }

    // 4. Sync projectiles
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
          const body = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 4.2, 16, 10), this.homingMat);
          body.rotation.z = -Math.PI / 2;
          g.add(body);
          const nose = new THREE.Mesh(new THREE.ConeGeometry(3.4, 7, 10), this.fragMat);
          nose.rotation.z = -Math.PI / 2;
          nose.position.x = 11;
          g.add(nose);
        } else {
          // Golden elongated shell matching docs/reference-visual.jpg!
          const len = proj.kind === 'gatling' ? 7 : 12;
          const cap = new THREE.Mesh(new THREE.CapsuleGeometry(proj.radius * 0.72, len * 0.55, 6, 10), this.bulletGoldMat);
          cap.rotation.z = -Math.PI / 2;
          cap.castShadow = true;
          g.add(cap);
        }

        const trailGeo = new THREE.BufferGeometry();
        const trailMat = new THREE.LineBasicMaterial({
          color: proj.kind === 'homing' ? '#FB923C' : '#FDE047',
          transparent: true,
          opacity: 0.65,
        });
        const trail = new THREE.Line(trailGeo, trailMat);
        this.dynamicGroup.add(g, trail);
        entry = { mesh: g, trail };
        this.projMeshes.set(proj.id, entry);
      }

      entry.mesh.position.set(proj.x, 15, proj.y);
      entry.mesh.rotation.y = -Math.atan2(proj.vy, proj.vx);

      const pts = proj.trail.map((p) => new THREE.Vector3(p.x, 15, p.y));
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

    // 5. Sync mines
    const activeMineIds = new Set<number>();
    for (const mine of state.mines) {
      activeMineIds.add(mine.id);
      let g = this.mineMeshes.get(mine.id);
      if (!g) {
        g = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(11, 13, 4.5, 16),
          new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.45, metalness: 0.3 }),
        );
        disc.position.y = 2.5;
        disc.castShadow = true;
        g.add(disc);
        const led = new THREE.Mesh(
          new THREE.SphereGeometry(3.2, 10, 8),
          new THREE.MeshStandardMaterial({
            color: '#EF4444',
            emissive: '#EF4444',
            emissiveIntensity: 1.5,
          }),
        );
        led.position.y = 5.5;
        led.name = 'led';
        g.add(led);
        this.dynamicGroup.add(g);
        this.mineMeshes.set(mine.id, g);
      }
      g.position.set(mine.x, 0, mine.y);
      const led = g.getObjectByName('led') as THREE.Mesh | undefined;
      if (led) {
        const blink = mine.armed ? (Math.sin(state.time * 10) > 0.3 ? 1.8 : 0.25) : 0.8;
        (led.material as THREE.MeshStandardMaterial).emissiveIntensity = blink;
      }
    }
    for (const [id, g] of this.mineMeshes) {
      if (!activeMineIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.mineMeshes.delete(id);
      }
    }

    // 6. Sync power-up crates
    const activeCrateIds = new Set<number>();
    for (const crate of state.crates) {
      activeCrateIds.add(crate.id);
      let g = this.crateMeshes.get(crate.id);
      if (!g) {
        g = new THREE.Group();
        const mats = this.crateMats.get(crate.weapon)!;
        const box = new THREE.Mesh(new THREE.BoxGeometry(24, 24, 24), mats);
        box.castShadow = true;
        box.receiveShadow = true;
        g.add(box);
        this.dynamicGroup.add(g);
        this.crateMeshes.set(crate.id, g);
      }
      const bob = this.reducedMotion ? 14 : 15 + Math.sin(crate.bobPhase) * 3.5;
      g.position.set(crate.x, bob, crate.y);
      g.rotation.y = this.reducedMotion ? 0.35 : crate.bobPhase * 0.45;
    }
    for (const [id, g] of this.crateMeshes) {
      if (!activeCrateIds.has(id)) {
        this.dynamicGroup.remove(g);
        this.crateMeshes.delete(id);
      }
    }

    // 7. Render active fired lasers & laser aiming previews
    for (const l of this.laserLines) {
      this.fxGroup.remove(l);
      l.geometry.dispose();
    }
    this.laserLines.length = 0;

    for (const laser of state.lasers) {
      const alpha = Math.max(0, laser.life / laser.maxLife);
      this.addSegmentedBeam(laser.points, '#EF4444', alpha, false, this.laserLines);
      this.addSegmentedBeam(laser.points, '#FEF08A', alpha * 0.9, false, this.laserLines, 16.5);
    }

    for (const l of this.aimLines) {
      this.fxGroup.remove(l);
      l.geometry.dispose();
    }
    this.aimLines.length = 0;

    for (const prev of laserPreviews) {
      this.addSegmentedBeam(prev.points, '#EF4444', 0.65, true, this.aimLines);
    }

    // 8. Step 3D debris / puff / spark particles
    this.updateParticles(dt);

    // 9. Camera shake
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

    this.renderer.render(this.scene, this.camera);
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
        p.vy -= 560 * dt; // crisp gravity
        if (p.mesh.position.y < 3.2) {
          p.mesh.position.y = 3.2;
          p.vy = Math.abs(p.vy) * 0.42;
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
        (p.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, (1 - t) * 0.95);
      } else if (p.kind === 'spark') {
        p.vx *= 0.9;
        p.vz *= 0.9;
        p.mesh.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, t));
        (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t);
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
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
