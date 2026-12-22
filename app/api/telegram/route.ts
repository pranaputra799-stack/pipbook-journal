import { NextResponse } from "next/server";
import { handleUpdate } from "@/lib/bot";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const url = new URL(req.url);
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  if (secret && url.searchParams.get("secret") !== secret) {
    return new NextResponse("forbidden", { status: 403 });
  }
  let update: unknown;
  try {
    update = await req.json();
  } catch {
    return new NextResponse("bad request", { status: 400 });
  }
  try {
    await handleUpdate(update as never);
  } catch (e) {
    console.error("update gagal:", (e as Error).message);
  }
  return NextResponse.json({ ok: true });
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "pipbook telegram webhook" });
}
