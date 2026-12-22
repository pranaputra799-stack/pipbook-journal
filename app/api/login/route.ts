import { NextResponse } from "next/server";
import { authToken, COOKIE_NAME } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const form = await req.formData();
  const password = String(form.get("password") ?? "");
  const expected = process.env.APP_PASSWORD ?? "";
  const origin = new URL(req.url).origin;

  if (!expected || password !== expected) {
    return NextResponse.redirect(`${origin}/login?err=1`, { status: 303 });
  }

  const res = NextResponse.redirect(`${origin}/`, { status: 303 });
  res.cookies.set(COOKIE_NAME, authToken(expected), {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https"),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
