import fs from "node:fs";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

/** Sajikan foto dari data/uploads. Nama file dibatasi supaya tidak bisa keluar folder. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  const safe = path.basename(decodeURIComponent(name));
  const file = path.join(process.cwd(), "data", "uploads", safe);
  if (!fs.existsSync(file)) {
    return new Response("Foto tidak ditemukan", { status: 404 });
  }
  const type = TYPES[path.extname(safe).toLowerCase()] ?? "application/octet-stream";
  const body = new Uint8Array(fs.readFileSync(file));
  return new Response(body, {
    headers: { "Content-Type": type, "Cache-Control": "public, max-age=31536000, immutable" },
  });
}
