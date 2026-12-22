export function EquityChart({ points }: { points: { balance: number }[] }) {
  if (points.length < 2) {
    return <div className="empty">Belum ada data. Tambah atau import trade dulu.</div>;
  }
  const W = 900;
  const H = 220;
  const pad = 8;
  const values = points.map((p) => p.balance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const x = (i: number) => pad + (i * (W - pad * 2)) / (points.length - 1);
  const y = (v: number) => pad + ((max - v) / span) * (H - pad * 2);

  const line = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.balance).toFixed(1)}`).join(" ");
  const area = `${line} L${x(points.length - 1).toFixed(1)},${H - pad} L${x(0).toFixed(1)},${H - pad} Z`;
  const last = values[values.length - 1];
  const up = last >= values[0];
  const color = up ? "#35d07f" : "#f4685e";

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Kurva ekuitas">
      <defs>
        <linearGradient id="eqfill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.5, 1].map((f) => (
        <line
          key={f}
          x1={pad}
          x2={W - pad}
          y1={pad + f * (H - pad * 2)}
          y2={pad + f * (H - pad * 2)}
          stroke="#1e2a3d"
          strokeDasharray="4 6"
        />
      ))}
      <path d={area} fill="url(#eqfill)" />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}
