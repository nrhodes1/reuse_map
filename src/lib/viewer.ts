import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { LoadedModel } from './ifc';

export interface StyleSpec {
  /** Colour for elements that are reused, by expressID. */
  colorOf: (id: number) => string | null;
  /** Elements that stay in full colour; others are faded. null = all. */
  focus: Set<number> | null;
  ghost: boolean;
  hidden: Set<number>;
}

interface Item {
  id: number;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
}

const WHITE = new THREE.Color('#ffffff');

export class Viewer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(35, 1, 0.1, 5000);
  controls: OrbitControls;
  items = new Map<number, Item>();
  root = new THREE.Group();
  box = new THREE.Box3();
  cut: THREE.Plane | null = null;
  onPick?: (id: number | null) => void;
  onHover?: (id: number | null) => void;
  private ro: ResizeObserver;
  private raf = 0;
  private dirty = true;
  private ray = new THREE.Raycaster();
  private down = { x: 0, y: 0 };
  private hovered: number | null = null;
  private colorOf: StyleSpec['colorOf'] = () => null;

  private el: HTMLElement;

  constructor(el: HTMLElement) {
    this.el = el;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0xffffff, 1);
    this.renderer.localClippingEnabled = true;
    el.appendChild(this.renderer.domElement);
    this.scene.add(this.root);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d8d8, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(0.6, 1, 0.4);
    this.scene.add(sun);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.addEventListener('change', () => (this.dirty = true));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(el);
    const c = this.renderer.domElement;
    c.addEventListener('pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY }));
    c.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
      this.onPick?.(this.pick(e));
    });
    c.addEventListener('pointermove', (e) => {
      if (e.buttons) return;
      const id = this.pick(e);
      if (id !== this.hovered) {
        this.hovered = id;
        c.style.cursor = id != null && this.colorOf(id) ? 'pointer' : '';
        this.onHover?.(id);
      }
    });
    this.resize();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.controls.update();
      if (this.dirty) {
        this.renderer.render(this.scene, this.camera);
        this.dirty = false;
      }
    };
    loop();
  }

  load(model: LoadedModel) {
    this.clear();
    for (const { id, geometry } of model.meshes) {
      const mesh = new THREE.Mesh(
        geometry,
        new THREE.MeshLambertMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
      );
      mesh.userData.id = id;
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geometry, 25),
        new THREE.LineBasicMaterial({ color: 0x111111 }),
      );
      this.root.add(mesh, edges);
      this.items.set(id, { id, mesh, edges });
    }
    this.box.setFromObject(this.root);
    this.fit();
  }

  clear() {
    for (const it of this.items.values()) {
      it.mesh.geometry.dispose();
      (it.mesh.material as THREE.Material).dispose();
      it.edges.geometry.dispose();
      (it.edges.material as THREE.Material).dispose();
    }
    this.root.clear();
    this.items.clear();
    this.dirty = true;
  }

  setStyle(s: StyleSpec) {
    this.colorOf = s.colorOf;
    const planes = this.cut ? [this.cut] : [];
    for (const it of this.items.values()) {
      const hex = s.colorOf(it.id);
      const hidden = s.hidden.has(it.id);
      const inFocus = !s.focus || s.focus.has(it.id);
      const mm = it.mesh.material as THREE.MeshLambertMaterial;
      const em = it.edges.material as THREE.LineBasicMaterial;
      it.mesh.visible = it.edges.visible = !hidden;
      mm.clippingPlanes = em.clippingPlanes = planes;
      const xray = s.ghost || !!s.focus;
      if (hex && inFocus) {
        // drawn after the ghosts so reused parts read through ghosted walls
        mm.color.set(hex);
        mm.transparent = xray;
        mm.opacity = 1;
        mm.depthWrite = true;
        em.color.set(0x111111);
        em.opacity = 1;
        em.transparent = xray;
        it.mesh.renderOrder = xray ? 3 : 0;
        it.edges.renderOrder = xray ? 4 : 0;
      } else if (hex) {
        // reused but not focused: pale tint
        mm.color.set(hex).lerp(WHITE, 0.7);
        mm.transparent = true;
        mm.opacity = 0.6;
        mm.depthWrite = false;
        em.color.set(0xb5b5b5);
        em.transparent = true;
        em.opacity = 0.8;
        it.mesh.renderOrder = 1;
        it.edges.renderOrder = 1;
      } else if (xray) {
        mm.color.set(0xf4f4f4);
        mm.transparent = true;
        mm.opacity = 0.18;
        mm.depthWrite = false;
        em.color.set(0xc4c4c4);
        em.transparent = true;
        em.opacity = 0.7;
        it.mesh.renderOrder = 2;
        it.edges.renderOrder = 2;
      } else {
        mm.color.set(0xffffff);
        mm.transparent = false;
        mm.opacity = 1;
        mm.depthWrite = true;
        em.color.set(0x111111);
        em.transparent = false;
        em.opacity = 1;
        it.mesh.renderOrder = 0;
        it.edges.renderOrder = 0;
      }
      mm.needsUpdate = true;
      em.needsUpdate = true;
    }
    this.dirty = true;
  }

  /** Horizontal section at height t (0..1 of model height); null = off. */
  setCut(t: number | null) {
    if (t == null) this.cut = null;
    else {
      const y = this.box.min.y + (this.box.max.y - this.box.min.y) * t;
      this.cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), y);
    }
    for (const it of this.items.values()) {
      (it.mesh.material as THREE.Material).clippingPlanes = this.cut ? [this.cut] : [];
      (it.edges.material as THREE.Material).clippingPlanes = this.cut ? [this.cut] : [];
    }
    this.dirty = true;
  }

  pick(e: { clientX: number; clientY: number }): number | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const meshes = [...this.items.values()].filter((i) => i.mesh.visible).map((i) => i.mesh);
    let hits = this.ray.intersectObjects(meshes, false);
    if (this.cut) hits = hits.filter((h) => this.cut!.distanceToPoint(h.point) >= -1e-3);
    if (!hits.length) return null;
    // ghosted elements are see-through: click past them to the first reused one
    const solid = hits.find((h) => !(h.object as THREE.Mesh<any, THREE.Material>).material.transparent);
    const reused = hits.find((h) => this.colorOf(h.object.userData.id));
    if (reused && (!solid || reused.distance <= solid.distance)) return reused.object.userData.id;
    return (solid ?? hits[0]).object.userData.id;
  }

  fit(ids?: number[], animate = false) {
    const box = new THREE.Box3();
    if (ids?.length) ids.forEach((id) => this.items.get(id) && box.expandByObject(this.items.get(id)!.mesh));
    else box.copy(this.box);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 0.5);
    const fov = (this.camera.fov * Math.PI) / 180;
    const aspect = Math.max(this.camera.aspect, 0.6);
    const dist = (radius / Math.sin(fov / 2)) * (aspect < 1 ? 1.2 / aspect : 1) * 0.95;
    const dir = ids?.length
      ? this.camera.position.clone().sub(this.controls.target).normalize()
      : new THREE.Vector3(-0.75, 0.55, 1).normalize();
    const to = center.clone().add(dir.multiplyScalar(dist));
    if (!animate) {
      this.camera.position.copy(to);
      this.controls.target.copy(center);
    } else {
      const fromP = this.camera.position.clone();
      const fromT = this.controls.target.clone();
      const t0 = performance.now();
      const step = () => {
        const k = Math.min(1, (performance.now() - t0) / 450);
        const e = 1 - (1 - k) ** 3;
        this.camera.position.lerpVectors(fromP, to, e);
        this.controls.target.lerpVectors(fromT, center, e);
        this.dirty = true;
        if (k < 1) requestAnimationFrame(step);
      };
      step();
    }
    this.camera.near = Math.max(dist / 500, 0.05);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  resize() {
    const w = this.el.clientWidth || 1;
    const h = this.el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  snapshot(width = 1600, height = 1000): string {
    const prev = this.renderer.getSize(new THREE.Vector2());
    const aspect = this.camera.aspect;
    const ratio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(prev.x, prev.y, false);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    return url;
  }

  /** Render a framed image of some elements, then restore the camera. */
  snapshotOf(ids: number[], width = 1200, height = 900) {
    const p = this.camera.position.clone();
    const t = this.controls.target.clone();
    this.fit(ids);
    const url = this.snapshot(width, height);
    this.camera.position.copy(p);
    this.controls.target.copy(t);
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    return url;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.clear();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
