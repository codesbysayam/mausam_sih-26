import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export interface MapErrorBoundaryProps {
  title?: string;
  children: React.ReactNode;
  className?: string;
}

interface MapErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Localized error boundary so a WebGL/Leaflet/SVG map exception never blanks the page.
 */
export class MapErrorBoundary extends React.Component<
  MapErrorBoundaryProps,
  MapErrorBoundaryState
> {
  constructor(props: MapErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): MapErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : 'Unable to initialize the map renderer.';
    return { hasError: true, message };
  }

  override componentDidCatch(error: unknown): void {
    console.error('[MapErrorBoundary]', this.props.title ?? 'Map', error);
  }

  private handleRetry = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className={`mausam-map-surface flex flex-col items-center justify-center gap-3 p-6 text-center rounded-2xl border border-[#EF4444]/35 bg-[#090D1A]/95 ${
            this.props.className ?? 'min-h-[260px]'
          }`}
        >
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-[#EF4444]/15 border border-[#EF4444]/40 text-[#FCA5A5]">
            <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-sm">
            <p className="text-sm font-semibold text-[#F8FAFC]">
              {this.props.title ?? 'Map renderer unavailable'}
            </p>
            <p className="text-xs text-[#A6B0C3]">
              {this.state.message}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#F8FAFC] bg-[#2563EB] hover:bg-[#3B82F6] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Retry map
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
