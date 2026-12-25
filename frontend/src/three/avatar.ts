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
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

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

/** Rounded-rect path without relying on ctx.roundRect (Safari < 16 lacks it). */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class AgentAvatar {
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private root!: THREE.Group;
  private head!: THREE.Group;
  private faceCanvas!: HTMLCanvasElement;
  private faceCtx!: CanvasRenderingContext2D;
  private faceTexture!: THREE.CanvasTexture;
  private arc: THREE.Mesh | null = null;
  // 0..1 while the page is scrolling the widget past you, null when it owns nothing
  private scrub: number | null = null;
  private clock = new THREE.Clock();
  private raf = 0;

  private target: FaceFrame = neutralFrame();
  private current: FaceFrame = neutralFrame();
  private blinkUntil = 0;
  private nextBlink = 1.5;
  private pointer = { x: 0, y: 0 };
  private accent = '#9E6636';
  private disposed = false;

  private imported: THREE.Group | null = null;
  private morphs: Record<string, MorphRef[]> = {};
  private importedBaseScale = 1;

  constructor(private host: HTMLElement) {}

  static create(host: HTMLElement, accent = '#9E6636'): AgentAvatar {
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
    this.camera = new THREE.PerspectiveCamera(26, width / height, 0.1, 40);
    this.camera.position.set(0, 0.1, 3.6);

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
    const rim = new THREE.DirectionalLight(0xe4a15b, 2.4);
    rim.position.set(2.6, 1.2, -2.4);
    const fill = new THREE.DirectionalLight(0xb9b2a8, 1.15);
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
      color: 0x232838,
      metalness: 0.4,
      roughness: 0.55,
      envMapIntensity: 0.9,
    });

    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.95, 0.5, 12, 48), shell);
    shoulders.position.set(0, -1.55, 0);
    shoulders.scale.set(1.25, 0.85, 0.62);
    this.root.add(shoulders);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.5, 24), shell);
    neck.position.set(0, -0.92, 0);
    this.root.add(neck);

    // A voice arc, not a halo: it stays hidden until the agent actually talks.
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(1.02, 0.016, 8, 96, Math.PI * 0.9),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(this.accent),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      }),
    );
    arc.rotation.set(Math.PI / 2 - 0.2, 0, Math.PI * 0.55);
    arc.position.set(0, 0.05, -0.34);
    arc.name = 'arc';
    this.arc = arc;
    this.root.add(arc);
  }

  private buildHead() {
    this.head = new THREE.Group();
    this.root.add(this.head);

    // Rounded pill of matte hardware. The old build was a polished sphere with
    // a chrome band across the eyes: high-gloss metal read as a ball bearing and
    // the band hid the eyes at most viewing angles.
    const skull = new THREE.Mesh(
      new RoundedBoxGeometry(1.15, 1.35, 1.0, 6, 0.2),
      new THREE.MeshStandardMaterial({
        color: 0x2a2f3d,
        metalness: 0.35,
        roughness: 0.5,
        envMapIntensity: 1.05,
      }),
    );
    this.head.add(skull);

    // The face itself: vector-drawn onto a canvas so every viseme is exact.
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 540;
    this.faceCanvas.height = 640;
    this.faceCtx = this.faceCanvas.getContext('2d')!;
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.colorSpace = THREE.SRGBColorSpace;
    this.faceTexture.anisotropy = 4;

    // Additive: the visor is emissive, so the drawing only ever adds light and
    // nothing has to be painted "dark" to sit on a panel.
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 1.02),
      new THREE.MeshBasicMaterial({
        map: this.faceTexture,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    face.position.set(0, 0.02, 0.512);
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
      if (mesh.name === 'arc') {
        (mesh.material as THREE.MeshBasicMaterial).color.copy(color);
      }
    });
  }

  /**
   * Hand the camera to page scroll: 0 as the widget enters the viewport, 1 as it
   * leaves. It arcs past the subject - high and far, through the settled
   * framing, then low and slightly the other side - instead of pushing straight
   * in, which is what makes a scrubbed hero read as a flight rather than a zoom.
   * The subject stays centred because the camera looks at it.
   */
  setScrub(progress: number | null) {
    this.scrub = progress === null ? null : Math.min(1, Math.max(0, progress));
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
    // the pointer owns the sway, scroll owns the dolly; both are smoothed so a
    // hard flick reads as a camera move instead of a teleport
    const eased = this.scrub === null ? 0 : this.scrub * this.scrub * (3 - 2 * this.scrub);
    const arc3 = (a: number, b: number, c: number) =>
      this.scrub === null ? b : eased < 0.5 ? lerp(a, b, eased * 2) : lerp(b, c, (eased - 0.5) * 2);
    const dolly = 1 - Math.pow(0.0025, dt);
    this.camera.position.x = lerp(
      this.camera.position.x,
      arc3(-0.26, 0, 0.22) + this.pointer.x * 0.16,
      dolly,
    );
    this.camera.position.y = lerp(
      this.camera.position.y,
      arc3(0.42, 0.1, -0.14) - this.pointer.y * 0.06,
      dolly,
    );
    this.camera.position.z = lerp(this.camera.position.z, arc3(4.25, 3.6, 3.95), dolly);
    this.camera.lookAt(0, 0.04, 0);

    // the arc is the only standing "live" tell, and it only lights up on voice
    if (this.arc) {
      const material = this.arc.material as THREE.MeshBasicMaterial;
      const wanted = clamp((energy - 0.22) * 1.5) * 0.6;
      material.opacity = lerp(material.opacity, wanted, 1 - Math.pow(0.002, dt));
      this.arc.rotation.z += dt * (0.2 + energy * 0.9);
      const pulse = 1 + energy * 0.05 * Math.sin(t * 6);
      this.arc.scale.setScalar(pulse);
    }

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
  /**
   * Everything here is light on a dark screen: the visor plane is additive, so
   * shapes only ever add glow. That rules out the old dark-filled mouth and the
   * shadowBlur bloom (invisible under additive blending) and gives the face the
   * flat, deliberate look of a device display.
   */
  private drawFace(eyeBlink: number, t: number) {
    const ctx = this.faceCtx;
    const c = this.current;
    const W = this.faceCanvas.width;
    const H = this.faceCanvas.height;
    const TAU = Math.PI * 2;
    ctx.clearRect(0, 0, W, H);

    const accent = this.accent;
    const cx = W / 2;

    // ---- screen -----------------------------------------------------
    // There is no separate faceplate mesh: with additive blending a dark inset
    // cannot be painted over the shell, so the display is drawn here as a dim
    // wash with a hairline edge. One layer, nothing to clip against.
    const bx = W * 0.055;
    const by = H * 0.05;
    ctx.save();
    roundRect(ctx, bx, by, W - bx * 2, H - by * 2, W * 0.16);
    const screen = ctx.createLinearGradient(0, by, 0, H - by);
    screen.addColorStop(0, 'rgba(64,92,150,0.30)');
    screen.addColorStop(0.55, 'rgba(34,50,88,0.20)');
    screen.addColorStop(1, 'rgba(18,28,52,0.26)');
    ctx.fillStyle = screen;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(150,185,245,0.30)';
    ctx.stroke();
    // top sheen inside the bezel, so the panel reads as glass
    ctx.restore();
    ctx.save();
    roundRect(ctx, bx, by, W - bx * 2, H - by * 2, W * 0.16);
    ctx.clip();
    const sheen = ctx.createLinearGradient(0, by, 0, by + H * 0.26);
    sheen.addColorStop(0, 'rgba(190,215,255,0.16)');
    sheen.addColorStop(1, 'rgba(190,215,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(bx, by, W - bx * 2, H * 0.26);
    ctx.restore();

    const eyeY = H * 0.36;
    const eyeDX = W * 0.13;
    const mouthY = H * 0.72;
    const live = 0.88 + 0.12 * Math.sin(t * 1.6);

    // ---- eyes -------------------------------------------------------
    for (const side of [-1, 1]) {
      const x = cx + side * eyeDX;
      const open = clamp(1 - eyeBlink, 0.06, 1);
      const rx = W * 0.062;
      const ry = rx * (0.92 * open + 0.05);

      const halo = ctx.createRadialGradient(x, eyeY, 0, x, eyeY, rx * 2);
      halo.addColorStop(0, `rgba(196,220,255,${0.85 * live})`);
      halo.addColorStop(0.45, `rgba(150,190,255,${0.24 * live})`);
      halo.addColorStop(1, 'rgba(120,160,255,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, eyeY, rx * 2, 0, TAU);
      ctx.fill();

      const ix = x + c.gazeX * rx * 0.3;
      const iy = eyeY + c.gazeY * ry * 0.5;

      // iris ring: flattens into a slit as the eye blinks
      ctx.strokeStyle = accent;
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = Math.max(3, rx * 0.22);
      ctx.beginPath();
      ctx.ellipse(ix, iy, rx * 0.62, Math.max(ry * 0.62, rx * 0.05), 0, 0, TAU);
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.fillStyle = `rgba(236,244,255,${0.55 + 0.4 * open})`;
      ctx.beginPath();
      ctx.arc(ix, iy, rx * 0.2, 0, TAU);
      ctx.fill();

      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(ix - rx * 0.15, iy - ry * 0.18, rx * 0.07, 0, TAU);
      ctx.fill();
    }

    // ---- brows ------------------------------------------------------
    const browLift = c.browRaise * 15 + c.energy * 4;
    const angle = c.browAngle;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const x = cx + side * eyeDX;
      const y = eyeY - W * 0.062 - browLift;
      ctx.globalAlpha = 0.3 + c.browRaise * 0.3;
      ctx.beginPath();
      ctx.moveTo(x - W * 0.05, y + side * angle * 9);
      ctx.quadraticCurveTo(x, y - 8 - side * angle * 5, x + W * 0.05, y - side * angle * 9);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // ---- mouth ------------------------------------------------------
    const halfWidth = Math.max(W * 0.03, W * 0.05 + c.mouthWidth * W * 0.075 - c.mouthPucker * W * 0.045);
    const lift = 2 + c.jawOpen * H * 0.075;
    const curve = c.mouthCurve * H * 0.03;

    ctx.beginPath();
    ctx.moveTo(cx - halfWidth, mouthY - curve);
    ctx.quadraticCurveTo(cx, mouthY - lift - curve * 0.4, cx + halfWidth, mouthY - curve);
    ctx.quadraticCurveTo(cx, mouthY + lift + curve * 0.4, cx - halfWidth, mouthY - curve);
    ctx.closePath();

    const mouthFill = ctx.createLinearGradient(cx, mouthY - lift, cx, mouthY + lift);
    mouthFill.addColorStop(0, 'rgba(214,232,255,0.92)');
    mouthFill.addColorStop(1, accent);
    ctx.fillStyle = mouthFill;
    ctx.globalAlpha = 0.45 + 0.5 * clamp(c.jawOpen * 1.6 + c.energy * 0.4);
    ctx.fill();

    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.min(7, 2 + lift * 0.4);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.35 + 0.45 * clamp(c.jawOpen * 1.8);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
