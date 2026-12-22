export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string }>;
}) {
  const sp = await searchParams;

  return (
    <div style={{ maxWidth: 360, margin: "12vh auto 0" }}>
      <h1>Pipbook</h1>
      <p className="sub" style={{ marginBottom: 18 }}>
        Masukkan password untuk membuka jurnal.
      </p>
      {sp.err ? <div className="banner warn">Password salah.</div> : null}
      <form action="/api/login" method="post" className="card">
        <div className="field">
          <label>Password</label>
          <input name="password" type="password" autoFocus required />
        </div>
        <button className="primary" type="submit">
          Masuk
        </button>
      </form>
    </div>
  );
}
