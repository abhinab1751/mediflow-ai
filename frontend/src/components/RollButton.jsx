import React, { useEffect, useRef, useState } from 'react';

const TURN_MS = 420; // keep the same as the .roll-block transition in index.css

/**
 * A button that turns like a block when it is pressed, then turns back.
 * The label is drawn three times: once unseen (for the size and for screen
 * readers), then on the two faces.
 * Use as={Link} for a link that looks like a button.
 */
export function RollButton({ as: Tag = 'button', className = '', children, onPointerDown, onClick, ...props }) {
  const [rolling, setRolling] = useState(false);
  const timer = useRef(null);

  useEffect(() => () => clearTimeout(timer.current), []);

  const roll = () => {
    clearTimeout(timer.current);
    setRolling(true);
    timer.current = setTimeout(() => setRolling(false), TURN_MS);
  };

  return (
    <Tag
      className={`roll ${rolling ? 'is-rolling' : ''} ${className}`}
      onPointerDown={(e) => {
        if (e.button === 0) roll();
        onPointerDown?.(e);
      }}
      onClick={(e) => {
        if (e.detail === 0) roll(); // pressed with the keyboard
        onClick?.(e);
      }}
      {...props}
    >
      <span className="roll-size">{children}</span>
      <span className="roll-stage" aria-hidden="true">
        <span className="roll-block">
          <span className="roll-face roll-front">{children}</span>
          <span className="roll-face roll-back">
            <span className="roll-label">{children}</span>
          </span>
        </span>
      </span>
    </Tag>
  );
}
