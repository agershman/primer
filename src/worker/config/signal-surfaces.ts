// An account starts without assumptions about a reader's interests or workplace.
export const DEFAULT_SIGNAL_SURFACE_MAP: Record<string, unknown> = {};

// Earlier builds seeded example team, channel and feed maps in existing rows.
// Keep explicit provider choices intact without rewriting the stored settings.
export function sourcePreferences(stored: string | null | undefined): Record<string, unknown> {
  if (!stored) return DEFAULT_SIGNAL_SURFACE_MAP;
  const preferences: Record<string, unknown> = { ...JSON.parse(stored) };
  delete preferences.channelMappings;
  delete preferences.teamMappings;
  delete preferences.externalSources;
  return preferences;
}
