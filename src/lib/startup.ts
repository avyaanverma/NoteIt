import { cleanupDeleted, getPreference, initializeDatabase } from './database';

export type StartupSettings = {
  theme: string;
  retentionDays: number;
};

export function initializeApp(): StartupSettings {
  initializeDatabase();
  const configuredRetention = Number(getPreference('retention', '30'));
  const retentionDays = Number.isFinite(configuredRetention) && configuredRetention > 0
    ? configuredRetention
    : 30;
  cleanupDeleted(retentionDays);
  return {
    theme: getPreference('theme', 'system'),
    retentionDays,
  };
}
