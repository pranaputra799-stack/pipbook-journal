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
