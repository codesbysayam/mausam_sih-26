import React, { useCallback, useRef } from 'react';

export interface KineticActionProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'neutral' | 'cobalt' | 'amber';
  /** Apply standalone .ms-btn styling when true; otherwise compose with caller className */
  styled?: boolean;
}

/**
 * Pointer-reactive magnetic action control using GPU-composited transform offsets.
 * Automatically disables offset motion on touch devices and prefers-reduced-motion.
 */
export const KineticAction: React.FC<KineticActionProps> = ({
  tone = 'neutral',
  styled = false,
  className = '',
  children,
  onPointerMove,
  onPointerLeave,
  type = 'button',
  ...rest
}) => {
  const ref = useRef<HTMLButtonElement | null>(null);

  const handleMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const el = ref.current;
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!el || e.pointerType === 'touch' || reduced || rest.disabled) {
        onPointerMove?.(e);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dx = ((e.clientX - (rect.left + rect.width / 2)) / rect.width) * 6;
        const dy = ((e.clientY - (rect.top + rect.height / 2)) / rect.height) * 5;
        el.style.setProperty('--mx', `${dx.toFixed(1)}px`);
        el.style.setProperty('--my', `${dy.toFixed(1)}px`);
      }
      onPointerMove?.(e);
    },
    [onPointerMove, rest.disabled]
  );

  const handleLeave = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      const el = ref.current;
      if (el) {
        el.style.setProperty('--mx', '0px');
        el.style.setProperty('--my', '0px');
      }
      onPointerLeave?.(e);
    },
    [onPointerLeave]
  );

  const toneClass = styled
    ? tone === 'cobalt'
      ? 'ms-btn--primary'
      : tone === 'amber'
      ? 'ms-btn--amber'
      : ''
    : '';

  const baseClass = styled ? `ms-btn ${toneClass}` : 'ms-kinetic-trigger';

  return (
    <button
      ref={ref}
      type={type}
      className={`${baseClass} ${className}`.trim()}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      {...rest}
    >
      {children}
    </button>
  );
};

export default KineticAction;
