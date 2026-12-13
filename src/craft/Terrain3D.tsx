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
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
    tex.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    scene.add(mesh);

    // skirt: the sides of the block, in a soft earth colour
    const side = new THREE.MeshStandardMaterial({ color: 0xc9b79a, roughness: 1 });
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
      const m = new THREE.Mesh(g, side);
      m.material.side = THREE.DoubleSide;
      scene.add(m);
    };
    const r = Array.from({ length: n }, (_, k) => k);
    edge(r.map((i) => [i, 0]));
    edge(r.map((i) => [i, n - 1]));
    edge(r.map((j) => [0, j]));
    edge(r.map((j) => [n - 1, j]));

    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a98c, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(-1, 1.6, -0.8);
    scene.add(sun);

    camera.position.set(0.55, 0.75, 1.05);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.05, 0);
    controls.enableDamping = true;
    controls.enablePan = false;
    controls.minDistance = 0.6;
    controls.maxDistance = 2.6;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.8;
    controls.addEventListener('start', () => (controls.autoRotate = false));

    let raf = 0;
    const tick = () => {
      controls.update();
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();
    const ro = new ResizeObserver(() => {
      const W = el.clientWidth, H = el.clientHeight;
      if (!W || !H) return;
      renderer.setSize(W, H);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      geo.dispose();
      mat.dispose();
      tex.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [t, texture, exaggerate]);
  return <div ref={host} className="terrain3d" role="img" aria-label={label ?? 'The land in 3D. Drag to turn it.'} />;
}
