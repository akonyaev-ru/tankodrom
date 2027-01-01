import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { TankSkin } from '../sim/types';
import {
  createBrushedMetalCapPBR,
  createDiecastPaintRoughness,
} from './textures';
import {
  buildTankMesh,
  createTankHullGeometry,
  type TankSharedAssets,
  type TankVisual,
} from './tankMesh';

/**
 * Interactive 3D Studio Turntable inside the Garage <dialog>:
 * - Uses the exact same `buildTankMesh` builder as live gameplay (100% parity)
 * - Pointer drag-to-orbit 360° + smooth idle turntable rotation
 * - Subtle recoil kick & spring scale bounce when swapping skins/turrets/decals
 * - Only runs its animation loop while the Garage modal is open
 */
export class GarageTankPreview {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pivot = new THREE.Group();
  private readonly tankAssets: TankSharedAssets;

  private tankVis: TankVisual | null = null;
  private rafId: number | null = null;
  private lastTime = 0;

  private yaw = -0.62;
  private pitch = 0.44;
  private dragging = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private recoil = 0;
  private popScale = 1;
  private reducedMotion: boolean;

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
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#F7F8FA');

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(32, 4 / 3, 10, 800);

    // Clean three-point studio product lighting
    const hemi = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 0.65);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight('#FFFDF8', 1.9);
    key.position.set(70, 125, 85);
    key.castShadow = true;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.near = 20;
    key.shadow.camera.far = 360;
    key.shadow.camera.left = -85;
    key.shadow.camera.right = 85;
    key.shadow.camera.top = 85;
    key.shadow.camera.bottom = -85;
    key.shadow.bias = -0.0005;
    key.shadow.radius = 3;
    this.scene.add(key);

    const rim = new THREE.DirectionalLight('#DBEAFE', 0.65);
    rim.position.set(-90, 65, -70);
    this.scene.add(rim);

    // Minimalist architectural studio turntable disc + soft floor shadow catcher
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 44, 4.5, 48),
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.42,
        metalness: 0.04,
      }),
    );
    pedestal.position.y = -2.3;
    pedestal.receiveShadow = true;
    this.scene.add(pedestal);

    const ringAccent = new THREE.Mesh(
      new THREE.TorusGeometry(42.2, 0.7, 12, 64),
      new THREE.MeshStandardMaterial({
        color: '#CBD5E1',
        roughness: 0.35,
        metalness: 0.4,
      }),
    );
    ringAccent.rotation.x = Math.PI / 2;
    ringAccent.position.y = -0.1;
    this.scene.add(ringAccent);

    const shadowFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(320, 320),
      new THREE.ShadowMaterial({ opacity: 0.14 }),
    );
    shadowFloor.rotation.x = -Math.PI / 2;
    shadowFloor.position.y = -4.6;
    shadowFloor.receiveShadow = true;
    this.scene.add(shadowFloor);

    this.scene.add(this.pivot);

    const metalPbr = createBrushedMetalCapPBR();
    this.tankAssets = {
      hullGeo: createTankHullGeometry(),
      paintRoughnessMap: createDiecastPaintRoughness(),
      rubberMat: new THREE.MeshStandardMaterial({ color: '#1C222B', roughness: 0.85, metalness: 0.05 }),
      treadPadMat: new THREE.MeshStandardMaterial({ color: '#2B3544', roughness: 0.7, metalness: 0.15 }),
      chromeMat: new THREE.MeshStandardMaterial({
        map: metalPbr.map,
        roughnessMap: metalPbr.roughnessMap,
        color: '#E5ECF4',
        roughness: 0.22,
        metalness: 0.84,
      }),
      fragMat: new THREE.MeshStandardMaterial({
        color: '#FDBA74',
        emissive: '#EA580C',
        emissiveIntensity: 1.5,
      }),
    };

    this.bindPointerControls();
    this.updateCamera();
  }

  private bindPointerControls(): void {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.yaw -= dx * 0.011;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.007, 0.2, 1.05);
      this.updateCamera();
    });
    const endDrag = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragging = false;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
  }

  private updateCamera(): void {
    const dist = 132;
    const targetY = 13;
    this.camera.position.set(
      Math.cos(this.pitch) * Math.sin(this.yaw) * dist,
      targetY + Math.sin(this.pitch) * dist,
      Math.cos(this.pitch) * Math.cos(this.yaw) * dist,
    );
    this.camera.lookAt(0, targetY, 0);
  }

  public setSkin(skin: TankSkin, celebrate = true): void {
    if (this.tankVis) {
      this.pivot.remove(this.tankVis.root);
    }
    this.tankVis = buildTankMesh(skin, this.tankAssets, {
      showFloorRing: false,
      showContactShadow: false,
      scale: 1.12,
    });
    this.pivot.add(this.tankVis.root);

    if (celebrate && !this.reducedMotion) {
      this.recoil = 5.5;
      this.popScale = 0.94;
    }
  }

  public triggerRecoilPreview(): void {
    if (!this.reducedMotion) {
      this.recoil = 7.0;
    }
  }

  public resize(): void {
    const w = Math.max(240, this.container.clientWidth);
    const h = Math.max(220, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  public start(): void {
    this.resize();
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;

      if (!this.dragging && !this.reducedMotion) {
        this.yaw += dt * 0.42;
        this.updateCamera();
      }

      if (this.tankVis) {
        this.recoil = Math.max(0, this.recoil - dt * 24);
        this.tankVis.barrelGroup.position.x = 8.5 - this.recoil;

        this.popScale = THREE.MathUtils.lerp(this.popScale, 1, Math.min(1, dt * 14));
        this.pivot.scale.setScalar(this.popScale);

        this.tankVis.wobblePhase += dt * 3.4;
        this.tankVis.antennaTip.position.x =
          -6.5 + (this.reducedMotion ? 0 : Math.sin(this.tankVis.wobblePhase) * 0.75);
      }

      this.renderer.render(this.scene, this.camera);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public stop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public dispose(): void {
    this.stop();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
