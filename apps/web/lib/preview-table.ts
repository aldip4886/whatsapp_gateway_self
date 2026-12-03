export function boundedPreviewRows<T>(rows: readonly T[], limit = 100): readonly T[] { return rows.slice(0, limit); }
