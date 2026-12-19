// GRS80 inverse, regional distances only.
export function vincenty(y: number, x: number, v: number, u: number) {
  const a = 6378137,
    f = 1 / 298.257222101,
    b = a * (1 - f),
    rad = Math.PI / 180;
  const p = Math.atan((1 - f) * Math.tan(y * rad)),
    q = Math.atan((1 - f) * Math.tan(v * rad)),
    L = (u - x) * rad;
  const s = Math.sin(p),
    c = Math.cos(p),
    t = Math.sin(q),
    h = Math.cos(q);
  let l = L;
  for (let i = 0; i < 100; i++) {
    const sin = Math.hypot(h * Math.sin(l), c * t - s * h * Math.cos(l)),
      cos = s * t + c * h * Math.cos(l);
    if (!sin) return 0;
    const sigma = Math.atan2(sin, cos),
      alpha = (c * h * Math.sin(l)) / sin,
      k = 1 - alpha ** 2,
      z = k ? cos - (2 * s * t) / k : 0,
      C = (f / 16) * k * (4 + f * (4 - 3 * k));
    const next =
      L +
      (1 - C) * f * alpha * (sigma + C * sin * (z + C * cos * (2 * z * z - 1)));
    if (Math.abs(l - next) < 1e-14) {
      const r = (k * (a * a - b * b)) / (b * b),
        A = 1 + (r / 16384) * (4096 + r * (-768 + r * (320 - 175 * r))),
        B = (r / 1024) * (256 + r * (-128 + r * (74 - 47 * r)));
      return (
        b *
        A *
        (sigma -
          B *
            sin *
            (z +
              (B / 4) *
                (cos * (2 * z * z - 1) -
                  (B / 6) * z * (4 * sin * sin - 3) * (4 * z * z - 3))))
      );
    }
    l = next;
  }
  throw Error("Vincenty convergence");
}
