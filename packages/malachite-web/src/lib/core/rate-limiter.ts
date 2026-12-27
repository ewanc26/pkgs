import { RateLimiter, STANDARD_DAILY_WRITE_BUDGET, type RateLimitStore } from '@ewanc26/croft-click-core';

// Re-export from the CLI package's core subpath
export { RateLimiter } from '@ewanc26/croft-click-core';
// Backwards-compatible alias for any code that referenced BrowserRateLimiter
export { RateLimiter as BrowserRateLimiter } from '@ewanc26/croft-click-core';

/** Keeps a limiter's quota, spend and any 429 block across reloads of this browser. */
function localRateLimitStore(key: string): RateLimitStore {
	return {
		load() {
			try {
				return JSON.parse(localStorage.getItem(key) ?? 'null');
			} catch {
				return null;
			}
		},
		save(snapshot) {
			try {
				localStorage.setItem(key, JSON.stringify(snapshot));
			} catch {
				// Storage is full or blocked: pace from this run alone.
			}
		}
	};
}

/**
 * The limiter for writes to one account, holding back the same shares of the
 * hourly quota and the daily budget as the command-line tool.
 */
export function createWriteLimiter(did: string, dangerZone = false): RateLimiter {
	return new RateLimiter({
		headroom: dangerZone ? 0 : 0.15,
		store: localRateLimitStore(`malachite:ratelimit:${did}`),
		dailyBudget: dangerZone ? { ...STANDARD_DAILY_WRITE_BUDGET, reserve: 0 } : STANDARD_DAILY_WRITE_BUDGET
	});
}
