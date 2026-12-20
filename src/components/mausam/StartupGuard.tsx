// ====================================================================
// MAUSAM — Non-Blocking Startup Guard & Error Boundary
// Isolates rendering/lazy-load failures and prevents startup stalls
// while matching the Deep Space Navy Observatory HUD aesthetic.
// ====================================================================

import React, { Component, useEffect, useState } from 'react';
import { clearAppCachesAndReload } from '../../utils/cacheRecovery';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

const recoveryScreenStyle: React.CSSProperties = {
  minHeight: '100dvh',
  background: '#05080F',
  color: '#F8FAFC',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 14,
  padding: 24,
  textAlign: 'center',
  fontFamily: 'Inter, system-ui, sans-serif',
};

const primaryButtonStyle: React.CSSProperties = {
  background: '#2563EB',
  color: '#F8FAFC',
  border: 'none',
  borderRadius: 8,
  padding: '10px 16px',
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
};

const secondaryButtonStyle: React.CSSProperties = {
  background: '#101726',
  color: '#F8FAFC',
  border: '1px solid rgba(148, 163, 184, 0.25)',
  borderRadius: 8,
  padding: '10px 16px',
  fontWeight: 600,
  fontSize: 13,
  cursor: 'pointer',
};

export class ObservatoryErrorBoundary extends Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: unknown) {
    console.error('[MAUSAM ObservatoryErrorBoundary] Runtime error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div role="alert" style={recoveryScreenStyle}>
          <div style={{ fontWeight: 700, letterSpacing: '0.12em', fontSize: 14 }}>MAUSAM</div>
          <div style={{ color: '#94A3B8', fontSize: 13, maxWidth: 420, lineHeight: 1.5 }}>
            {this.state.message || 'Application module failed to load.'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => void clearAppCachesAndReload()}
              style={primaryButtonStyle}
            >
              Clear Cache &amp; Reload
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={secondaryButtonStyle}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export const StartupTimeoutWatcher: React.FC<{
  isReady: boolean;
  timeoutMs?: number;
  children: React.ReactNode;
}> = ({ isReady, timeoutMs = 6000, children }) => {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (isReady) {
      setTimedOut(false);
      return;
    }
    const id = window.setTimeout(() => setTimedOut(true), timeoutMs);
    return () => window.clearTimeout(id);
  }, [isReady, timeoutMs]);

  if (!isReady && timedOut) {
    return (
      <div role="alert" style={recoveryScreenStyle}>
        <div
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: '2px solid rgba(245, 158, 11, 0.25)',
            borderTopColor: '#F59E0B',
          }}
        />
        <div style={{ fontWeight: 700, letterSpacing: '0.12em', fontSize: 14 }}>MAUSAM</div>
        <div style={{ color: '#94A3B8', fontSize: 13, maxWidth: 420, lineHeight: 1.5 }}>
          Startup took too long. Cached application modules may be out of date.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={() => void clearAppCachesAndReload()}
            style={primaryButtonStyle}
          >
            Clear Cache &amp; Reload
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={secondaryButtonStyle}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
