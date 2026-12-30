export const SEASONS = ['İlkbahar', 'Yaz', 'Sonbahar', 'Kış'];
export class Clock {
  constructor({ hour = 15.2, season = 1, dayMinutes = 12 } = {}) {
    this.hour = hour;
    this.season = season;
    this.dayMinutes = dayMinutes;
    this.day = 0;
    this.running = false;
  }
  tick(dt) {
    if (!this.running) return;
    this.hour += (dt * 24) / (this.dayMinutes * 60);
    while (this.hour >= 24) { this.hour -= 24; this.day++; }
  }
  sunDirection() {
    const a = ((this.hour - 6) / 24) * Math.PI * 2;
    const tilt = [0.5, 0.36, 0.58, 0.8][this.season];
    const x = Math.cos(a), y = Math.sin(a);
    const c = Math.cos(tilt), s = Math.sin(tilt);
    return [x, y * c, y > -0.2 ? s * Math.max(y, 0.0) + 0.12 : 0.12];
  }
}
