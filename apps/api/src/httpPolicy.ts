import type { RequestHandler } from "express";

export const responseHeaders: RequestHandler = (_req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(self), microphone=(self), geolocation=()",
    "Cross-Origin-Resource-Policy": "same-origin"
  });
  next();
};

export function writePolicy(configured = process.env.ORIGIN): RequestHandler {
  let origin: string | undefined;
  if (configured) {
    const url = new URL(configured);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        url.pathname !== "/" || url.search || url.hash) {
      throw new Error("ORIGIN must be an HTTP(S) origin without credentials, path, query or fragment.");
    }
    origin = url.origin;
  }
  return (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();

    // Native clients may have neither browser header. Session and role checks still apply.
    const site = req.get("sec-fetch-site");
    const source = req.get("origin");
    const expected = origin ?? req.protocol + "://" + req.get("host");
    if ((site !== undefined && site !== "same-origin") ||
        (source !== undefined && source !== expected)) {
      res.status(403).json({ error: "Use the StreamX site to submit this request." });
      return;
    }
    next();
  };
}
