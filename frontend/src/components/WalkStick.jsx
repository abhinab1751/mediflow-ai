import React, { useRef } from 'react';

const REACH = 40; // pixels from the middle to the edge

/** Walking with a thumb, on a phone or a tablet. onMove gets x and y from -1 to 1. */
export function WalkStick({ onMove }) {
  const knob = useRef(null);
  const start = useRef(null);
  const move = (x, y) => {
    knob.current.style.transform = `translate(${x * REACH}px, ${y * REACH}px)`;
    onMove({ x, y });
  };
  const end = () => {
    start.current = null;
    move(0, 0);
  };
  return (
    <div
      aria-hidden="true"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const x = (e.clientX - start.current.x) / REACH;
        const y = (e.clientY - start.current.y) / REACH;
        const size = Math.max(1, Math.hypot(x, y));
        move(x / size, y / size);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      className="grid h-28 w-28 touch-none select-none place-items-center rounded-full border border-white/60 bg-white/35 shadow-float backdrop-blur-sm"
    >
      <span ref={knob} className="h-12 w-12 rounded-full bg-white shadow-float" />
    </div>
  );
}
