import { useCallback, useEffect, useState } from 'react';
import type { LocationRecord } from '../types';
import type { WarningRecord } from '../types/warningTypes';
import {
  DistrictWarningPushService,
  type PushSeverityThreshold,
  type WarningPushSubscriptionState,
} from '../services/warningPushService';

export function useDistrictWarningPush(
  selectedLocation?: LocationRecord,
  warnings: WarningRecord[] = []
) {
  const [state, setState] = useState<WarningPushSubscriptionState>(() =>
    DistrictWarningPushService.getState()
  );

  const district = (selectedLocation?.district || selectedLocation?.city || '').trim();
  const stateName = (selectedLocation?.state || '').trim();

  useEffect(() => {
    return DistrictWarningPushService.subscribe(setState);
  }, []);

  useEffect(() => {
    if (!district && !stateName) return;
    void DistrictWarningPushService.syncDistrict(district, stateName);
  }, [district, stateName]);

  useEffect(() => {
    if (!state.enabled || warnings.length === 0) return;
    DistrictWarningPushService.notifyMatchingWarnings(warnings, district, stateName);
  }, [state.enabled, state.minSeverity, warnings, district, stateName]);

  const toggle = useCallback(async () => {
    if (state.enabled) {
      await DistrictWarningPushService.disable();
      return false;
    }
    return DistrictWarningPushService.enable(district, stateName, state.minSeverity);
  }, [state.enabled, state.minSeverity, district, stateName]);

  const setMinSeverity = useCallback(async (threshold: PushSeverityThreshold) => {
    await DistrictWarningPushService.setMinSeverity(threshold);
  }, []);

  const sendTestAlert = useCallback(() => {
    return DistrictWarningPushService.sendTestAlert(district, stateName);
  }, [district, stateName]);

  return {
    ...state,
    targetDistrict: district || stateName || 'Selected District',
    targetState: stateName,
    toggle,
    setMinSeverity,
    sendTestAlert,
  };
}
