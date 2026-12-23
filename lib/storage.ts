import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "charts";

const globalForSb = globalThis as unknown as { __sb?: SupabaseClient };

function admin() {
  if (!globalForSb.__sb) {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error("SUPABASE_URL atau SUPABASE_SECRET_KEY belum diisi");
    globalForSb.__sb = createClient(url, key, { auth: { persistSession: false } });
  }
  return globalForSb.__sb;
}

async function ensureBucket() {
  const sb = admin();
  const { data } = await sb.storage.getBucket(BUCKET);
  if (!data) {
    await sb.storage.createBucket(BUCKET, { public: true, fileSizeLimit: "5MB" });
  }
}

/** Unggah foto chart, kembalikan URL publik. */
export async function uploadChart(body: Buffer, name: string) {
  const sb = admin();
  const put = () =>
    sb.storage.from(BUCKET).upload(name, body, {
      contentType: "image/webp",
      upsert: true,
    });

  let { error } = await put();
  if (error && /bucket/i.test(error.message)) {
    await ensureBucket();
    ({ error } = await put());
  }
  if (error) throw new Error(`upload gagal: ${error.message}`);
  const { data } = sb.storage.from(BUCKET).getPublicUrl(name);
  return data.publicUrl;
}

/** Hapus semua foto chart di bucket (dipakai fitur hapus semua data). */
export async function deleteAllCharts() {
  try {
    const sb = admin();
    const names: string[] = [];
    // Ambil bertahap kalau file banyak.
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await sb.storage.from(BUCKET).list("", { limit: 1000, offset });
      if (error) break;
      const batch = (data ?? []).filter((f) => f.name);
      for (const f of batch) names.push(f.name);
      if (batch.length < 1000) break;
    }
    for (let i = 0; i < names.length; i += 100) {
      await sb.storage.from(BUCKET).remove(names.slice(i, i + 100));
    }
    return names.length;
  } catch (e) {
    console.error("hapus foto gagal:", (e as Error).message);
    return 0;
  }
}
