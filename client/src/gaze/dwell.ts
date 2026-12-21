export type Point = { x: number; y: number };
export type Hit = string | 'neutral' | null;
export type DwellResult = { target: string | null; progress: number; activation: string | null; locked: boolean };
const MAX_GAP = 650;
const RELEASE_MS = 350;

export function validPoint(p: Point | null, width: number, height: number): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x < width && p.y < height;
}

// A large movement of the original engine coordinate into another region
// interrupts dwell immediately, even while the visual/dwell filter catches up.
export function guardedHit(point:Point|null,raw:Point|null,width:number,height:number,classify:(p:Point|null)=>Hit):Hit {
  if(!validPoint(point,width,height)||!validPoint(raw,width,height))return null;
  const hit=classify(point);
  if(Math.hypot(raw.x-point.x,raw.y-point.y)>.09*Math.min(width,height)&&classify(raw)!==hit)return null;
  return hit;
}

// Continuous fixation; lost tracking or a stale sample never completes a dwell.
export class Dwell {
  private target: string | null = null;
  private since = 0;
  private last: number | null = null;
  private neutralSince: number | null = null;
  private locked = true;
  reset(lock = true) {
    this.target = null; this.last = null; this.neutralSince = null; this.locked = lock;
    return this.state();
  }
  private state(progress = 0, activation: string | null = null): DwellResult {
    return { target: this.target, progress, activation, locked: this.locked };
  }
  feed(hit: Hit, now: number, holdMs: number): DwellResult {
    if (!Number.isFinite(now) || !Number.isFinite(holdMs) || holdMs < 800) return this.reset();
    if (this.last !== null && (now < this.last || now - this.last > MAX_GAP)) {
      this.target = null; this.neutralSince = null;
    }
    this.last = now;
    if (this.locked) {
      this.target = null;
      if (hit === 'neutral') {
        if (this.neutralSince === null) this.neutralSince = now;
        if (now - this.neutralSince >= RELEASE_MS) this.locked = false;
      } else this.neutralSince = null;
      return this.state();
    }
    if (hit === null || hit === 'neutral') {
      this.target = null;
      return this.state();
    }
    if (this.target !== hit) {
      this.target = hit;
      this.since = now;
    }
    const progress = Math.min(1, (now - this.since) / holdMs);
    if (progress === 1) {
      this.locked = true; this.neutralSince = null; this.target = null;
      return this.state(0, hit);
    }
    return this.state(progress);
  }
  expire(now: number): DwellResult | null {
    if (this.last !== null && now - this.last > MAX_GAP) {
      // Preserve the activation latch; only a valid neutral fixation releases it.
      this.target = null; this.neutralSince = null; this.last = null;
      return this.state();
    }
    return null;
  }
}
