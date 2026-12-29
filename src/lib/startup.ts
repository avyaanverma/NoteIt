import { getPreference, initializeDatabase } from './database';

export type StartupSettings = {
  theme: string;
  retentionDays: number;
};

export function initializeApp(): StartupSettings {
  initializeDatabase();
  const configuredRetention = Number(getPreference('retention', '30'));
  const retentionDays =
    Number.isSafeInteger(configuredRetention) && configuredRetention > 0 && configuredRetention <= 36500
      ? configuredRetention
      : 30;
  return {
    theme: getPreference('theme', 'system'),
    retentionDays,
  };
}
