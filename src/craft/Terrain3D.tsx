import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Terrain } from './terrain';

/**
 * The terrain as a 3D block you can turn with a finger. The flat map,
 * contours and marks included, is laid over it as its surface.
 */
export default function Terrain3D({ t, texture, exaggerate = 2, label }: { t: Terrain; texture: HTMLCanvasElement; exaggerate?: number; label?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, w / h, 0.01, 50);

    const { n, span, min } = t;
    const geo = new THREE.PlaneGeometry(1, 1, n - 1, n - 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const zk = exaggerate / span;
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        pos.setZ(k, (t.h[k] - min) * zk + 0.02);
      }
    geo.computeVertexNormals();
    const tex = new THREE.CanvasTexture(texture);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.94, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    scene.add(mesh);

    // skirt: the sides and base of the block, in a soft earth colour
    const side = new THREE.MeshStandardMaterial({ color: 0xc9b79a, roughness: 1, side: THREE.DoubleSide });
    const extraGeos: THREE.BufferGeometry[] = [];
    const edge = (pts: [number, number][]) => {
      const g = new THREE.BufferGeometry();
      const v: number[] = [];
      for (let q = 1; q < pts.length; q++) {
        const [i0, j0] = pts[q - 1], [i1, j1] = pts[q];
        const x0 = i0 / (n - 1) - 0.5, z0 = j0 / (n - 1) - 0.5, x1 = i1 / (n - 1) - 0.5, z1 = j1 / (n - 1) - 0.5;
        const y0 = (t.h[j0 * n + i0] - min) * zk + 0.02, y1 = (t.h[j1 * n + i1] - min) * zk + 0.02;
        v.push(x0, y0, z0, x0, 0, z0, x1, 0, z1, x0, y0, z0, x1, 0, z1, x1, y1, z1);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      g.computeVertexNormals();
      extraGeos.push(g);
      scene.add(new THREE.Mesh(g, side));
    };
    const r = Array.from({ length: n }, (_, k) => k);
    edge(r.map((i) => [i, 0]));
    edge(r.map((i) => [i, n - 1]));
    edge(r.map((j) => [0, j]));
    edge(r.map((j) => [n - 1, j]));

    // subtle bottom cap so viewing low never reveals a hollow shell
    const baseGeo = new THREE.PlaneGeometry(1, 1);
    extraGeos.push(baseGeo);
    const baseMesh = new THREE.Mesh(baseGeo, side);
    baseMesh.rotation.x = Math.PI / 2;
    scene.add(baseMesh);

    scene.add(new THREE.HemisphereLight(0xfefcf8, 0xb9a98c, 1.65));
    const sun = new THREE.DirectionalLight(0xfff9f0, 1.85);
    sun.position.set(-1.1, 1.7, -0.9);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0xd9eaf5, 0.55);
    rim.position.set(1.2, 0.8, 1.1);
    scene.add(rim);

    camera.position.set(0.55, 0.75, 1.05);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.05, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 0.6;
    controls.maxDistance = 2.6;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    controls.autoRotateSpeed = 0.8;

    let raf = 0;
    let alive = true;
    let lost = false;
    let lastPos = camera.position.clone();
    let idleFrames = 0;

    const renderOnce = () => {
      if (!alive || lost) return;
      renderer.render(scene, camera);
    };
    const tick = () => {
      raf = 0;
      if (!alive || lost) return;
      controls.update();
      renderOnce();
      const moved = camera.position.distanceToSquared(lastPos) > 1e-9;
      lastPos.copy(camera.position);
      if (controls.autoRotate || moved) {
        idleFrames = 0;
        raf = requestAnimationFrame(tick);
      } else if (idleFrames++ < 6) {
        raf = requestAnimationFrame(tick);
      }
    };
    const wake = () => {
      idleFrames = 0;
      if (!raf && alive && !lost) raf = requestAnimationFrame(tick);
    };
    controls.addEventListener('start', () => {
      controls.autoRotate = false;
      wake();
    });
    controls.addEventListener('change', wake);

    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const onRestored = () => {
      lost = false;
      wake();
    };
    renderer.domElement.addEventListener('webglcontextlost', onLost);
    renderer.domElement.addEventListener('webglcontextrestored', onRestored);

    wake();
    const ro = new ResizeObserver(() => {
      const W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      renderer.setSize(W, H);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
      wake();
    });
    ro.observe(el);
    return () => {
      alive = false;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
      controls.dispose();
      geo.dispose();
      for (const g of extraGeos) g.dispose();
      mat.dispose();
      side.dispose();
      tex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === el) el.removeChild(renderer.domElement);
    };
  }, [t, texture, exaggerate]);
  return <div ref={host} className="terrain3d" role="img" aria-label={label ?? 'The land in 3D. Drag to turn it.'} />;
}
