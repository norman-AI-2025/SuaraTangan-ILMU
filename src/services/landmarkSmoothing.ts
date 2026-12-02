import type { LandmarkOverlay } from './bimRecognition';

/** Display-only adaptive filter: damp tiny jitter and follow fast signs closely. */
export class LandmarkSmoother {
  private previous = new Map<string, LandmarkOverlay[number]>();
  private lastTime = 0;

  update(target: LandmarkOverlay, now: number): LandmarkOverlay {
    const dt = now - this.lastTime;
    if (dt <= 0 || dt > 250) this.previous.clear();
    this.lastTime = now;
    const next = new Map<string, LandmarkOverlay[number]>();
    const result = target.map((group, index) => {
      const key = group.id ?? `${group.color}:${index}`;
      const previous = this.previous.get(key);
      let points = group.points.map(([x, y]): [number, number] => [x, y]);
      if (previous && previous.points.length === points.length) {
        const distance = Math.max(...points.map(([x, y], i) => Math.hypot(x - previous.points[i][0], y - previous.points[i][1])));
        const tau = 6 + 45 / (1 + distance * 120);
        const alpha = 1 - Math.exp(-Math.max(1, dt) / tau);
        points = points.map(([x, y], i) => [previous.points[i][0] + alpha * (x - previous.points[i][0]), previous.points[i][1] + alpha * (y - previous.points[i][1])]);
      }
      const smoothed = { ...group, points };
      next.set(key, smoothed);
      return smoothed;
    });
    this.previous = next; // Dropped detections disappear immediately.
    return result;
  }
}
