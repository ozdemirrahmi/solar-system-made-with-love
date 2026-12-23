export class IntroController {
  constructor(duration) {
    this.duration = duration;
    this.startedAt = performance.now();
  }
  getProgress(now = performance.now()) {
    return Math.min((now - this.startedAt) / (this.duration * 1000), 1);
  }
}
