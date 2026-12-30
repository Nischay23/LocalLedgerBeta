// Decorative contours, independent of the financial chart scales.
export function Contours({ reverse = false }: { reverse?: boolean }) {
  return (
    <svg aria-hidden="true" className="contours" viewBox="0 0 340 170" preserveAspectRatio="none">
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          fill="none"
          stroke="currentColor"
          opacity={0.17 + i / 55}
          strokeWidth=".85"
          d={
            reverse
              ? "M-5 " +
                (154 - i * 2) +
                " Q90 " +
                (40 + i * 5) +
                " 165 " +
                (78 + i * 2) +
                " T350 " +
                (16 + i * 3)
              : "M-10 " +
                (132 + i * 2) +
                " C120 " +
                (160 - i * 5) +
                " 185 " +
                (8 + i * 8) +
                " 350 " +
                (30 - i * 2)
          }
        />
      ))}
    </svg>
  );
}
export function Orb({ state = "idle" }: { state?: "thinking" | "approval" | "idle" | "error" }) {
  return (
    <div className="reactor-core" data-state={state} aria-hidden="true">
      <svg viewBox="0 0 200 200" fill="none" stroke="currentColor">
        <g className="corona">
          <circle cx="100" cy="100" r="89" opacity=".25" />
          <circle cx="100" cy="100" r="83" strokeDasharray="1 4.43" strokeWidth="5" opacity=".64" />
        </g>
        <g className="rotor">
          <circle
            cx="100"
            cy="100"
            r="75"
            pathLength="360"
            strokeDasharray="52 5 7 9 39 8"
            strokeWidth="2"
          />
          <circle
            cx="100"
            cy="100"
            r="67"
            pathLength="360"
            strokeDasharray="44 16"
            strokeDashoffset="22"
            strokeWidth="7"
            opacity=".36"
          />
          <circle
            cx="100"
            cy="100"
            r="63"
            pathLength="360"
            strokeDasharray="44 16"
            strokeDashoffset="22"
            strokeWidth="2.5"
          />
        </g>
        <circle cx="100" cy="100" r="54" strokeDasharray="1 2.14" strokeWidth="4" />
        <circle cx="100" cy="100" r="47" opacity=".38" />
        <path
          d="M74 96v8m9-18v28m9-21v14m8-32v50m8-38v26m9-21v16m9-11v6"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
