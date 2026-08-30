import type { GraphicStyle } from "@/lib/career/visualTheme";

/**
 * The abstract art on a person's identity cards.
 *
 * The reference Bento gets most of its richness from photography, and we have
 * almost none: one profile picture at best, no project imagery, and a hard
 * rule against dropping in stock. Procedural graphics are the honest answer.
 * A network field behind a telecom engineer's name is decoration derived from
 * their own evidenced domain — it asserts nothing about them, and it cannot
 * be mistaken for a photograph of their workplace.
 *
 * Every layout is deterministic from a seed, so the same person's card is the
 * same card on every visit. Nothing here is animated on the main thread; the
 * only motion is a slow CSS drift on the container, which reduced motion
 * removes.
 */

export function CareerGraphic({
  style,
  seed,
  className = "",
  opacity = 1,
}: {
  style: GraphicStyle;
  /** Any stable per-person string. Same seed, same picture. */
  seed: string;
  className?: string;
  opacity?: number;
}) {
  return (
    <svg
      viewBox="0 0 400 400"
      preserveAspectRatio="xMidYMid slice"
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
      style={{ opacity }}
      aria-hidden="true"
      focusable="false"
    >
      {style === "network" && <Network seed={seed} />}
      {style === "grid" && <Grid seed={seed} />}
      {style === "structure" && <Structure seed={seed} />}
      {style === "constellation" && <Constellation seed={seed} />}
      {style === "waves" && <Waves seed={seed} />}
    </svg>
  );
}

/* -------------------------------------------------------------------------- */
/* Seeded randomness                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Mulberry32. Small, fast, and — the only property that matters here —
 * identical on the server and in the browser, so the graphic does not change
 * shape at hydration.
 *
 * The generator is created *inside* each field component rather than once in
 * the parent and passed down. That is not a style preference. A generator is
 * stateful, so handing one to a child as a prop makes the child's render
 * impure: React double-invokes render functions in development and may
 * re-invoke them at any time, and the second call continues the sequence
 * instead of restarting it. That produced a different picture on the client
 * than the server, which failed hydration and — because the whole subtree was
 * then regenerated mid-animation — left half the showroom's cards stuck at
 * opacity zero. Seeding per component keeps every render idempotent.
 */
function makeRandom(seed: string): () => number {
  let state = 1779033703;
  for (let index = 0; index < seed.length; index += 1) {
    state = Math.imul(state ^ seed.charCodeAt(index), 3432918353);
    state = (state << 13) | (state >>> 19);
  }

  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* -------------------------------------------------------------------------- */
/* Fields                                                                     */
/* -------------------------------------------------------------------------- */

/** Telecom, IT, software: nodes and the links between them. */
function Network({ seed }: { seed: string }) {
  const rand = makeRandom(seed);

  const nodes = Array.from({ length: 26 }, () => ({
    x: rand() * 400,
    y: rand() * 400,
    r: 1.2 + rand() * 2.6,
  }));

  // Each node links to its two nearest neighbours. A distance threshold alone
  // leaves orphans on sparse draws, which reads as a bug rather than a field.
  const links: Array<[number, number]> = [];
  nodes.forEach((node, index) => {
    const ranked = nodes
      .map((other, otherIndex) => ({
        otherIndex,
        distance: Math.hypot(other.x - node.x, other.y - node.y),
      }))
      .filter((entry) => entry.otherIndex !== index)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 2);

    for (const entry of ranked) {
      const pair: [number, number] =
        index < entry.otherIndex ? [index, entry.otherIndex] : [entry.otherIndex, index];
      if (!links.some(([a, b]) => a === pair[0] && b === pair[1])) links.push(pair);
    }
  });

  return (
    <g>
      {links.map(([a, b], index) => {
        const from = nodes[a];
        const to = nodes[b];
        if (!from || !to) return null;
        return (
          <line
            key={index}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke="currentColor"
            strokeWidth={0.6}
            opacity={0.32}
          />
        );
      })}
      {nodes.map((node, index) => (
        <circle
          key={index}
          cx={node.x}
          cy={node.y}
          r={node.r}
          fill="currentColor"
          opacity={0.5 + (index % 3) * 0.16}
        />
      ))}
      {/* Two signal arcs, so the field reads as transmission rather than dots. */}
      {[0, 1].map((index) => {
        const cx = 60 + index * 240;
        const cy = 320 - index * 220;
        return (
          <g key={`arc-${index}`} opacity={0.3}>
            {[26, 46, 66].map((radius) => (
              <circle
                key={radius}
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={0.7}
              />
            ))}
          </g>
        );
      })}
    </g>
  );
}

