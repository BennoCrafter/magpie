// The start-screen magpie: a doodle on a paper sticker, holding a shiny ring. It blinks, looks around, pecks at
// the ring, flicks its tail, fluffs up and hops; its eye follows the pointer. A click plays a random reaction
// (`reaction`, see REACTIONS in Magpie.css). The idle motion is CSS; only the eye and reactions use JS.
import { onCleanup, onSettled } from "solid-js";
import "./Magpie.css";

export const REACTIONS = ["jump", "flip", "drop", "puff", "shake"] as const;
export type Reaction = (typeof REACTIONS)[number];

const INK = "#1d1d1b";
const PAPER = "#fbf8f1";
const GOLD = "#e0a526";

export function Magpie(props: { class?: string; onClick?: () => void; reaction?: Reaction | null }) {
  let svg!: SVGSVGElement;
  let pupil!: SVGCircleElement;

  // the pupil leans towards the pointer, at most 1.2 units inside the eye
  const look = (e: PointerEvent) => {
    const eye = svg.getBoundingClientRect();
    const scale = eye.width / 130;
    const dx = e.clientX - (eye.left + 87 * scale);
    const dy = e.clientY - (eye.top + 36.4 * scale);
    const d = Math.hypot(dx, dy) || 1;
    const r = Math.min(1.2, d / 80);
    pupil.style.translate = `${(dx / d) * r}px ${(dy / d) * r}px`;
  };
  onSettled(() => window.addEventListener("pointermove", look));
  onCleanup(() => window.removeEventListener("pointermove", look));

  return (
    <button
      type="button"
      class={`magpie fx cursor-pointer border-0 bg-transparent p-0 ${props.reaction ? `react-${props.reaction}` : ""} ${props.class ?? ""}`}
      onClick={props.onClick}
      aria-label="The magpie"
    >
      <svg
        ref={svg}
        viewBox="0 0 130 120"
        class="h-full w-full overflow-visible"
        fill="none"
        stroke={INK}
        stroke-width="2.6"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <defs>
          {/* a little displacement makes the lines wobble like a pen drawing */}
          <filter id="magpie-wobble" x="-5%" y="-5%" width="110%" height="110%">
            <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="3" />
            <feDisplacementMap in="SourceGraphic" scale="2.2" />
          </filter>
        </defs>
        <path class="magpie-paper" d="M14 24c20-16 76-20 100-6 14 10 16 62 6 82-12 18-84 20-102 4C2 90 0 36 14 24z" fill={PAPER} stroke="none" />
        <g filter="url(#magpie-wobble)">
          <path d="M14 101c20-1 64-2 92 0" />
          <g class="magpie-bird">
            <path class="magpie-tail" d="M44 79 18 95M46 83 22 99M43 81l-27 9" />
            <g class="magpie-fluff">
            <path d="M43 79c-2-14 10-27 26-28 14 0 23 9 22 20-1 12-12 18-26 18-11 0-21-3-22-10z" fill={PAPER} />
            <path d="M45 76c3-12 13-21 27-22 5 0 9 1 12 3-9 9-23 16-39 19z" fill={INK} />
            <path d="M58 70c5 0 12-2 16-5" stroke="#4a6fb5" stroke-width="2.4" />
            </g>
            <path d="M60 89l-1 11M70 89v11M56 101l3-1 3 1M66 101l4-1 3 1" stroke-width="2.2" />
            <g class="magpie-head">
              <path d="M70 39c1-9 9-14 17-12 8 2 11 10 8 17-3 7-11 10-18 7-5-2-8-6-7-12z" fill={INK} />
              <path d="M95 37l11 4-11 4" fill={INK} />
              <g class="magpie-eye">
                <circle cx="86" cy="36" r="3.4" fill={PAPER} stroke="none" />
                <circle ref={pupil} class="magpie-pupil" cx="87" cy="36.4" r="1.7" fill={INK} stroke="none" />
              </g>
              <g class="magpie-ring">
                <circle cx="109" cy="47" r="5" stroke={GOLD} stroke-width="2.6" />
              </g>
              <path class="magpie-glint" d="M114 36l3-4M117 44h5M104 34l-1-5" stroke={GOLD} stroke-width="2" />
            </g>
          </g>
        </g>
      </svg>
    </button>
  );
}
