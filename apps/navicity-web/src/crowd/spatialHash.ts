/** Uniform grid of point ids, rebuilt every frame. Buckets are reused to avoid per-frame allocation. */
export class SpatialHash {
  private buckets = new Map<number, number[]>();
  private used: number[][] = [];
  private xs = new Map<number, number>();
  private zs = new Map<number, number>();

  constructor(private readonly cellM: number) {}

  clear(): void {
    for (const b of this.used) b.length = 0;
    this.used.length = 0;
    this.xs.clear();
    this.zs.clear();
  }

  insert(id: number, x: number, z: number): void {
    const key = this.key(Math.floor(x / this.cellM), Math.floor(z / this.cellM));
    let b = this.buckets.get(key);
    if (!b) this.buckets.set(key, (b = []));
    if (b.length === 0) this.used.push(b);
    b.push(id);
    this.xs.set(id, x);
    this.zs.set(id, z);
  }

  /** Appends ids within `r` of (x, z) to `out` and returns it. */
  query(x: number, z: number, r: number, out: number[]): number[] {
    const c0x = Math.floor((x - r) / this.cellM);
    const c1x = Math.floor((x + r) / this.cellM);
    const c0z = Math.floor((z - r) / this.cellM);
    const c1z = Math.floor((z + r) / this.cellM);
    const r2 = r * r;
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const b = this.buckets.get(this.key(cx, cz));
        if (!b) continue;
        for (const id of b) {
          const dx = (this.xs.get(id) ?? Infinity) - x;
          const dz = (this.zs.get(id) ?? Infinity) - z;
          if (dx * dx + dz * dz <= r2) out.push(id);
        }
      }
    }
    return out;
  }

  private key(cx: number, cz: number): number {
    return (cx + 50_000) * 100_000 + (cz + 50_000);
  }
}
