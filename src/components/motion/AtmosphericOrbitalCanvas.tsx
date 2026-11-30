// ====================================================================
// MAUSAM - AtmosphericOrbitalCanvas (Selective Three.js Accent)
// Inspired by portfolio HeroOrbitalSculpture, reimagined as a subtle
// meteorological barometric orbital ring in muted gold & slate.
// Safeguards:
// - Intended for React.lazy() mounting on high-capability desktop ONLY.
// - Controlled pixel ratio (<= 1.5), low vertex/particle count (<100).
// - Pauses automatically when offscreen (IntersectionObserver) or tab hidden.
// - Full geometry/material/renderer disposal on unmount.
// - Graceful WebGL context-loss & unavailable fallback to static SVG.
// ====================================================================

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

interface AtmosphericOrbitalCanvasProps {
  className?: string;
}

const StaticOrbitalSvgFallback: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    viewBox="0 0 180 180"
    aria-hidden="true"
    className={`w-full h-full pointer-events-none opacity-40 ${className}`}
  >
    <circle cx="90" cy="90" r="64" fill="none" stroke="#C5A46D" strokeWidth="0.9" strokeDasharray="3 5" />
    <ellipse cx="90" cy="90" rx="74" ry="28" fill="none" stroke="#E6B96B" strokeWidth="0.8" transform="rotate(-24 90 90)" />
    <ellipse cx="90" cy="90" rx="54" ry="20" fill="none" stroke="#9DB0BC" strokeWidth="0.7" transform="rotate(28 90 90)" />
    <circle cx="90" cy="90" r="3" fill="#E6B96B" />
  </svg>
);

export const AtmosphericOrbitalCanvas: React.FC<AtmosphericOrbitalCanvasProps> = ({
  className = '',
}) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || typeof window === 'undefined') return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = host.clientWidth || 160;
    const height = host.clientHeight || 160;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.z = 5.4;

    const group = new THREE.Group();
    scene.add(group);

    // Primary champagne-gold barometric ring
    const ringGeo1 = new THREE.TorusGeometry(1.55, 0.014, 12, 72);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: 0xe6b96b,
      transparent: true,
      opacity: 0.55,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.36;
    ring1.rotation.y = Math.PI * 0.12;
    group.add(ring1);

    // Secondary slate atmospheric meridian ring
    const ringGeo2 = new THREE.TorusGeometry(1.18, 0.011, 10, 60);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: 0x9db0bc,
      transparent: true,
      opacity: 0.42,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.x = -Math.PI * 0.28;
    ring2.rotation.y = Math.PI * 0.34;
    group.add(ring2);

    // Subtle 72-point atmospheric dust shell
    const particleCount = 72;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / particleCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const r = 1.4 + (i % 3) * 0.14;
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    const ptsGeo = new THREE.BufferGeometry();
    ptsGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const ptsMat = new THREE.PointsMaterial({
      color: 0xc5a46d,
      size: 0.045,
      transparent: true,
      opacity: 0.58,
    });
    const points = new THREE.Points(ptsGeo, ptsMat);
    group.add(points);

    let isVisible = true;
    let isContextLost = false;
    let rafId = 0;
    let lastFrameTime = 0;

    const animate = (now: number) => {
      if (!isVisible || document.hidden || isContextLost || !renderer) {
        rafId = 0;
        return;
      }
      // Cap subtle ambient rotation to ~30fps
      if (now - lastFrameTime >= 32) {
        lastFrameTime = now;
        ring1.rotation.z += 0.0055;
        ring2.rotation.z -= 0.0042;
        points.rotation.y += 0.0028;
        renderer.render(scene, camera);
      }
      rafId = window.requestAnimationFrame(animate);
    };

    const startLoop = () => {
      if (!rafId && isVisible && !document.hidden && !isContextLost) {
        rafId = window.requestAnimationFrame(animate);
      }
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isVisible = Boolean(entries[0]?.isIntersecting);
              if (isVisible) {
                startLoop();
              } else if (rafId) {
                window.cancelAnimationFrame(rafId);
                rafId = 0;
              }
            },
            { rootMargin: '40px' }
          )
        : null;
    observer?.observe(host);

    const onVisibility = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        startLoop();
      }
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      isContextLost = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      setWebglFailed(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onContextLost);
    startLoop();

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      ptsGeo.dispose();
      ptsMat.dispose();
      renderer?.dispose();
      if (canvas.parentElement === host) {
        host.removeChild(canvas);
      }
    };
  }, []);

  if (webglFailed) {
    return <StaticOrbitalSvgFallback className={className} />;
  }

  return <div ref={hostRef} aria-hidden="true" className={`pointer-events-none ${className}`} />;
};

export default AtmosphericOrbitalCanvas;
