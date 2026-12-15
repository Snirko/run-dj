// Tempo estimate from mono float PCM: spectral-flux onset curve, then autocorrelation scored over several beats.
const N = 512, HOP = 128;

function fftMag(re, im) {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1, step = -2 * Math.PI / len;
    for (let k = 0; k < half; k++) {
      const c = Math.cos(step * k), s = Math.sin(step * k);
      for (let i = k; i < N; i += len) {
        const b = i + half, xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[i] - xr; im[b] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

function detectBpm(pcm, rate) {
  const fps = rate / HOP, frames = Math.floor((pcm.length - N) / HOP);
  if (frames < fps * 8) return null;
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const re = new Float64Array(N), im = new Float64Array(N);
  let prev = new Float64Array(N / 2), cur = new Float64Array(N / 2);
  const onset = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = pcm[f * HOP + i] * win[i]; im[i] = 0; }
    fftMag(re, im);
    let flux = 0;
    for (let k = 1; k < N / 2; k++) {
      cur[k] = Math.log1p(20 * Math.hypot(re[k], im[k]));
      if (f && cur[k] > prev[k]) flux += cur[k] - prev[k];
    }
    onset[f] = flux;
    [prev, cur] = [cur, prev];
  }
  // subtract a one-second moving average so only the peaks count
  const w = Math.round(fps / 2), env = new Float64Array(frames);
  const sum = new Float64Array(frames + 1);
  for (let i = 0; i < frames; i++) sum[i + 1] = sum[i] + onset[i];
  for (let i = 0; i < frames; i++) {
    const a = Math.max(0, i - w), b = Math.min(frames, i + w + 1);
    env[i] = Math.max(0, onset[i] - (sum[b] - sum[a]) / (b - a));
  }
  const maxLag = Math.min(frames >> 1, Math.ceil(fps * 60 / 65 * 24));
  const acf = new Float64Array(maxLag + 2);
  for (let l = 0; l < acf.length; l++) {
    let s = 0;
    for (let i = l; i < frames; i++) s += env[i] * env[i - l];
    acf[l] = s / (frames - l);
  }
  if (!(acf[0] > 0)) return null;
  const at = x => { const i = Math.floor(x); return i + 1 < acf.length ? acf[i] + (acf[i + 1] - acf[i]) * (x - i) : null; };
  const score = (bpm, beats) => {
    let s = 0, n = 0;
    for (let m = 1; m <= beats; m++) { const v = at(m * fps * 60 / bpm); if (v === null) break; s += v; n++; }
    return n ? s / n : 0;
  };
  let best = 0, top = -1;
  for (let b = 70; b <= 190; b += 0.25) {
    const prior = Math.exp(-0.5 * (Math.log2(b / 125) / 0.9) ** 2);
    const v = score(b, 8) * prior;
    if (v > top) { top = v; best = b; }
  }
  // Off-beat hats make a fast song look periodic at 2/3 of its tempo too; a truly slower song scores low at 3/2.
  if (best * 1.5 <= 190) {
    let up = 0, upAt = 0;
    for (let b = best * 1.5 - 1; b <= best * 1.5 + 1; b += 0.1) { const v = score(b, 8); if (v > up) { up = v; upAt = b; } }
    if (up > 0.85 * score(best, 8)) best = upAt;
  }
  let fine = best; top = -1;
  for (let b = best - 1.5; b <= best + 1.5; b += 0.02) { const v = score(b, 24); if (v > top) { top = v; fine = b; } }
  return Math.round(fine * 10) / 10;
}
if (typeof module !== 'undefined') module.exports = { detectBpm };
