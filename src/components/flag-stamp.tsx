// A perforated 4:3 postage stamp holding a country flag. The flag SVG is served by
// /api/flags/[code] (from country-flag-icons), so no flag data ships in any client bundle.
// Flags only, filling the cutout edge to edge. China is left-anchored so all five stars stay
// in frame; everything else is centered.

const W = 66;
const H = 50;
const R = 2;

/** One rect with semicircular bites along every edge (8 teeth top and bottom, 6 left and right). */
function stampPath(): string {
  const parts = [`M0 0H${W}V${H}H0Z`];
  const bite = (cx: number, cy: number) =>
    parts.push(`M${cx - R} ${cy}a${R} ${R} 0 1 0 ${R * 2} 0a${R} ${R} 0 1 0 ${-R * 2} 0Z`);
  for (let i = 0; i < 8; i++) {
    bite(5 + i * 8, 0);
    bite(5 + i * 8, H);
  }
  for (let j = 0; j < 6; j++) {
    bite(0, 4 + j * 8 + 1);
    bite(W, 4 + j * 8 + 1);
  }
  return parts.join("");
}

/** Render once per page (the root layout of any screen that shows stamps). */
export function StampDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute" }}>
      <defs>
        <clipPath id="lv-stamp-clip" clipPathUnits="userSpaceOnUse">
          <path d={stampPath()} clipRule="evenodd" fillRule="evenodd" />
        </clipPath>
      </defs>
    </svg>
  );
}

export function FlagStamp({ code, size = 58, label }: { code: string; size?: number; label?: string }) {
  const height = Math.round((size * H) / W);
  return (
    <svg
      role="img"
      aria-label={label ?? `Flag of ${code}`}
      width={size}
      height={height}
      viewBox={`0 0 ${W} ${H}`}
      style={{ filter: "drop-shadow(0 1px 1.5px oklch(0.2 0.01 85 / 0.1))", flex: "none" }}
    >
      <g clipPath="url(#lv-stamp-clip)">
        <rect width={W} height={H} fill="oklch(0.948 0.005 85)" />
        <image
          href={`/api/flags/${code}`}
          width={W}
          height={H}
          preserveAspectRatio={code === "CN" ? "xMinYMid slice" : "xMidYMid slice"}
        />
      </g>
      <rect x="0.5" y="0.5" width={W - 1} height={H - 1} fill="none" stroke="oklch(0.18 0.005 85 / 0.15)" />
    </svg>
  );
}
