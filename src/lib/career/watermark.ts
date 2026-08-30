import { getOrigin } from "../appUrl";

/**
 * What the free preview's watermark says.
 *
 * Resolved on the server from the configured origin rather than read from
 * `window.location` in the browser, for two reasons. The obvious one is
 * hydration: a value that differs between the server render and the first
 * client render produces a mismatch on a page whose whole job is to look
 * considered. The second matters more commercially — somebody screenshotting
 * their preview from a Vercel preview deployment should not end up circulating
 * an image stamped with a deployment hostname.
 *
 * The mark is deliberately the bare host. It has to survive a JPEG, read at a
 * glance in a screenshot, and work in both reading directions, and a longer
 * sentence fails all three once it is tiled at low contrast.
 */
export function previewWatermarkLabel(): string {
  try {
    const { host } = new URL(getOrigin());
    // localhost during development would tile "PREVIEW · localhost:3000",
    // which is noise. The word alone still marks the capture.
    if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return "PREVIEW";
    return `PREVIEW · ${host}`;
  } catch {
    return "PREVIEW";
  }
}
