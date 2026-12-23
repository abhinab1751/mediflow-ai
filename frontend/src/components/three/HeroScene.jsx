import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Minimal, calm WebGL backdrop for the hero section.
 * Features a softly sculpted wireframe lattice, two slender orbital rings,
 * and floating ambient particles that respond subtly to pointer movement
 * and switch palette cleanly between Light and Dark mode.
 */
export function HeroScene({ isDark = false }) {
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
      return; // Graceful fallback if WebGL is unavailable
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
    const camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    camera.position.set(0, 0, 9.2);

    const group = new THREE.Group();
    group.position.set(0, 0.35, -1.2);
    scene.add(group);

    // 1. Subtle breathing organic wireframe sphere
    const sphereGeo = new THREE.IcosahedronGeometry(2.85, 4);
    const basePositions = sphereGeo.attributes.position.array.slice();
    const sphereMat = new THREE.MeshBasicMaterial({
      color: themeRef.current ? 0xe8e4dd : 0x262421,
      wireframe: true,
      transparent: true,
      opacity: themeRef.current ? 0.08 : 0.055,
    });
    const sphere = new THREE.Mesh(sphereGeo, sphereMat);
    group.add(sphere);

    // 2. Soft inner glow core (minimal monochrome)
    const coreGeo = new THREE.SphereGeometry(1.75, 40, 40);
    const coreMat = new THREE.MeshBasicMaterial({
      color: themeRef.current ? 0x2c2a26 : 0xefe7e1,
      transparent: true,
      opacity: themeRef.current ? 0.28 : 0.35,
    });
    const core = new THREE.Mesh(coreGeo, coreMat);
    group.add(core);

    // 3. Slender orbital rings
    const ringGeo1 = new THREE.TorusGeometry(3.85, 0.008, 12, 160);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: themeRef.current ? 0xf5f3f0 : 0x141413,
      transparent: true,
      opacity: themeRef.current ? 0.14 : 0.09,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.set(1.15, 0.28, 0.1);
    group.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(4.55, 0.007, 12, 160);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: themeRef.current ? 0xc2bdb5 : 0x6b6560,
      transparent: true,
      opacity: themeRef.current ? 0.11 : 0.075,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.set(1.38, -0.45, -0.25);
    group.add(ring2);

    // 4. Delicate ambient particle constellation
    const particleCount = 190;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const r = 3.2 + Math.random() * 4.4;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta) * 0.72;
      pPositions[i * 3 + 2] = r * Math.cos(phi) * 0.85;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: themeRef.current ? 0xf5f3f0 : 0x262421,
      size: 0.042,
      transparent: true,
      opacity: themeRef.current ? 0.34 : 0.22,
      sizeAttenuation: true,
    });
    const particles = new THREE.Points(pGeo, pMat);
    group.add(particles);

    // Subtle pointer parallax
    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };
    const onPointerMove = (e) => {
      target.x = (e.clientX / window.innerWidth - 0.5) * 0.7;
      target.y = (e.clientY / window.innerHeight - 0.5) * 0.45;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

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

      // Update palette seamlessly when theme toggles
      const dark = themeRef.current;
      sphereMat.color.setHex(dark ? 0xe8e4dd : 0x262421);
      sphereMat.opacity = dark ? 0.095 : 0.055;
      coreMat.color.setHex(dark ? 0x262421 : 0xf1e8e2);
      coreMat.opacity = dark ? 0.34 : 0.38;
      ringMat1.color.setHex(dark ? 0xf5f3f0 : 0x141413);
      ringMat1.opacity = dark ? 0.16 : 0.1;
      ringMat2.color.setHex(dark ? 0xc2bdb5 : 0x6b6560);
      ringMat2.opacity = dark ? 0.12 : 0.075;
      pMat.color.setHex(dark ? 0xf5f3f0 : 0x262421);
      pMat.opacity = dark ? 0.38 : 0.24;

      // Gentle organic breathing deformation on sphere vertices
      const pos = sphereGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const ix = i * 3;
        const bx = basePositions[ix];
        const by = basePositions[ix + 1];
        const bz = basePositions[ix + 2];
        const wave =
          Math.sin(bx * 0.9 + t * 0.7) * 0.05 +
          Math.cos(by * 0.8 + t * 0.55) * 0.045;
        const scale = 1 + wave * 0.45;
        pos.array[ix] = bx * scale;
        pos.array[ix + 1] = by * scale;
        pos.array[ix + 2] = bz * scale;
      }
      pos.needsUpdate = true;

      current.x += (target.x - current.x) * 0.04;
      current.y += (target.y - current.y) * 0.04;

      sphere.rotation.y = t * 0.08 + current.x * 0.55;
      sphere.rotation.x = t * 0.045 + current.y * 0.4;

      ring1.rotation.z = t * 0.09;
      ring2.rotation.z = -t * 0.065;
      ring1.rotation.x = 1.15 + current.y * 0.25;
      ring2.rotation.y = -0.45 + current.x * 0.35;

      particles.rotation.y = -t * 0.035 + current.x * 0.25;
      particles.rotation.x = current.y * 0.2;

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      sphereGeo.dispose();
      sphereMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      pGeo.dispose();
      pMat.dispose();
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
