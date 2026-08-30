/**
 * The avatar plate.
 *
 * Where a portrait would go. The profile carries no photograph, and
 * generating a face — or dropping in a stock one — would put a fabrication in
 * the most visible position on the artifact, next to the person's real name.
 * Initials on a hue derived from their own name instead: personal, obviously
 * a placeholder, and impossible to mistake for a claim.
 */
export function Monogram({
  initials,
  hue,
  size = 88,
  className = "",
}: {
  initials: string | null;
  hue: number;
  size?: number;
  className?: string;
}) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.36),
        letterSpacing: "0.02em",
        backgroundImage: `linear-gradient(140deg, hsl(${hue} 62% 58%), hsl(${(hue + 38) % 360} 58% 44%))`,
      }}
      aria-hidden={initials ? undefined : true}
    >
      {initials ?? ""}
    </div>
  );
}