/** Finance, analytics: a ruled field with a plotted line across it. */
function Grid({ seed }: { seed: string }) {
  const rand = makeRandom(seed);

  const columns = Array.from({ length: 9 }, (_, index) => index * 50);
  const points = Array.from({ length: 10 }, (_, index) => ({
    x: index * 44,
    y: 300 - rand() * 190,
  }));

  const path = points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`)
    .join(" ");

  return (
    <g>
      {columns.map((offset) => (
        <line
          key={`v-${offset}`}
          x1={offset}
          y1={0}
          x2={offset}
          y2={400}
          stroke="currentColor"
          strokeWidth={0.5}
          opacity={0.18}
        />
      ))}
      {columns.map((offset) => (
        <line
          key={`h-${offset}`}
          x1={0}
          y1={offset}
          x2={400}
          y2={offset}
          stroke="currentColor"
          strokeWidth={0.5}
          opacity={0.18}
        />
      ))}

      {/* Columns under the line — volume, not a claim about their numbers. */}
      {points.map((point, index) => (
        <rect
          key={`bar-${index}`}
          x={point.x - 7}
          y={point.y}
          width={14}
          height={400 - point.y}
          fill="currentColor"
          opacity={0.08}
        />
      ))}

      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.65}
      />
      {points.map((point, index) => (
        <circle
          key={`p-${index}`}
          cx={point.x}
          cy={point.y}
          r={2.2}
          fill="currentColor"
          opacity={0.8}
        />
      ))}
    </g>
  );
}

/** Construction, engineering, operations: load-bearing geometry. */
function Structure({ seed }: { seed: string }) {
  const rand = makeRandom(seed);

  const bays = Array.from({ length: 6 }, (_, index) => ({
    x: index * 70 + 12,
    height: 120 + rand() * 200,
  }));

  return (
    <g>
      {bays.map((bay, index) => {
        const top = 400 - bay.height;
        return (
          <g key={index} opacity={0.42}>
            <rect
              x={bay.x}
              y={top}
              width={54}
              height={bay.height}
              fill="none"
              stroke="currentColor"
              strokeWidth={0.9}
            />
            {/* Cross-bracing — the detail that makes it read as a frame. */}
            <line
              x1={bay.x}
              y1={top}
              x2={bay.x + 54}
              y2={400}
              stroke="currentColor"
              strokeWidth={0.5}
              opacity={0.6}
            />
            <line
              x1={bay.x + 54}
              y1={top}
              x2={bay.x}
              y2={400}
              stroke="currentColor"
              strokeWidth={0.5}
              opacity={0.6}
            />
            {Array.from({ length: 3 }, (_, tier) => (
              <line
                key={tier}
                x1={bay.x}
                y1={top + ((tier + 1) * bay.height) / 4}
                x2={bay.x + 54}
                y2={top + ((tier + 1) * bay.height) / 4}
                stroke="currentColor"
                strokeWidth={0.5}
                opacity={0.5}
              />
            ))}
          </g>
        );
      })}
      <line
        x1={0}
        y1={400}
        x2={400}
        y2={400}
        stroke="currentColor"
        strokeWidth={2}
        opacity={0.6}
      />
    </g>
  );
}

/** HR, sales, service: people-points held in orbit around a centre. */
function Constellation({ seed }: { seed: string }) {
  const rand = makeRandom(seed);

  const rings = [70, 118, 168];
  const centre = { x: 200, y: 200 };

  return (
    <g>
      {rings.map((radius, ringIndex) => {
        const count = 5 + ringIndex * 3;
        const offset = rand() * Math.PI * 2;

        return (
          <g key={radius}>
            <circle
              cx={centre.x}
              cy={centre.y}
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth={0.6}
              opacity={0.2}
            />
            {Array.from({ length: count }, (_, index) => {
              const angle = offset + (index / count) * Math.PI * 2;
              const x = centre.x + Math.cos(angle) * radius;
              const y = centre.y + Math.sin(angle) * radius;
              return (
                <g key={index}>
                  <line
                    x1={centre.x}
                    y1={centre.y}
                    x2={x}
                    y2={y}
                    stroke="currentColor"
                    strokeWidth={0.4}
                    opacity={0.16}
                  />
                  <circle cx={x} cy={y} r={2.6} fill="currentColor" opacity={0.55} />
                </g>
              );
            })}
          </g>
        );
      })}
      <circle cx={centre.x} cy={centre.y} r={5} fill="currentColor" opacity={0.8} />
    </g>
  );
}

/** Creative, marketing: layered contours. */
function Waves({ seed }: { seed: string }) {
  const rand = makeRandom(seed);

  const bands = Array.from({ length: 7 }, (_, index) => {
    const y = 60 + index * 48;
    const amplitude = 14 + rand() * 26;
    const phase = rand() * Math.PI * 2;

    const points = Array.from({ length: 9 }, (_, step) => {
      const x = step * 50;
      const offset = Math.sin(phase + step * 0.8) * amplitude;
      return `${x} ${y + offset}`;
    });

    return `M${points.join(" L")}`;
  });

  return (
    <g>
      {bands.map((path, index) => (
        <path
          key={index}
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={index % 2 === 0 ? 1.4 : 0.7}
          opacity={0.22 + (index % 3) * 0.14}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
}
