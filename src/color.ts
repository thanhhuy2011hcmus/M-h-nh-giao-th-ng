/**
 * Thang màu liên tục cho tỷ lệ bản ghi ùn tắc (quy ước trực quan, không phải phân loại chính thức).
 * Miền cố định 25–85% bao trọn 10 giá trị của B6; màu đi từ hổ phách → cam → đỏ gạch.
 */
export const RATE_DOMAIN: [number, number] = [25, 85];

const STOPS: Array<[number, [number, number, number]]> = [
  [0.0, [0xe8, 0xb8, 0x6a]],
  [0.45, [0xe8, 0x83, 0x48]],
  [1.0, [0xd8, 0x43, 0x3a]],
];

export function rateToRgb(ratePct: number): [number, number, number] {
  const [lo, hi] = RATE_DOMAIN;
  const t = Math.min(1, Math.max(0, (ratePct - lo) / (hi - lo)));
  for (let i = 0; i < STOPS.length - 1; i++) {
    const [t0, c0] = STOPS[i];
    const [t1, c1] = STOPS[i + 1];
    if (t <= t1) {
      const k = (t - t0) / (t1 - t0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k)) as [number, number, number];
    }
  }
  return STOPS[STOPS.length - 1][1];
}

export function rateToHex(ratePct: number): string {
  return '#' + rateToRgb(ratePct).map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Gradient CSS cho chú giải, cùng điểm dừng với thang màu. */
export function legendGradientCss(): string {
  return `linear-gradient(90deg, ${STOPS.map(([t, c]) => `rgb(${c.join(',')}) ${Math.round(t * 100)}%`).join(', ')})`;
}
