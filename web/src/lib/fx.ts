// Small celebratory effects. Both are skipped when motion is reduced or off.
import { motion } from "./appearance";

/** A dot flies from `from` to the element marked data-downloads-target (the Downloads button, tab or column). */
export function flyToDownloads(from: Element) {
  const target = [...document.querySelectorAll("[data-downloads-target]")].find((el) => el.getClientRects().length);
  if (motion() !== "full" || !target) return;
  const a = from.getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const dot = document.createElement("div");
  dot.className = "pointer-events-none fixed z-[80] size-3 rounded-full bg-primary shadow-card";
  dot.style.left = `${a.left + a.width / 2 - 6}px`;
  dot.style.top = `${a.top + a.height / 2 - 6}px`;
  document.body.append(dot);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  dot
    .animate(
      [
        { translate: "0 0", scale: 1 },
        { translate: `${dx * 0.5}px ${dy * 0.5 - 80}px`, scale: 1.3, offset: 0.5 },
        { translate: `${dx}px ${dy}px`, scale: 0.4, opacity: 0.6 },
      ],
      { duration: 650, easing: "cubic-bezier(.5,0,.4,1)" },
    )
    .finished.then(() => {
      dot.remove();
      target.animate([{ scale: 1 }, { scale: 1.15 }, { scale: 1 }], { duration: 300 });
    });
}

/** A burst of confetti from a point on the screen (defaults to the top right, where downloads live). */
export function confetti(x = window.innerWidth - 120, y = 80) {
  if (motion() !== "full") return;
  const colors = ["var(--primary)", "var(--secondary)", "var(--ok)", "var(--fg)"];
  for (let i = 0; i < 36; i++) {
    const bit = document.createElement("div");
    const angle = Math.random() * Math.PI * 2;
    const distance = 60 + Math.random() * 140;
    bit.className = "pointer-events-none fixed z-[80] h-2 w-1.5 rounded-[1px]";
    Object.assign(bit.style, {
      left: `${x}px`,
      top: `${y}px`,
      background: colors[i % colors.length],
      animation: `confetti ${0.8 + Math.random() * 0.6}s cubic-bezier(.2,.7,.3,1) forwards`,
    });
    bit.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
    bit.style.setProperty("--dy", `${Math.sin(angle) * distance + 80}px`); // falls a little
    bit.style.setProperty("--spin", `${Math.random() * 720 - 360}deg`);
    document.body.append(bit);
    bit.addEventListener("animationend", () => bit.remove());
  }
}
