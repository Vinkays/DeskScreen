/** how many viewers one sharing session serves at the same time by default */
export const DEFAULT_MAX_CONNECTED_VIEWERS = 3;

/** the settings panel only offers this range, so a typo cannot lock the app up */
export const MIN_MAX_CONNECTED_VIEWERS = 1;
export const MAX_MAX_CONNECTED_VIEWERS = 6;

export function sanitizeMaxConnectedViewers(value: unknown): number {
	const parsed =
		typeof value === 'number' ? value : parseInt(String(value ?? ''), 10);
	if (!Number.isFinite(parsed)) return DEFAULT_MAX_CONNECTED_VIEWERS;
	return Math.min(
		MAX_MAX_CONNECTED_VIEWERS,
		Math.max(MIN_MAX_CONNECTED_VIEWERS, Math.round(parsed)),
	);
}