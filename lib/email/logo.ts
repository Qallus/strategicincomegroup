// The SIG logo in every email.
//
// Logos must be absolute PNG links (email clients ignore relative paths and most strip SVG).
// They're served from the app's own host, which always has /brand: the main domain doesn't
// serve these files yet, so a strategicincomegroup.com/brand link shows a broken image.

export const EMAIL_ASSET_BASE = (process.env.NEXT_PUBLIC_EMAIL_ASSET_URL || "https://app.strategicincomegroup.com").replace(/\/$/, "");

/** white = for navy backgrounds; navy = for white backgrounds. The files are 840 × 171. */
export const emailLogoUrl = (variant: "white" | "navy" = "navy") => `${EMAIL_ASSET_BASE}/brand/${variant === "white" ? "sig-logo-white.png" : "sig-logo.png"}`;

export function emailLogoImg(variant: "white" | "navy" = "navy", width = 200, align: "left" | "center" = "left") {
  const height = Math.round((width * 171) / 840);
  return `<img src="${emailLogoUrl(variant)}" width="${width}" height="${height}" alt="Strategic Income Group" style="display:block;width:${width}px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;${align === "center" ? "margin:0 auto;" : ""}" />`;
}

const HAS_LOGO = /\/brand\/sig-(logo|mark)/i;
// Links that point the logo at a host that doesn't serve it.
const BROKEN_BASE = /(https?:)?\/\/(www\.)?strategicincomegroup\.com\/brand\//gi;

/**
 * Every outgoing email carries the logo. Fixes logo links on the wrong host, and adds a logo
 * bar to an email that has none: at the top of <body> for a full page, or around a fragment.
 */
export function withEmailLogo(html: string): string {
  const fixed = html.replace(BROKEN_BASE, `${EMAIL_ASSET_BASE}/brand/`).replace(/(src=["'])\/brand\//gi, `$1${EMAIL_ASSET_BASE}/brand/`);
  if (HAS_LOGO.test(fixed)) return fixed;
  const bar = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td style="padding:20px 24px 12px">${emailLogoImg("navy", 180)}</td></tr></table>`;
  const body = /<body[^>]*>/i.exec(fixed);
  if (body) return fixed.slice(0, body.index + body[0].length) + bar + fixed.slice(body.index + body[0].length);
  return `${bar}<div style="max-width:600px;margin:0 auto;padding:0 24px 24px">${fixed}</div>`;
}
