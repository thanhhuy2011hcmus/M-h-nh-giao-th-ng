const intFmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });
const pctFmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const kmFmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** 1047 → "1.047" */
export const fmtInt = (n: number): string => intFmt.format(n);
/** 83.43 → "83,43%" */
export const fmtPct = (n: number): string => `${pctFmt.format(n)}%`;
/** 10612 m → "10,6 km" */
export const fmtKm = (m: number): string => `${kmFmt.format(m / 1000)} km`;

const kmhFmt = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
/** 23.456 → "23,5 km/h" (chỉ làm tròn khi hiển thị). */
export const fmtKmh = (v: number): string => `${kmhFmt.format(v)} km/h`;

export const fmtDate = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};
