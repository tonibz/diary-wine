// @ts-nocheck Plain JavaScript on purpose: it is turned into text and run in a Worker, with the image library as an argument.
/**
 * Finds the exact edge of a wine label, starting from a loose outline, and
 * flattens it. Self-contained: it is turned into text and run in a Worker.
 * img: upright photo (ImageData). outline: points as fractions of the photo.
 */
export function cutLabel(cv, img, outline) {
  const owned = [];
  const own = (m) => { owned.push(m); return m; };
  const clip = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const quantile = (a, q) => { const p = (a.length - 1) * q, i = Math.floor(p); return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (p - i); };
  const val = (p, x) => p.reduce((s, c) => s * x + c, 0);

  /** Least squares polynomial, centred for stability. Highest power first. */
  function polyfit(t, v, keep, deg) {
    let m = 0, n = 0;
    for (let i = 0; i < t.length; i++) if (keep[i]) { m += t[i]; n++; }
    m /= n;
    const k = deg + 1, A = Array.from({ length: k }, () => new Float64Array(k + 1));
    for (let i = 0; i < t.length; i++) {
      if (!keep[i]) continue;
      const x = (t[i] - m) / 100, pw = [1, x, x * x];
      for (let r = 0; r < k; r++) { for (let c = 0; c < k; c++) A[r][c] += pw[r] * pw[c]; A[r][k] += pw[r] * v[i]; }
    }
    for (let i = 0; i < k; i++) {
      let p = i;
      for (let r = i + 1; r < k; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]];
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (let r = 0; r < k; r++) { if (r === i) continue; const f = A[r][i] / A[i][i]; for (let c = i; c <= k; c++) A[r][c] -= f * A[i][c]; }
    }
    const c0 = A[0][k] / A[0][0], c1 = A[1][k] / A[1][1] / 100, c2 = deg === 2 ? A[2][k] / A[2][2] / 1e4 : 0;
    return deg === 1 ? [c1, c0 - c1 * m] : [c2, c1 - 2 * c2 * m, c0 - c1 * m + c2 * m * m];
  }
  function robust(t, v, deg) {
    let keep = t.map(() => true), p = null;
    for (let it = 0; it < 6; it++) {
      if (keep.filter(Boolean).length < deg + 3) return null;
      p = polyfit(t, v, keep, deg);
      if (!p) return null;
      const r = t.map((x, i) => Math.abs(v[i] - val(p, x)));
      const lim = Math.max(3, 1.5 * median(r.filter((_, i) => keep[i])) + 2);
      keep = r.map((x) => x < lim);
    }
    return [p, keep.filter(Boolean).length / keep.length];
  }

  const started = performance.now();
  try {
    // --- small working copy
    const W0 = img.width, H0 = img.height, sc = Math.min(1, 400 / W0);
    const src = own(cv.matFromImageData(img)), full = own(new cv.Mat());
    cv.cvtColor(src, full, cv.COLOR_RGBA2RGB);
    const gw = Math.round(W0 * sc), gh = Math.round(H0 * sc), N = gw * gh;
    const G = own(new cv.Mat());
    cv.resize(full, G, new cv.Size(gw, gh), 0, 0, cv.INTER_AREA);
    const Gb = own(new cv.Mat()), labM = own(new cv.Mat()), gM = own(new cv.Mat());
    cv.bilateralFilter(G, Gb, 7, 30, 7);
    cv.cvtColor(G, labM, cv.COLOR_RGB2Lab);
    const labF = own(new cv.Mat());
    labM.convertTo(labF, cv.CV_32F);
    cv.GaussianBlur(labF, gM, new cv.Size(0, 0), 1.3);
    const lab = labF.data32F.slice(), g = gM.data32F.slice();
    const z = outline.map(([x, y]) => [x * gw, y * gh]);

    const blank = (v = 0) => { const m = own(new cv.Mat(gh, gw, cv.CV_8UC1)); m.data.fill(v); return m; };
    function drop(m) { m.delete(); owned.splice(owned.indexOf(m), 1); }
    function polyMask(points) {
      const m = blank(), q = cv.matFromArray(points.length, 1, cv.CV_32SC2, points.flatMap(([x, y]) => [Math.trunc(x), Math.trunc(y)]));
      const v = new cv.MatVector();
      v.push_back(q);
      cv.fillPoly(m, v, new cv.Scalar(1));
      const out = m.data.slice();
      drop(m); q.delete(); v.delete();
      return out;
    }
    const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < N; k++) { if (a[k] & b[k]) i++; if (a[k] | b[k]) u++; } return i / Math.max(1, u); };
    const CP = polyMask(z);

    // --- a box well inside the outline stands for the label's text
    const xs = z.map((p) => p[0]), ys = z.map((p) => p[1]);
    const zx0 = Math.min(...xs), zx1 = Math.max(...xs), zy0 = Math.min(...ys), zy1 = Math.max(...ys);
    const b = [zx0 + 0.2 * (zx1 - zx0), zy0 + 0.2 * (zy1 - zy0), zx1 - 0.2 * (zx1 - zx0), zy1 - 0.2 * (zy1 - zy0)];
    const cand = [];

    function fit(K) {
      let y0 = -1, y1 = -1, rowsOn = [];
      const first = new Int32Array(gh).fill(-1), last = new Int32Array(gh).fill(-1), top = new Int32Array(gw).fill(-1), bot = new Int32Array(gw).fill(-1);
      for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (K[y * gw + x]) { if (first[y] < 0) first[y] = x; last[y] = x; if (top[x] < 0) top[x] = y; bot[x] = y; }
      for (let y = 0; y < gh; y++) if (first[y] >= 0) { if (y0 < 0) y0 = y; y1 = y; rowsOn.push(y); }
      if (rowsOn.length < 40) return null;
      const r = [];
      for (let y = Math.trunc(quantile(rowsOn, 0.12)); y < Math.trunc(quantile(rowsOn, 0.88)); y += 2) if (first[y] >= 0) r.push(y);
      if (r.length < 10) return null;
      const L = robust(r, r.map((y) => first[y]), 1), R = robust(r, r.map((y) => last[y]), 1);
      if (!L || !R || Math.abs(L[0][0]) > 0.25 || Math.abs(R[0][0]) > 0.25) return null;
      const ym = (y0 + y1) / 2, a0 = val(L[0], ym), a1 = val(R[0], ym), W = a1 - a0;
      if (W < 40) return null;
      const c = [];
      for (let x = Math.trunc(a0 + 0.07 * W); x < Math.trunc(a1 - 0.07 * W); x += 2) if (x >= 0 && x < gw && top[x] >= 0) c.push(x);
      if (c.length < 12) return null;
      const T = robust(c, c.map((x) => top[x]), 2), B = robust(c, c.map((x) => bot[x]), 2);
      if (!T || !B) return null;
      const corner = (pv, ph) => { let y = ym, x = 0; for (let i = 0; i < 20; i++) { x = clip(val(pv, y), -gw, 2 * gw); y = clip(val(ph, x), -gh, 2 * gh); } return [x, y]; };
      return { c: [corner(L[0], T[0]), corner(R[0], T[0]), corner(R[0], B[0]), corner(L[0], B[0])], pt: T[0], pb: B[0], inl: Math.min(L[1], R[1], T[1], B[1]) };
    }

    const px = (x, y) => 3 * (clip(Math.trunc(y), 0, gh - 1) * gw + clip(Math.trunc(x), 0, gw - 1));
    const diff = (i, j) => Math.hypot(g[i] - g[j], g[i + 1] - g[j + 1], g[i + 2] - g[j + 2]);
    const line = (n, a, c) => Array.from({ length: n }, (_, i) => a + ((c - a) * i) / (n - 1));

    function rate(f, K, iou0) {
      const [tl, tr, br, bl] = f.c, u = line(50, 0, 1);
      const top = u.map((t) => { const x = tl[0] + (tr[0] - tl[0]) * t; return [x, val(f.pt, x)]; });
      const bot = u.map((t) => { const x = bl[0] + (br[0] - bl[0]) * t; return [x, val(f.pb, x)]; });
      const poly = [...top, ...[...bot].reverse()];
      const W = (tr[0] - tl[0] + br[0] - bl[0]) / 2, H = (bl[1] - tl[1] + br[1] - tr[1]) / 2;
      if (!(W >= 0.12 * gw && H >= 0.05 * gh && H <= 4 * W)) return;
      const F = polyMask(poly), same = K ? iou(F, K) : iou0;
      const midY = clip(Math.trunc((b[1] + b[3]) / 2), 0, gh - 1);
      const cov = mean([b[0] + 2, (b[0] + b[2]) / 2, b[2] - 2].map((x) => F[midY * gw + clip(Math.trunc(x), 0, gw - 1)]));
      const con = (P, nx, ny) => mean(P.map(([x, y]) => (diff(px(x + 4 * nx, y + 4 * ny), px(x - 4 * nx, y - 4 * ny)) > 14 ? 1 : 0)));
      const side = (p, q) => line(50, 0.06, 0.94).map((t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      const c = [con(top.slice(3, -3), 0, 1), con(bot.slice(3, -3), 0, 1), con(side(tl, bl), 1, 0), con(side(tr, br), 1, 0)];
      const colour = (Q, k) => { const s = Q.slice(8, -8).map(([x, y]) => px(x, y + k)); return [0, 1, 2].map((ch) => median(s.map((i) => g[i + ch]))); };
      const o1 = Math.max(6, 0.05 * H), above = [colour(top, -o1), colour(top, -2 * o1)], below = [colour(bot, o1), colour(bot, 2 * o1)];
      let glass = Infinity;
      for (const x of above) for (const y of below) glass = Math.min(glass, Math.hypot(0.6 * (x[0] - y[0]), 1.3 * (x[1] - y[1]), 1.3 * (x[2] - y[2])));
      const out = mean(poly.map(([x, y]) => (x < 3 || x > gw - 4 || y < 3 || y > gh - 4 ? 1 : 0)));
      const par = Math.abs(tr[0] - tl[0] - br[0] + bl[0]) / W, skew = Math.max(Math.abs(tr[1] - tl[1]), Math.abs(br[1] - bl[1])) / W;
      const sag = [f.pt[0], f.pb[0]].map((a) => Math.abs((a * W * W) / 4) / W);
      const score = 1.1 * mean(c) + 0.9 * Math.min(...c) + 1.3 * same + 1.4 * cov + 0.5 * f.inl - 1.5 * out - 1.2 * par
        - 1.5 * Math.max(0, skew - 0.12) - 0.8 * Math.max(0, sag[0] - 0.22) - 0.8 * Math.max(0, sag[1] - 0.22)
        + 0.25 * Math.min(1, W / (0.45 * gw)) + 1.5 * (iou(F, CP) - 0.75) - 0.9 * clip((glass - 14) / 40, 0, 1);
      cand.push({ score, f, poly, W, H, glass, same });
    }

    const ellipse = (n) => own(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(n, n)));
    const three = own(cv.Mat.ones(3, 3, cv.CV_8U));
    function add(bits, r) {
      const zed = Math.max(5, Math.trunc(0.07 * (r[2] - r[0]))) | 1;
      const m = blank();
      m.data.set(bits);
      cv.morphologyEx(m, m, cv.MORPH_OPEN, three);
      const big = own(new cv.Mat()), e = ellipse(zed);
      cv.copyMakeBorder(m, big, zed, zed, zed, zed, cv.BORDER_CONSTANT, new cv.Scalar(0));
      cv.morphologyEx(big, big, cv.MORPH_CLOSE, e);
      const roi = big.roi(new cv.Rect(zed, zed, gw, gh)), K = own(roi.clone());
      roi.delete();
      const L = own(new cv.Mat());
      const n = cv.connectedComponents(K, L);
      let done = null;
      if (n >= 2) {
        const cnt = new Float64Array(n), l = L.data32S;
        for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) cnt[l[y * gw + x]]++;
        cnt[0] = 0;
        let best = 0;
        for (let i = 1; i < n; i++) if (cnt[i] > cnt[best]) best = i;
        for (let i = 0; i < N; i++) K.data[i] = l[i] === best ? 1 : 0;
        const cs = new cv.MatVector(), hy = own(new cv.Mat()), S = blank();
        cv.findContours(K, cs, hy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_NONE);
        cv.drawContours(S, cs, -1, new cv.Scalar(1), -1);
        cs.delete();
        done = S.data.slice();
        drop(hy); drop(S);
      }
      drop(m); drop(big); drop(e); drop(K); drop(L);
      if (!done) return;
      const f = fit(done);
      if (f) rate(f, done, 0);
    }
    function grab(mask, r) {
      // Only the open part of the mask and a strip of background round it: the rest is settled.
      let x0 = gw, x1 = 0, y0 = gh, y1 = 0;
      for (let i = 0; i < N; i++) if (mask[i]) { const x = i % gw, y = (i - x) / gw; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      x0 = Math.max(0, x0 - 24); y0 = Math.max(0, y0 - 24); x1 = Math.min(gw, x1 + 25); y1 = Math.min(gh, y1 + 25);
      if (x1 - x0 < 8 || y1 - y0 < 8) return;
      const part = new cv.Rect(x0, y0, x1 - x0, y1 - y0), roi = Gb.roi(part), I = own(roi.clone());
      roi.delete();
      const m = own(new cv.Mat(y1 - y0, x1 - x0, cv.CV_8UC1)), bg = own(new cv.Mat()), fg = own(new cv.Mat());
      for (let y = y0; y < y1; y++) m.data.set(mask.subarray(y * gw + x0, y * gw + x1), (y - y0) * (x1 - x0));
      try {
        cv.grabCut(I, m, new cv.Rect(0, 0, 1, 1), bg, fg, 2, cv.GC_INIT_WITH_MASK);
        const bits = new Uint8Array(N);
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) bits[y * gw + x] = m.data[(y - y0) * (x1 - x0) + x - x0] & 1;
        add(bits, r);
      } catch { /* no usable foreground: this attempt is skipped */ } finally { drop(m); drop(bg); drop(fg); drop(I); }
    }

    /** Clearly good already, or out of time: no more attempts. */
    const sure = () => cand.some((c) => c.score > 5) || performance.now() - started > 6000;

    // --- the loose outline itself, tightened
    const lim = (v, m) => clip(v, 1, m - 2), ox0 = lim(zx0, gw), ox1 = lim(zx1, gw), oy0 = lim(zy0, gh), oy1 = lim(zy1, gh);
    if (ox1 - ox0 > 20 && oy1 - oy0 > 20) {
      const kk = Math.max(3, Math.trunc(0.12 * Math.min(ox1 - ox0, oy1 - oy0))) | 1, kern = own(cv.Mat.ones(kk, kk, cv.CV_8U));
      const c = blank(), e = own(new cv.Mat()), dl = own(new cv.Mat());
      c.data.set(CP);
      cv.erode(c, e, kern);
      cv.dilate(c, dl, kern);
      const rr = [ox0 + 0.2 * (ox1 - ox0), oy0 + 0.2 * (oy1 - oy0), ox1 - 0.2 * (ox1 - ox0), oy1 - 0.2 * (oy1 - oy0)].map(Math.trunc);
      const soft = CP.map((v, i) => (v ? 3 : dl.data[i] ? 2 : 0));
      grab(soft, rr);
      if (!sure()) grab(soft.map((v, i) => (e.data[i] ? 1 : v)), rr);
    }

    // --- main paper colour inside the box (three-colour k-means)
    const r = [Math.trunc(Math.max(0, b[0])), Math.trunc(Math.max(0, b[1])), Math.trunc(Math.min(gw, b[2])), Math.trunc(Math.min(gh, b[3]))];
    const bw = b[2] - b[0], bh = Math.max(b[3] - b[1], 6);
    const inside = [];
    for (let y = r[1]; y < r[3]; y++) for (let x = r[0]; x < r[2]; x++) inside.push(3 * (y * gw + x));
    if (!sure() && inside.length >= 60) {
      const byL = [...inside].sort((i, j) => lab[i] - lab[j]);
      let ce = [0.1, 0.5, 0.9].map((q) => { const i = byL[Math.trunc(q * (byL.length - 1))]; return [lab[i], lab[i + 1], lab[i + 2]]; }), cnt = [0, 0, 0];
      for (let it = 0; it < 20; it++) {
        const s = ce.map(() => [0, 0, 0]);
        cnt = [0, 0, 0];
        for (const i of inside) {
          let k = 0, bd = Infinity;
          for (let j = 0; j < 3; j++) { const d = (lab[i] - ce[j][0]) ** 2 + (lab[i + 1] - ce[j][1]) ** 2 + (lab[i + 2] - ce[j][2]) ** 2; if (d < bd) { bd = d; k = j; } }
          cnt[k]++; s[k][0] += lab[i]; s[k][1] += lab[i + 1]; s[k][2] += lab[i + 2];
        }
        let move = 0;
        ce = ce.map((c, j) => { if (!cnt[j]) return c; const n = s[j].map((v) => v / cnt[j]); move = Math.max(move, Math.hypot(n[0] - c[0], n[1] - c[1], n[2] - c[2])); return n; });
        if (move < 1) break;
      }
      const dom = ce[cnt.indexOf(Math.max(...cnt))], d = new Float32Array(N);
      for (let i = 0; i < N; i++) d[i] = Math.hypot(0.7 * (g[3 * i] - dom[0]), 1.4 * (g[3 * i + 1] - dom[1]), 1.4 * (g[3 * i + 2] - dom[2]));

      const X0 = Math.trunc(Math.max(2, b[0] - 0.45 * bw - 8)), X1 = Math.trunc(Math.min(gw - 2, b[2] + 0.45 * bw + 8));
      const ey = 0.9 * Math.max(bh, 0.4 * bw) + 8, Y0 = Math.trunc(Math.max(2, b[1] - ey)), Y1 = Math.trunc(Math.min(gh - 2, b[3] + ey));
      const pxx = Math.trunc(0.06 * bw), pyy = Math.trunc(0.05 * bh), base = new Uint8Array(N);
      const box = (x0, y0, x1, y1, v) => { for (let y = Math.max(0, y0); y < Math.min(gh, y1); y++) base.fill(v, y * gw + Math.max(0, x0), y * gw + Math.min(gw, x1)); };
      box(X0, Y0, X1, Y1, 2);
      box(r[0] - pxx, r[1] - pyy, r[2] + pxx, r[3] + pyy, 3);
      for (let i = 0; i < N; i++) if (d[i] < 14 && base[i] === 3) base[i] = 1;
      grab(base, r);
      if (!sure()) grab(base.map((v, i) => (d[i] < 30 && v === 2 ? 3 : v)), r);
    }

    // --- a cut that stops half way: slide the top up, or the bottom down, to the other strong edges
    for (const c of [...cand].sort((p, q) => q.score - p.score).slice(0, 4)) {
      if (c.glass < 18) continue;
      const [tl, tr, br, bl] = c.f.c;
      // Down only for a band of another colour: bottle glass above, but not below, and below once moved.
      for (const way of c.glass > 40 ? [-1, 1] : [-1]) {
        const [l, r, ol, or] = way < 0 ? [tl, tr, bl, br] : [bl, br, tl, tr], edge = way < 0 ? c.f.pt : c.f.pb;
        const X = line(60, 0.06, 0.94).map((t) => l[0] + (r[0] - l[0]) * t), Y = X.map((x) => val(edge, x));
        const n = Math.trunc(Math.min(1.8 * c.W, gh)), I = new Float32Array(n);
        for (let k = 0; k < n; k++) I[k] = mean(X.map((x, i) => (diff(px(x, Y[i] + way * k - 4), px(x, Y[i] + way * k + 4)) > 12 ? 1 : 0)));
        const peaks = [];
        for (let k = 8; k < n - 1 && peaks.length < 5; k++) if (I[k] > 0.55 && I[k] === Math.max(...I.slice(Math.max(0, k - 9), k + 10))) peaks.push(k);
        for (const k of peaks) {
          const moved = [...edge], mv = (a, q) => [a[0] + ((a[0] - q[0]) / Math.max(1, Math.abs(a[1] - q[1]))) * k, a[1] + way * k];
          moved[2] += way * k;
          const L = mv(l, ol), R = mv(r, or);
          moved[2] += (L[1] - val(moved, L[0]) + R[1] - val(moved, R[0])) / 2;
          L[1] = val(moved, L[0]);
          R[1] = val(moved, R[0]);
          const before = cand.length;
          rate(way < 0 ? { c: [L, R, br, bl], pt: moved, pb: c.f.pb, inl: c.f.inl } : { c: [tl, tr, R, L], pt: c.f.pt, pb: moved, inl: c.f.inl }, null, c.same * 0.98);
          if (way > 0 && cand.length > before && cand[cand.length - 1].glass > 14) cand.pop();
        }
      }
    }
    if (!cand.length) return { score: 0 };

    // --- flatten the best one
    const best = cand.reduce((a, c) => (c.score > a.score ? c : a)), [tl, tr, br, bl] = best.f.c;
    const WW = 420, HH = Math.trunc(clip((WW * best.H) / best.W / 1.08, 100, 1000)), th = 1.6;
    const mx = own(new cv.Mat(HH, WW, cv.CV_32FC1)), my = own(new cv.Mat(HH, WW, cv.CV_32FC1));
    for (let x = 0; x < WW; x++) {
      const un = 0.015 + 0.97 * (0.5 + (0.5 * Math.sin((x / (WW - 1) - 0.5) * th)) / Math.sin(th / 2));
      const xt = tl[0] + (tr[0] - tl[0]) * un, xb = bl[0] + (br[0] - bl[0]) * un, yt = val(best.f.pt, xt), yb = val(best.f.pb, xb);
      for (let y = 0; y < HH; y++) {
        const v = 0.015 + (0.97 * y) / (HH - 1);
        mx.data32F[y * WW + x] = (xt * (1 - v) + xb * v) / sc;
        my.data32F[y * WW + x] = (yt * (1 - v) + yb * v) / sc;
      }
    }
    const flat = own(new cv.Mat());
    cv.remap(src, flat, mx, my, cv.INTER_CUBIC, cv.BORDER_REPLICATE, new cv.Scalar(0, 0, 0, 255));
    // --- how sharp it is: fine detail against coarse detail, at one fixed size
    const gray = own(new cv.Mat()), small = own(new cv.Mat()), f32 = own(new cv.Mat()), b1 = own(new cv.Mat()), b4 = own(new cv.Mat());
    cv.cvtColor(flat, gray, cv.COLOR_RGBA2GRAY);
    cv.resize(gray, small, new cv.Size(210, Math.trunc(HH / 2)), 0, 0, cv.INTER_AREA);
    small.convertTo(f32, cv.CV_32F);
    cv.GaussianBlur(f32, b1, new cv.Size(0, 0), 1);
    cv.GaussianBlur(f32, b4, new cv.Size(0, 0), 4);
    let fine = 0, coarse = 0;
    for (let i = 0; i < f32.data32F.length; i++) { fine += Math.abs(f32.data32F[i] - b1.data32F[i]); coarse += Math.abs(f32.data32F[i] - b4.data32F[i]); }
    const sharp = fine / Math.max(1, coarse);
    return { sharp, score: best.score, width: WW, height: HH, data: new Uint8ClampedArray(flat.data), poly: best.poly.map(([x, y]) => [x / gw, y / gh]) };
  } finally {
    for (const m of owned.reverse()) m.delete();
  }
}
