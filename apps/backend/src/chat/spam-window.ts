// Bounded sliding window: only the latest limit + 1 timestamps are needed.
export class SpamWindow {
    private readonly entries = new Map<string, number[]>();

    constructor(
        private readonly defaultLimit: number,
        private readonly defaultWindowMs: number,
    ) {}

    check(key: string, now = Date.now(), limit = this.defaultLimit, windowMs = this.defaultWindowMs): { blocked: boolean; warn: boolean } {
        const recent = (this.entries.get(key) ?? []).filter((at) => now - at < windowMs);
        const wasBlocked = recent.length > limit;
        recent.push(now);
        this.entries.set(key, recent.slice(-(limit + 1)));
        if (this.entries.size > 1000) {
            for (const [id, times] of this.entries) {
                if (now - times[times.length - 1]! >= windowMs) this.entries.delete(id);
            }
        }
        return { blocked: recent.length > limit, warn: !wasBlocked && recent.length > limit };
    }
}
