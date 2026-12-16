export class EscalationScheduler {
  private readonly timers = new Map<string, Set<NodeJS.Timeout>>();

  schedule(
    incidentId: string,
    delaysMs: number[],
    onWave: (wave: number) => Promise<void>,
  ): void {
    const set = new Set<NodeJS.Timeout>();
    this.timers.set(incidentId, set);

    delaysMs.forEach((delayMs, idx) => {
      const wave = idx + 1;
      const timer = setTimeout(() => {
        set.delete(timer);
        if (set.size === 0) {
          this.timers.delete(incidentId);
        }
        onWave(wave).catch(() => {
          // Ignore escalation errors on shutdown or deleted incidents
        });
      }, delayMs);
      timer.unref();
      set.add(timer);
    });
  }

  clearIncident(incidentId: string): void {
    const set = this.timers.get(incidentId);
    if (!set) return;
    for (const timer of set) {
      clearTimeout(timer);
    }
    this.timers.delete(incidentId);
  }

  clearAll(): void {
    for (const set of this.timers.values()) {
      for (const timer of set) {
        clearTimeout(timer);
      }
    }
    this.timers.clear();
  }
}
