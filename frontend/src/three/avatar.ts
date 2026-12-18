/**
 * WriteLoop's 3D agent body.
 *
 * Two modes, one control surface (`FaceFrame`):
 *
 *  1. **Built-in host** (default, zero assets, works offline): a procedurally
 *     modelled metal head lit with RoomEnvironment reflections, with the face
 *     drawn to a canvas texture every frame. Eyes, brows and mouth are vector
 *     drawn, so visemes, blinks, gaze and mood stay expressive without shipping
 *     a 5 MB GLB and without the uncanny valley of a procedural human face.
 *  2. **Your own avatar**: pass a rigged `.glb` URL (Ready Player Me / VRoid /
 *     three.ws exports). We find ARKit-style morph targets by name
 *     (`jawOpen`, `mouthClose`, `mouthSmileLeft`, `eyeBlinkLeft`, …) and drive
 *     those instead. Anything without blendshapes still gets head tracking,
 *     idle motion and gaze.
 *
 * The lip-sync numbers themselves come from lib/lipsync.ts, which only ever
 * emits a FaceFrame - so the renderer and the audio logic stay independent.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export interface FaceFrame {
  jawOpen: number;      // 0..1
  mouthWidth: number;   // 0..1 (smile-ish stretch, not happiness)
  mouthPucker: number;  // 0..1 (O/U)
  mouthCurve: number;   // -1 frown .. 1 smile
  browRaise: number;    // 0..1
  browAngle: number;    // -1 angry .. 1 worried
  eyeBlink: number;     // 0 open .. 1 shut
  gazeX: number;        // -1..1
  gazeY: number;        // -1..1
  headYaw: number;      // radians
  headPitch: number;    // radians
  headRoll: number;     // radians
  energy: number;       // 0 idle .. 1 talking hard
}

export const neutralFrame = (): FaceFrame => ({
  jawOpen: 0.04,
  mouthWidth: 0.45,
  mouthPucker: 0.05,
  mouthCurve: 0.12,
  browRaise: 0.15,
  browAngle: 0,
  eyeBlink: 0,
  gazeX: 0,
  gazeY: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  energy: 0.15,
});

export type Mood = 'neutral' | 'happy' | 'thinking' | 'explaining' | 'listening' | 'sorry';

const MOODS: Record<Mood, Partial<FaceFrame>> = {
  neutral: {},
  happy: { mouthCurve: 0.55, browRaise: 0.3, eyeBlink: 0 },
  thinking: { mouthCurve: 0.05, browRaise: 0.1, browAngle: 0.35, gazeY: -0.35, headRoll: 0.06 },
  explaining: { mouthCurve: 0.2, browRaise: 0.45, energy: 0.8 },
  listening: { mouthCurve: 0.18, browRaise: 0.2, jawOpen: 0.02, energy: 0.3 },
  sorry: { mouthCurve: -0.3, browRaise: 0.5, browAngle: 0.6, energy: 0.3 },
};

// ARKit / common viseme morph names we look for inside an imported GLB.
const MORPH_LOOKUP: Record<string, string[]> = {
  jawOpen: ['jawOpen'],
  mouthClose: ['mouthClose', 'mouthShut'],
  mouthWidth: ['mouthStretchLeft', 'mouthStretchRight', 'mouthPressLeft', 'mouthPressRight'],
  mouthPucker: ['mouthPucker', 'mouthFunnel'],
  mouthSmile: ['mouthSmileLeft', 'mouthSmileRight'],
  mouthFrown: ['mouthFrownLeft', 'mouthFrownRight'],
  browRaise: ['browOuterUpLeft', 'browOuterUpRight', 'browInnerUp'],
  browAngle: ['browDownLeft', 'browDownRight'],
  eyeBlink: ['eyeBlinkLeft', 'eyeBlinkRight'],
};

interface MorphRef { mesh: THREE.Mesh; index: number }

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

export class AgentAvatar {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private root!: THREE.Group;
  private head!: THREE.Group;
  private faceCanvas!: HTMLCanvasElement;
  private faceCtx!: CanvasRenderingContext2D;
  private faceTexture!: THREE.CanvasTexture;
  private clock = new THREE.Clock();
  private raf = 0;

  private target: FaceFrame = neutralFrame();
  private current: FaceFrame = neutralFrame();
  private blinkUntil = 0;
  private nextBlink = 1.5;
  private pointer = { x: 0, y: 0 };
  private accent = '#3563ff';
  private disposed = false;

  private imported: THREE.Group | null = null;
  private morphs: Record<string, MorphRef[]> = {};
  private importedBaseScale = 1;

  constructor(private host: HTMLElement) {}

  static create(host: HTMLElement, accent = '#3563ff'): AgentAvatar {
    const avatar = new AgentAvatar(host);
    avatar.init(accent);
    return avatar;
  }

  /* ------------------------------------------------------------------ setup */
  private init(accent: string) {
    this.accent = accent;
    const width = this.host.clientWidth || 480;
    const height = this.host.clientHeight || 480;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 40);
    this.camera.position.set(0, 0.06, 3.15);

    // Image-based lighting is what makes the procedural metal read as "studio".
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.05).texture;
      pmrem.dispose();
    } catch {
      /* env maps are a nice-to-have; lights below carry the look */
    }

    const key = new THREE.DirectionalLight(0xbfd4ff, 2.4);
    key.position.set(-2.2, 2.6, 2.4);
    const rim = new THREE.DirectionalLight(0x8b5cf6, 2.8);
    rim.position.set(2.6, 1.2, -2.4);
    const fill = new THREE.DirectionalLight(0x22d3ee, 1.1);
    fill.position.set(1.6, -1.4, 2.2);
    this.scene.add(key, rim, fill, new THREE.AmbientLight(0x1a1f33, 1.1));

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.buildBody();
    this.buildHead();

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    this.loop();
  }

  private buildBody() {
    const shell = new THREE.MeshStandardMaterial({
      color: 0x14161f,
      metalness: 0.92,
      roughness: 0.28,
      envMapIntensity: 1.15,
    });

    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 0.5, 12, 48), shell);
    shoulders.position.set(0, -1.55, 0);
    shoulders.scale.set(1.25, 0.85, 0.62);
    this.root.add(shoulders);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 24), shell);
    neck.position.set(0, -0.92, 0);
    this.root.add(neck);

    // Halo ring behind the head - reads as "agent is live".
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.012, 8, 96),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(this.accent), transparent: true, opacity: 0.45 }),
    );
    halo.position.set(0, 0.05, -0.6);
    halo.name = 'halo';
    this.root.add(halo);
  }

  private buildHead() {
    this.head = new THREE.Group();
    this.root.add(this.head);

    const skull = new THREE.Mesh(
      new THREE.SphereGeometry(0.78, 64, 64),
      new THREE.MeshStandardMaterial({ color: 0x1b1e2b, metalness: 0.95, roughness: 0.22, envMapIntensity: 1.4 }),
    );
    skull.scale.set(0.92, 1.06, 0.9);
    this.head.add(skull);

    // Chrome brow band + cheek lights give the built-in host a designed face
    // rather than a ball with two dots.
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.62, 0.035, 12, 64, Math.PI * 1.15),
      new THREE.MeshStandardMaterial({ color: 0x2b3350, metalness: 1, roughness: 0.16, envMapIntensity: 1.6 }),
    );
    band.rotation.set(-Math.PI / 2 + 0.32, 0, Math.PI * 0.42);
    band.position.set(0, 0.26, 0.16);
    this.head.add(band);

    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.3, 0.02),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(this.accent), transparent: true, opacity: 0.55 }),
      );
      strip.position.set(side * 0.62, -0.06, 0.28);
      strip.rotation.z = side * 0.22;
      strip.name = 'accent';
      this.head.add(strip);
    }

    // The face itself: vector-drawn onto a canvas so every viseme is exact.
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 640;
    this.faceCanvas.height = 560;
    this.faceCtx = this.faceCanvas.getContext('2d')!;
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.colorSpace = THREE.SRGBColorSpace;
    this.faceTexture.anisotropy = 4;

    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(1.24, 1.08),
      new THREE.MeshBasicMaterial({ map: this.faceTexture, transparent: true, depthWrite: false }),
    );
    face.position.set(0, 0.01, 0.68);
    face.name = 'face';
    this.head.add(face);
  }

  /* ------------------------------------------------------------------ public */
  setAccent(hex: string) {
    this.accent = hex;
    const color = new THREE.Color(hex);
    this.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.material) return;
      if (mesh.name === 'halo' || mesh.name === 'accent') {
        (mesh.material as THREE.MeshBasicMaterial).color.copy(color);
      }
    });
  }

  drive(frame: Partial<FaceFrame>) {
    Object.assign(this.target, frame);
  }

  setMood(mood: Mood) {
    this.drive(MOODS[mood] || {});
  }

  get usingImportedAvatar(): boolean {
    return !!this.imported;
  }

  /** Load a rigged GLB and map its ARKit blendshapes onto FaceFrame. */
  async loadAvatar(url: string): Promise<{ ok: boolean; morphs: number; detail?: string }> {
    try {
      const gltf = await new GLTFLoader().loadAsync(url);
      const model = gltf.scene;
      const morphs: Record<string, MorphRef[]> = {};
      let found = 0;

      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || !mesh.morphTargetDictionary) return;
        mesh.frustumCulled = false;
        for (const [groupName, names] of Object.entries(MORPH_LOOKUP)) {
          for (const name of names) {
            const index = mesh.morphTargetDictionary[name];
            if (index === undefined) continue;
            (morphs[groupName] ||= []).push({ mesh, index });
            found += 1;
          }
        }
      });

      // normalise size to roughly the built-in head volume
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      this.importedBaseScale = 1.9 / maxDim;
      model.scale.setScalar(this.importedBaseScale);
      const center = box.getCenter(new THREE.Vector3());
      model.position.sub(center.multiplyScalar(this.importedBaseScale));

      if (this.imported) this.head.remove(this.imported);
      this.head.add(model);
      this.imported = model;
      this.morphs = morphs;

      const facePlane = this.head.getObjectByName('face');
      if (facePlane) facePlane.visible = found > 0 ? false : true;

      return {
        ok: true,
        morphs: found,
        detail: found
          ? undefined
          : 'That GLB has no ARKit blendshapes - the head still turns and tracks, but the mouth will not lip-sync.',
      };
    } catch (err) {
      return { ok: false, morphs: 0, detail: `Could not load that avatar: ${(err as Error).message}` };
    }
  }

  useBuiltinAvatar() {
    if (this.imported) {
      this.head.remove(this.imported);
      this.imported = null;
      this.morphs = {};
    }
    const facePlane = this.head.getObjectByName('face');
    if (facePlane) facePlane.visible = true;
  }

  resize() {
    if (!this.renderer) return;
    const width = this.host.clientWidth || 480;
    const height = this.host.clientHeight || 480;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this.onPointerMove);
    this.scene?.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    });
    this.faceTexture?.dispose();
    this.renderer?.dispose();
    if (this.renderer?.domElement?.parentElement === this.host) {
      this.host.removeChild(this.renderer.domElement);
    }
  }

  /* ------------------------------------------------------------------ loop */
  private onPointerMove = (event: PointerEvent) => {
    const rect = this.host.getBoundingClientRect();
    this.pointer.x = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
    this.pointer.y = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
  };

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;

    // smooth toward the driver's request (speech frames arrive in bursts)
    const s = 1 - Math.pow(0.0005, dt);
    (Object.keys(this.target) as (keyof FaceFrame)[]).forEach((key) => {
      this.current[key] = lerp(this.current[key], this.target[key], key === 'energy' ? s * 0.6 : s);
    });

    // autonomous blink - blinks are the single biggest "it's alive" tell
    if (t > this.nextBlink) {
      this.blinkUntil = t + 0.12;
      this.nextBlink = t + 2.2 + Math.random() * 3.8;
    }
    const blinking = t < this.blinkUntil ? 1 : 0;
    const eyeBlink = Math.max(blinking, this.current.eyeBlink);

    const energy = this.current.energy;
    const breath = Math.sin(t * 1.15) * 0.012 * (1 + energy);
    const sway = Math.sin(t * 0.42) * 0.05 * (0.5 + energy);
    const nod = Math.sin(t * 2.2) * 0.02 * energy;

    this.root.position.y = breath;
    this.head.rotation.y = this.current.headYaw + sway * 0.4 + this.pointer.x * 0.28;
    this.head.rotation.x = this.current.headPitch + nod - this.pointer.y * 0.16;
    this.head.rotation.z = this.current.headRoll + sway * 0.18;
    this.camera.position.x = this.pointer.x * 0.16;

    if (this.imported) {
      this.applyMorphs(eyeBlink);
    } else {
      this.drawFace(eyeBlink, t);
    }

    this.renderer.render(this.scene, this.camera);
  };

  private applyMorphs(eyeBlink: number) {
    const c = this.current;
    const set = (group: string, value: number) => {
      for (const ref of this.morphs[group] || []) {
        const influences = ref.mesh.morphTargetInfluences;
        if (influences && influences.length > ref.index) influences[ref.index] = clamp(value);
      }
    };
    const closed = clamp(1 - c.jawOpen * 1.6);
    set('jawOpen', c.jawOpen);
    set('mouthClose', closed * 0.55);
    set('mouthWidth', c.mouthWidth * (1 - c.mouthPucker));
    set('mouthPucker', c.mouthPucker);
    set('mouthSmile', Math.max(0, c.mouthCurve));
    set('mouthFrown', Math.max(0, -c.mouthCurve));
    set('browRaise', c.browRaise);
    set('browAngle', Math.max(0, -c.browAngle));
    set('eyeBlink', eyeBlink);
  }

  /* ------------------------------------------------------- built-in face 2D */
  private drawFace(eyeBlink: number, t: number) {
    const ctx = this.faceCtx;
    const c = this.current;
    const W = this.faceCanvas.width;
    const H = this.faceCanvas.height;
    ctx.clearRect(0, 0, W, H);

    const accent = this.accent;
    const cx = W / 2;
    const eyeY = H * 0.40;
    const eyeDX = W * 0.155;
    const mouthY = H * 0.70;

    // ---- eyes -------------------------------------------------------
    for (const side of [-1, 1]) {
      const x = cx + side * eyeDX;
      const open = clamp(1 - eyeBlink, 0.04, 1);
      const rx = W * 0.085;
      const ry = W * 0.085 * (0.86 * open + 0.06);

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(x, eyeY, rx, ry, 0, 0, Math.PI * 2);
      ctx.clip();

      const glow = ctx.createRadialGradient(x, eyeY, 0, x, eyeY, rx * 1.6);
      glow.addColorStop(0, 'rgba(230,242,255,0.98)');
      glow.addColorStop(0.55, 'rgba(140,190,255,0.85)');
      glow.addColorStop(1, 'rgba(20,26,45,0.95)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - rx * 2, eyeY - ry * 2, rx * 4, ry * 4);

      // iris follows gaze
      const ix = x + c.gazeX * rx * 0.32;
      const iy = eyeY + c.gazeY * ry * 0.45;
      ctx.beginPath();
      ctx.arc(ix, iy, rx * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(ix, iy, rx * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = '#05060c';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(ix - rx * 0.18, iy - rx * 0.2, rx * 0.1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
      ctx.restore();

      // eyelid line keeps blink readable
      ctx.beginPath();
      ctx.moveTo(x - rx, eyeY - ry * (1 - eyeBlink * 0.2));
      ctx.lineTo(x + rx, eyeY - ry * (1 - eyeBlink * 0.2));
      ctx.strokeStyle = 'rgba(10,12,22,0.85)';
      ctx.lineWidth = 5 * eyeBlink + 1.5;
      ctx.stroke();
    }

    // ---- brows ------------------------------------------------------
    const browLift = c.browRaise * 16 + c.energy * 4;
    const angle = c.browAngle;
    for (const side of [-1, 1]) {
      const x = cx + side * eyeDX;
      const y = eyeY - W * 0.075 - browLift;
      ctx.beginPath();
      ctx.moveTo(x - W * 0.06, y + side * angle * 10);
      ctx.quadraticCurveTo(x, y - 10 - side * angle * 6, x + W * 0.06, y - side * angle * 10);
      ctx.strokeStyle = 'rgba(150,175,225,0.55)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // ---- mouth ------------------------------------------------------
    const widthHalf = (W * 0.055) + c.mouthWidth * W * 0.075 - c.mouthPucker * W * 0.05;
    const openness = 2 + c.jawOpen * H * 0.085;
    const curve = c.mouthCurve * H * 0.035;
    const pucker = c.mouthPucker;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - widthHalf, mouthY - curve);
    ctx.quadraticCurveTo(cx, mouthY - openness * 0.55 - curve, cx + widthHalf, mouthY - curve);
    ctx.quadraticCurveTo(cx, mouthY + openness + curve, cx - widthHalf, mouthY - curve);
    ctx.closePath();

    const mouthFill = ctx.createLinearGradient(cx, mouthY - openness, cx, mouthY + openness);
    mouthFill.addColorStop(0, 'rgba(8,10,18,0.95)');
    mouthFill.addColorStop(1, pucker > 0.5 ? accent : 'rgba(30,40,70,0.95)');
    ctx.fillStyle = mouthFill;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12 + c.energy * 26;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(190,215,255,0.6)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // tongue hint for L/T/D
    if (c.jawOpen > 0.35 && c.mouthWidth > 0.55) {
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + openness * 0.45, widthHalf * 0.42, openness * 0.28, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(214,96,120,0.55)';
      ctx.fill();
    }
    ctx.restore();

    // ---- voice level bar under the chin -----------------------------
    if (c.energy > 0.2) {
      const barW = widthHalf * 2.2;
      ctx.beginPath();
      ctx.moveTo(cx - barW / 2, mouthY + H * 0.085);
      ctx.lineTo(cx + barW / 2, mouthY + H * 0.085);
      ctx.strokeStyle = `rgba(180,210,255,${0.1 + c.energy * 0.35})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // subtle idle shimmer so a paused agent never looks frozen
    const shimmer = 0.03 + 0.02 * Math.sin(t * 1.7);
    ctx.beginPath();
    ctx.arc(cx, eyeY - H * 0.02, W * 0.36, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(120,160,255,${shimmer})`;
    ctx.lineWidth = 1;
    ctx.stroke();

    this.faceTexture.needsUpdate = true;
  }
}
