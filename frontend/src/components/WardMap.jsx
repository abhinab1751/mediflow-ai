import React from 'react';
import { BED, CORRIDOR, END_Z, LOBBY, ROOM, ROOMS } from '../lib/hospitalPlan.js';
import { freeText } from '../lib/beds.js';

const FILL = { free: '#1d7a50', taken: '#a3adba', cleaning: '#f2b632' };

/** The floor seen from above. me: a ref for the arrow, which the walk-through moves. */
export function WardMap({ beds, me, onWard }) {
  const far = CORRIDOR + ROOM.depth;
  return (
    <svg
      viewBox={`${-far - 0.4} ${END_Z - 0.4} ${far * 2 + 0.8} ${LOBBY.depth - END_Z + 0.8}`}
      className="h-auto w-full"
      role="group"
      aria-label="Map of the wards"
    >
      <rect x={-LOBBY.half} y="0" width={LOBBY.half * 2} height={LOBBY.depth} rx="0.4" className="fill-elevated stroke-line-strong" strokeWidth="0.12" />
      <rect x={-CORRIDOR} y={END_Z} width={CORRIDOR * 2} height={-END_Z + 0.2} className="fill-elevated" />
      <text x="0" y={LOBBY.depth / 2 + 1.9} textAnchor="middle" fontSize="1.35" className="fill-ink-secondary">Entrance</text>
      {ROOMS.map((room) => (
        <g
          key={room.ward.key}
          role="button"
          tabIndex={0}
          aria-label={`Walk to ${room.ward.name}, ${freeText(room.ward, beds)}`}
          onClick={() => onWard(room.ward.key)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            onWard(room.ward.key);
          }}
          className="group cursor-pointer outline-none"
        >
          <rect
            x={room.x - ROOM.depth / 2}
            y={room.z - ROOM.width / 2}
            width={ROOM.depth}
            height={ROOM.width}
            strokeWidth="0.12"
            className="fill-elevated stroke-line-strong transition group-hover:fill-hover group-focus-visible:fill-active"
          />
          {room.beds.map((bed) => (
            <rect
              key={bed.key}
              x={bed.x - 0.62}
              y={Math.min(bed.z, bed.z - bed.wall * BED.length)}
              width="1.24"
              height={BED.length}
              rx="0.25"
              fill={FILL[beds[bed.key]]}
            />
          ))}
          <text x={room.x} y={room.z + 0.42} textAnchor="middle" fontSize="1.2" fontWeight="600" className="pointer-events-none fill-ink">
            {room.ward.name}
          </text>
        </g>
      ))}
      <path ref={me} d="M0 -1.25 L0.95 0.95 L0 0.45 L-0.95 0.95 Z" fill="#3b66e0" stroke="#ffffff" strokeWidth="0.22" className="pointer-events-none" visibility="hidden" />
    </svg>
  );
}
