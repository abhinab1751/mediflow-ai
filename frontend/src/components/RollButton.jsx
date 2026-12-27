import React from 'react';

/**
 * A button that turns like a block on hover. The label is drawn three times:
 * once unseen (for the size and for screen readers), then on the two faces.
 * Use as={Link} for a link that looks like a button.
 */
export function RollButton({ as: Tag = 'button', className = '', children, ...props }) {
  return (
    <Tag className={`roll ${className}`} {...props}>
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
