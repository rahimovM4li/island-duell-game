const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Keep the stance while looking around, then replant one foot at a time. */
export class SoldierIdleTurn {
  private heading = 0;
  private from = 0;
  private target = 0;
  private progress = 1;
  private duration = .4;
  private initialized = false;
  reset() { this.initialized = false; this.progress = 1; }
  update(dt: number, facing: number, moving: number) {
    if (!this.initialized) { this.heading = this.from = this.target = facing; this.initialized = true; }
    if (moving > .25) {
      this.heading += wrap(facing - this.heading) * (1 - Math.exp(-dt * 14));
      this.progress = 1; this.from = this.target = this.heading;
    } else {
      if (this.progress >= 1 && Math.abs(wrap(facing - this.heading)) > .48) {
        // A large look change needs several small replants. A single 180°
        // foot arc crosses the other boot and folds the ankle sideways.
        this.from = this.heading;
        this.target = this.heading + Math.max(-Math.PI / 3, Math.min(Math.PI / 3, wrap(facing - this.heading)));
        this.duration = .26 + Math.abs(this.target - this.from) * .10;
        this.progress = 0;
      }
      this.progress = Math.min(1, this.progress + dt / this.duration);
      this.heading = this.from + (this.target - this.from) * smooth(this.progress);
    }
    // Open with the foot on the turning side. Leading with the other foot
    // rotates its toe into the stationary boot even when ankles stay apart.
    const lead = this.target >= this.from ? 0 : 1;
    const feet = [0, 1].map(index => {
      const t = Math.max(0, Math.min(1, this.progress * 2 - (index === lead ? 0 : 1)));
      return { yaw: this.from + (this.target - this.from) * smooth(t), lift: Math.sin(t * Math.PI) * .055 };
    });
    return { yaw: this.heading, offset: wrap(this.heading - facing), feet, turning: this.progress < 1 };
  }
}
