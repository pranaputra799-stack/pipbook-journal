export default function Loading() {
  return (
    <>
      <div className="page-head">
        <div style={{ width: "100%", maxWidth: 320 }}>
          <div className="skeleton" style={{ height: 26, width: "55%", marginBottom: 8 }} />
          <div className="skeleton" style={{ height: 14, width: "85%" }} />
        </div>
      </div>
      <div className="grid cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="card">
            <div className="skeleton" style={{ height: 12, width: "45%", marginBottom: 12 }} />
            <div className="skeleton" style={{ height: 26, width: "70%" }} />
          </div>
        ))}
      </div>
      <div className="card">
        <div className="skeleton" style={{ height: 16, width: "30%", marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 200, width: "100%" }} />
      </div>
    </>
  );
}
