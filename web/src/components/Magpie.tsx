// The magpie from the logo, drawn as parts that can move: it blinks, tilts its head, hops now and then, and
// pecks at the sparkle. Clicking it makes it hop and say something. All motion is CSS (see Magpie.css).
import "./Magpie.css";

export function Magpie(props: { class?: string; onClick?: () => void; hopping?: boolean }) {
  return (
    <button
      type="button"
      class={`magpie fx cursor-pointer border-0 bg-transparent p-0 ${props.hopping ? "hop-now" : ""} ${props.class ?? ""}`}
      onClick={props.onClick}
      aria-label="The magpie"
    >
      <svg viewBox="0 0 120 120" class="h-full w-full overflow-visible">
        <ellipse class="magpie-shadow" cx="58" cy="112" rx="30" ry="4" />
        <g class="magpie-body">
          {/* tail */}
          <path d="M28 92 4 104l6-14z" class="ink" />
          {/* body with the white belly */}
          <path d="M22 108c1-20 8-34 20-41 10 14 32 18 48 9 6 9 9 20 9 32-26 2-51 2-77 0z" class="ink" />
          <path d="M44 108c2-12 9-22 18-25 9 4 20 4 28-1 4 8 6 17 6 26-17 1-35 1-52 0z" fill="#fffdf7" />
          {/* wing with a blue sheen, like real magpies */}
          <path d="M40 76c8 10 24 15 38 11-8 9-24 12-38 4z" fill="color-mix(in oklab, var(--primary) 55%, #1d1d1b)" />
          <g class="magpie-head">
            <circle cx="56" cy="44" r="26" class="ink" />
            <g class="magpie-beak">
              <path d="M80 39c8 1 15 3.5 21 8l-20 6z" class="ink" />
              <path d="M81 46.5 94 46" stroke="#fffdf7" stroke-width="1.2" stroke-linecap="round" />
            </g>
            <g class="magpie-eye">
              <circle cx="67" cy="40" r="6.5" fill="#fffdf7" />
              <circle cx="68.4" cy="40.5" r="3.2" fill="#1d1d1b" />
              <circle cx="69.6" cy="39" r="1" fill="#fffdf7" />
            </g>
          </g>
        </g>
        {/* the shiny thing it wants */}
        <path
          class="magpie-sparkle"
          d="M108 90c.8 4.4 2.2 5.8 6.6 6.6-4.4.8-5.8 2.2-6.6 6.6-.8-4.4-2.2-5.8-6.6-6.6 4.4-.8 5.8-2.2 6.6-6.6z"
          fill="var(--secondary)"
        />
      </svg>
    </button>
  );
}
