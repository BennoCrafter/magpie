// Small notices in the corner, in place of alert().
import { Toast, toaster } from "@kobalte/core/toast";
import { Portal } from "solid-js/web";
import { Icon, type IconName } from "./Icon";

const ICONS: Record<"ok" | "error" | "info", { icon: IconName; color: string }> = {
  ok: { icon: "check", color: "text-ok" },
  error: { icon: "alert", color: "text-danger" },
  info: { icon: "sparkle", color: "text-secondary" },
};

export function toast(message: string, kind: keyof typeof ICONS = "info") {
  toaster.show((props) => (
    <Toast
      toastId={props.toastId}
      class="anim-pop surface flex items-start gap-3 rounded-xl border border-line px-4 py-3 text-sm shadow-card data-[swipe=move]:translate-x-[var(--kb-toast-swipe-move-x)]"
    >
      <Icon name={ICONS[kind].icon} class={`mt-0.5 size-4 shrink-0 ${ICONS[kind].color}`} />
      <Toast.Description class="flex-1">{message}</Toast.Description>
      <Toast.CloseButton class="cursor-pointer text-muted hover:text-fg" aria-label="Dismiss">
        <Icon name="x" class="size-3.5" />
      </Toast.CloseButton>
    </Toast>
  ));
}

export function ToastHost() {
  return (
    <Portal>
      <Toast.Region duration={4500} swipeDirection="right">
        <Toast.List class="fixed right-4 bottom-4 z-[70] flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2 outline-none" />
      </Toast.Region>
    </Portal>
  );
}
