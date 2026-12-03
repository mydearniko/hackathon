const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const lerp = (a, b, t) => a + (b - a) * t;

export function sampleElevation(elev, lat, lng) {
  const fr = clamp(
    ((elev.north - lat) / (elev.north - elev.south)) * (elev.rows - 1),
    0,
    elev.rows - 1,
  );
  const fc = clamp(
    ((lng - elev.west) / (elev.east - elev.west)) * (elev.cols - 1),
    0,
    elev.cols - 1,
  );
  const r0 = Math.min(elev.rows - 1, Math.floor(fr));
  const c0 = Math.min(elev.cols - 1, Math.floor(fc));
  const r1 = Math.min(elev.rows - 1, r0 + 1);
  const c1 = Math.min(elev.cols - 1, c0 + 1);
  const tr = fr - r0;
  const tc = fc - c0;
  const at = (r, c) => {
    const v = Number(elev.meters[r * elev.cols + c]);
    return Number.isFinite(v) ? v : 0;
  };
  return lerp(
    lerp(at(r0, c0), at(r0, c1), tc),
    lerp(at(r1, c0), at(r1, c1), tc),
    tr,
  );
}
