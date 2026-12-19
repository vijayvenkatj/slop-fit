import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getUnitSettings, setSetting } from '@/db/repo';
import * as haptics from '@/lib/haptics';
import type { LengthDisplayUnit, WeightDisplayUnit } from '@/lib/weight';

interface SettingsContextValue {
  weightUnit: WeightDisplayUnit;
  lengthUnit: LengthDisplayUnit;
  hapticsEnabled: boolean;
  setWeightUnit: (unit: WeightDisplayUnit) => Promise<void>;
  setLengthUnit: (unit: LengthDisplayUnit) => Promise<void>;
  setHapticsEnabled: (enabled: boolean) => Promise<void>;
  reload: () => Promise<void>;
}

const SettingsContext = createContext<SettingsContextValue>({
  weightUnit: 'kg',
  lengthUnit: 'cm',
  hapticsEnabled: true,
  setWeightUnit: async () => {},
  setLengthUnit: async () => {},
  setHapticsEnabled: async () => {},
  reload: async () => {},
});

export function useSettings() {
  return useContext(SettingsContext);
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [weightUnit, setWeightUnitState] = useState<WeightDisplayUnit>('kg');
  const [lengthUnit, setLengthUnitState] = useState<LengthDisplayUnit>('cm');
  const [hapticsEnabled, setHapticsState] = useState(true);

  const reload = useCallback(async () => {
    const s = await getUnitSettings();
    setWeightUnitState(s.weightUnit);
    setLengthUnitState(s.lengthUnit);
    setHapticsState(s.haptics);
    haptics.setEnabled(s.haptics);
  }, []);

  useEffect(() => {
    reload().catch(() => {});
  }, [reload]);

  const setWeightUnit = useCallback(async (unit: WeightDisplayUnit) => {
    setWeightUnitState(unit);
    await setSetting('weightUnit', unit);
  }, []);

  const setLengthUnit = useCallback(async (unit: LengthDisplayUnit) => {
    setLengthUnitState(unit);
    await setSetting('lengthUnit', unit);
  }, []);

  const setHapticsEnabled = useCallback(async (enabled: boolean) => {
    setHapticsState(enabled);
    haptics.setEnabled(enabled);
    await setSetting('haptics', enabled ? 'on' : 'off');
  }, []);

  const value = useMemo(
    () => ({
      weightUnit,
      lengthUnit,
      hapticsEnabled,
      setWeightUnit,
      setLengthUnit,
      setHapticsEnabled,
      reload,
    }),
    [weightUnit, lengthUnit, hapticsEnabled, setWeightUnit, setLengthUnit, setHapticsEnabled, reload],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}
