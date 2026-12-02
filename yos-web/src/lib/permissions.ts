export type GrantScope = 'OWN' | 'PROJECT' | 'DEPARTMENT' | 'WING' | 'COMPANY';

export type PermissionGrant = {
  key: string;
  scopeType: GrantScope;
  scopeValue: string | null;
  granted: boolean;
};

// Mirrors PermissionService.LEGACY_PERMISSION_ALIASES in yos-core: these pairs
// grant the same authority, so every client-side check must treat them as one key.
const LEGACY_PERMISSION_ALIASES: Record<string, string> = {
  'module.daily_report.view': 'report.daily.view',
  'module.daily_report.create': 'report.daily.create',
  'module.daily_report.submit': 'report.daily.submit',
  'module.daily_report.review': 'report.daily.review',
  'module.daily_report.approve': 'report.daily.approve',
  'module.daily_report.export': 'report.daily.export',
};

const CANONICAL_PERMISSION_KEYS: Record<string, string> = Object.fromEntries(
  Object.entries(LEGACY_PERMISSION_ALIASES).map(([canonical, legacy]) => [legacy, canonical])
);

export const equivalentPermissionKeys = (permissionKey: string): string[] => {
  const legacyKey = LEGACY_PERMISSION_ALIASES[permissionKey];
  if (legacyKey) return [permissionKey, legacyKey];
  const canonicalKey = CANONICAL_PERMISSION_KEYS[permissionKey];
  return canonicalKey ? [permissionKey, canonicalKey] : [permissionKey];
};

// The key to store: legacy report.daily.* rows are rewritten as module.daily_report.*.
export const canonicalPermissionKey = (permissionKey: string) =>
  CANONICAL_PERMISSION_KEYS[permissionKey] ?? permissionKey;

export const isLegacyPermissionKey = (permissionKey: string) =>
  permissionKey in CANONICAL_PERMISSION_KEYS;
