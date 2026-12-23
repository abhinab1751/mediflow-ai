import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Calm sculptural 3D orb behind the brand mark on the split-screen Auth page.
 */
export function BrandOrbScene({ isDark = false }) {
  const containerRef = useRef(null);
  const themeRef = useRef(isDark);
  themeRef.current = isDark;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch {
      return;
    }

    const getSize = () => ({
      w: Math.max(container.clientWidth, 1),
      h: Math.max(container.clientHeight, 1),
    });
    const { w, h } = getSize();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.setClearColor(0x000000, 0);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, w / h, 0.1, 50);
    camera.position.z = 7.4;

    const group = new THREE.Group();
    scene.add(group);

    // Architectural geodesic knot
    const geo = new THREE.IcosahedronGeometry(2.15, 2);
    const mat = new THREE.MeshBasicMaterial({
      color: themeRef.current ? 0xf5f3f0 : 0x141413,
      wireframe: true,
      transparent: true,
      opacity: themeRef.current ? 0.1 : 0.065,
    });
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);

    // Fine outer halo ring
    const ringGeo = new THREE.TorusGeometry(2.9, 0.008, 12, 128);
    const ringMat = new THREE.MeshBasicMaterial({
      color: themeRef.current ? 0xe5e2dc : 0x262421,
      transparent: true,
      opacity: themeRef.current ? 0.16 : 0.09,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.set(1.2, 0.35, 0);
    group.add(ring);

    // Subtle vertex dots
    const dotMat = new THREE.PointsMaterial({
      color: themeRef.current ? 0xf5f3f0 : 0x141413,
      size: 0.055,
      transparent: true,
      opacity: themeRef.current ? 0.35 : 0.2,
    });
    const dots = new THREE.Points(geo, dotMat);
    group.add(dots);

    const target = { x: 0, y: 0 };
    const onMove = (e) => {
      target.x = (e.clientX / window.innerWidth - 0.5) * 0.65;
      target.y = (e.clientY / window.innerHeight - 0.5) * 0.5;
    };
    window.addEventListener('pointermove', onMove, { passive: true });

    const onResize = () => {
      const s = getSize();
      camera.aspect = s.w / s.h;
      camera.updateProjectionMatrix();
      renderer.setSize(s.w, s.h);
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      const dark = themeRef.current;

      mat.color.setHex(dark ? 0xf5f3f0 : 0x141413);
      mat.opacity = dark ? 0.11 : 0.065;
      ringMat.color.setHex(dark ? 0xe5e2dc : 0x262421);
      ringMat.opacity = dark ? 0.18 : 0.09;
      dotMat.color.setHex(dark ? 0xf5f3f0 : 0x141413);
      dotMat.opacity = dark ? 0.36 : 0.22;

      group.rotation.y += (target.x * 0.6 + t * 0.12 - group.rotation.y) * 0.05;
      group.rotation.x += (target.y * 0.5 + Math.sin(t * 0.3) * 0.12 - group.rotation.x) * 0.05;
      ring.rotation.z = t * 0.12;

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', onResize);
      geo.dispose();
      mat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      dotMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    />
  );
}
