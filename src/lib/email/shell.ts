import { escapeHtml } from "./template";

/**
 * The shared transactional email shell.
 *
 * Inline-styled table HTML because that is what survives Outlook and Gmail.
 * Every lifecycle email in the product renders through here so they are
 * visually one family, and so a change to the container is a change in one
 * place rather than seven.
 *
 * No CV content is ever embedded. These emails carry a sentence, a link and
 * nothing else — the analysis stays behind the report token.
 */

export interface EmailShellInput {
  locale: "en" | "ar";
  subject: string;
  preheader: string;
  greeting: string;
  /** Body paragraphs, in order. Plain text; escaped on the way in. */
  paragraphs: string[];
  cta?: { label: string; url: string };
  footerNote: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";

export function renderEmail(input: EmailShellInput): RenderedEmail {
  const dir = input.locale === "ar" ? "rtl" : "ltr";
  const align = input.locale === "ar" ? "right" : "left";

  const paragraphs = input.paragraphs
    .map(
      (paragraph) =>
        `<div style="font:400 15px/1.65 ${FONT};color:#424a5f;padding-top:14px;">${escapeHtml(
          paragraph,
        )}</div>`,
    )
    .join("");

  // The URL is escaped as HTML rather than trusted: it is built from
  // configuration and a token, and an unescaped attribute is an injection.
  const safeUrl = input.cta ? escapeHtml(input.cta.url) : null;

  const ctaBlock =
    input.cta && safeUrl
      ? `<tr><td style="padding:28px 32px 0 32px;" align="center">
        <a href="${safeUrl}" style="display:inline-block;background:#0f1219;color:#ffffff;text-decoration:none;font:600 15px/1 ${FONT};padding:16px 28px;border-radius:10px;">
          ${escapeHtml(input.cta.label)}
        </a>
      </td></tr>
      <tr><td style="padding:16px 32px 0 32px;" align="center">
        <div style="font:400 12px/1.6 ${FONT};color:#8591aa;word-break:break-all;">
          <a href="${safeUrl}" style="color:#65728e;">${safeUrl}</a>
        </div>
      </td></tr>`
      : "";

  const html = `<!doctype html>
<html lang="${input.locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(input.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f8f9fb;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(input.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f9fb;padding:32px 16px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e6e9ef;border-radius:16px;" dir="${dir}">
      <tr><td style="padding:32px 32px 0 32px;" align="${align}">
        <div style="font:600 12px/1 ${FONT};letter-spacing:.12em;text-transform:uppercase;color:#65728e;">
          CV Intelligence
        </div>
        <div style="font:400 16px/1.6 ${FONT};color:#0f1219;padding-top:20px;">
          ${escapeHtml(input.greeting)}
        </div>
        ${paragraphs}
      </td></tr>
      ${ctaBlock}
      <tr><td style="padding:28px 32px 32px 32px;" align="${align}">
        <div style="height:1px;background:#e6e9ef;margin-bottom:18px;"></div>
        <div style="font:400 12px/1.6 ${FONT};color:#8591aa;">
          ${escapeHtml(input.footerNote)}
        </div>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    input.greeting,
    "",
    ...input.paragraphs,
    ...(input.cta ? ["", `${input.cta.label}: ${input.cta.url}`] : []),
    "",
    input.footerNote,
  ].join("\n");

  return { subject: input.subject, html, text };
}
