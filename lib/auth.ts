import { createHash } from "node:crypto";

export const COOKIE_NAME = "pipbook_auth";

export function authToken(password: string) {
  return createHash("sha256").update(`pipbook:${password}`).digest("hex");
}

/** Bandingkan cookie dengan password yang di-set di env. */
export function checkCookie(value: string | undefined) {
  const pass = process.env.APP_PASSWORD;
  if (!pass) return true; // tanpa APP_PASSWORD, web terbuka (mode lokal)
  return value === authToken(pass);
}
