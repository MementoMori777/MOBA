// Навігація для кліку мишкою (як у LoL): сітка прохідності + A* + згладжування шляху.
export class NavGrid {
  // world: має bounds {x,z}, statics [{x,z,r}] і (необов'язково) isWater(x,z)
  constructor(world, cell = 1, pad = 0.45) {
    this.w = world; this.cell = cell; this.pad = pad;
    this.ox = -world.bounds.x; this.oz = -world.bounds.z;
    this.nx = Math.ceil(2 * world.bounds.x / cell) + 1;
    this.nz = Math.ceil(2 * world.bounds.z / cell) + 1;
    this.block = new Uint8Array(this.nx * this.nz);
    this.build();
  }
  build() {
    const { nx, nz, cell, ox, oz, block } = this;
    block.fill(0);
    // межі карти
    for (let i = 0; i < nx; i++) { block[i] = 1; block[(nz - 1) * nx + i] = 1; }
    for (let j = 0; j < nz; j++) { block[j * nx] = 1; block[j * nx + nx - 1] = 1; }
    // статичні перешкоди: розмітити клітинки в колі r + pad
    for (const s of this.w.statics) {
      const r = s.r + this.pad;
      const i0 = Math.max(0, Math.floor((s.x - r - ox) / cell)), i1 = Math.min(nx - 1, Math.ceil((s.x + r - ox) / cell));
      const j0 = Math.max(0, Math.floor((s.z - r - oz) / cell)), j1 = Math.min(nz - 1, Math.ceil((s.z + r - oz) / cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const cx = ox + i * cell, cz = oz + j * cell;
        if ((cx - s.x) ** 2 + (cz - s.z) ** 2 < r * r) block[j * nx + i] = 1;
      }
    }
    // вода
    if (this.w.isWater) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      if (block[j * nx + i]) continue;
      const x = ox + i * cell, z = oz + j * cell;
      if (this.w.isWater(x, z)) block[j * nx + i] = 1;
    }
  }
  ci(x) { return Math.round((x - this.ox) / this.cell); }
  cj(z) { return Math.round((z - this.oz) / this.cell); }
  blockedCell(i, j) { return i < 0 || j < 0 || i >= this.nx || j >= this.nz || this.block[j * this.nx + i] === 1; }
  blockedAt(x, z) { return this.blockedCell(this.ci(x), this.cj(z)); }

  // Найближча вільна клітинка (спіраль)
  nearestFree(i, j, maxR = 12) {
    if (!this.blockedCell(i, j)) return [i, j];
    for (let r = 1; r <= maxR; r++) {
      let best = null, bd = 1e9;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        if (this.blockedCell(i + di, j + dj)) continue;
        const d = di * di + dj * dj; if (d < bd) { bd = d; best = [i + di, j + dj]; }
      }
      if (best) return best;
    }
    return null;
  }

  // Пряма видимість (без перешкод між точками)
  lineFree(x0, z0, x1, z1) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / (this.cell * 0.4));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (this.blockedAt(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
    }
    return true;
  }

  // Шлях [{x,z}, ...] від (sx,sz) до (tx,tz); null — якщо не дійти
  find(sx, sz, tx, tz) {
    const { nx, cell, ox, oz } = this;
    let s = this.nearestFree(this.ci(sx), this.cj(sz), 3);
    let g = this.nearestFree(this.ci(tx), this.cj(tz));
    if (!s || !g) return null;
    const goalFree = !this.blockedAt(tx, tz);
    const end = goalFree ? { x: tx, z: tz } : { x: ox + g[0] * cell, z: oz + g[1] * cell };
    if (this.lineFree(sx, sz, end.x, end.z)) return [end];
    const N = this.nx * this.nz;
    const gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const si = s[1] * nx + s[0], gi = g[1] * nx + g[0];
    if (si === gi) return [end];
    const heap = new Heap();
    const h = (i, j) => { const dx = Math.abs(i - g[0]), dz = Math.abs(j - g[1]); return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz); };
    gs[si] = 0; heap.push(si, h(s[0], s[1]));
    let found = false, iter = 0;
    while (heap.size && iter++ < 40000) {
      const c = heap.pop();
      if (c === gi) { found = true; break; }
      if (closed[c]) continue; closed[c] = 1;
      const ci = c % nx, cj = (c - ci) / nx;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (this.blockedCell(ni, nj)) continue;
        if (di && dj && (this.blockedCell(ci + di, cj) || this.blockedCell(ci, cj + dj))) continue; // не різати кути
        const n = nj * nx + ni; if (closed[n]) continue;
        const ng = gs[c] + (di && dj ? Math.SQRT2 : 1);
        if (ng < gs[n]) { gs[n] = ng; from[n] = c; heap.push(n, ng + h(ni, nj)); }
      }
    }
    if (!found) return null;
    // відновити шлях і згладити (тягнемо «нитку» по прямій видимості)
    const raw = [];
    for (let c = gi; c !== -1 && c !== si; c = from[c]) { const i = c % nx; raw.push({ x: ox + i * cell, z: oz + ((c - i) / nx) * cell }); }
    raw.reverse(); raw[raw.length - 1] = end;
    const out = []; let px = sx, pz = sz, k = 0;
    while (k < raw.length) {
      let far = k;
      for (let m = raw.length - 1; m > k; m--) if (this.lineFree(px, pz, raw[m].x, raw[m].z)) { far = m; break; }
      out.push(raw[far]); px = raw[far].x; pz = raw[far].z; k = far + 1;
    }
    return out;
  }
}

class Heap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(key, pri) {
    const k = this.k, p = this.p; let i = k.length; k.push(key); p.push(pri);
    while (i > 0) { const pa = (i - 1) >> 1; if (p[pa] <= pri) break; k[i] = k[pa]; p[i] = p[pa]; i = pa; }
    k[i] = key; p[i] = pri;
  }
  pop() {
    const k = this.k, p = this.p, top = k[0], lk = k.pop(), lp = p.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && p[c + 1] < p[c]) c++;
        if (p[c] >= lp) break;
        k[i] = k[c]; p[i] = p[c]; i = c;
      }
      k[i] = lk; p[i] = lp;
    }
    return top;
  }
}
