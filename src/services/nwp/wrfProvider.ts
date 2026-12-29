// ====================================================================
// MAUSAM Atmospheric Intelligence Platform
// WRF Provider - Mesoscale Numerical Weather Prediction Adapter
//
// Rules enforced:
// 1. Treats WRF strictly as an optional high-resolution regional NWP system.
// 2. Disabled by default via MAUSAM_RUNTIME_CONFIG.wrfDirectEnabled (keyless mode).
// 3. Clearly returns 'UNAVAILABLE' with honest disabled message when disabled.
// 4. NEVER substitutes GFS/Open-Meteo as fake WRF.
// 5. NEVER reads optional environment secrets or browser-stored API tokens.
// ====================================================================

import type { NWPModelRun } from '../../types/nwp.js';
import { MAUSAM_RUNTIME_CONFIG, OPTIONAL_INTEGRATION_DISABLED_MESSAGE } from '../../../lib/providers/ai.js';

export interface NWPProvider {
  getLatestRun(latitude: number, longitude: number, signal?: AbortSignal): Promise<NWPModelRun>;
}

export class WRFProvider implements NWPProvider {
  public readonly name = 'IMD WRF Mesoscale NWP Provider';

  public async getLatestRun(_latitude: number, _longitude: number, _signal?: AbortSignal): Promise<NWPModelRun> {
    const nowIso = new Date().toISOString();

    const reason = MAUSAM_RUNTIME_CONFIG.wrfDirectEnabled
      ? 'IMD WRF direct HPC ingestion is not implemented in this deployment.'
      : `WRF direct feed NOT_INTEGRATED — ${OPTIONAL_INTEGRATION_DISABLED_MESSAGE}`;

    return {
      model: 'WRF',
      provider: 'India Meteorological Department (IMD) / NCMRWF (not integrated)',
      runTime: '',
      validFrom: '',
      validUntil: '',
      resolution: 'Not integrated (direct IMD WRF 3 km feed unavailable)',
      forecastHours: 0,
      status: 'UNAVAILABLE',
      source: 'Direct IMD WRF-ARW (NOT_INTEGRATED)',
      fetchedAt: nowIso,
      points: [],
      unavailableReason: reason,
    };
  }
}

export const wrfProvider = new WRFProvider();

