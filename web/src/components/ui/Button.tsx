import { type JSX, splitProps } from "solid-js";

const VARIANTS = {
  default: "border border-line bg-panel text-fg hover:border-muted",
  primary: "border border-primary bg-primary text-on-primary font-semibold hover:brightness-110",
  soft: "bg-primary-soft text-primary font-semibold hover:bg-primary hover:text-on-primary",
  ghost: "text-muted hover:bg-hover hover:text-fg",
  danger: "border border-line bg-panel text-danger hover:border-danger",
};

export type ButtonProps = JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANTS;
  size?: "sm" | "md";
};

export const buttonClass = (variant: keyof typeof VARIANTS = "default", size: "sm" | "md" = "md") =>
  `inline-flex items-center justify-center gap-1.5 rounded-lg whitespace-nowrap transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-default ${
    size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-[13px]"
  } ${VARIANTS[variant]}`;

export function Button(props: ButtonProps) {
  const [own, rest] = splitProps(props, ["variant", "size", "class", "type"]);
  return <button type={own.type ?? "button"} class={`${buttonClass(own.variant, own.size)} ${own.class ?? ""}`} {...rest} />;
}
