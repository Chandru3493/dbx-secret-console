import { el, icon } from "../utils/dom.js";

export function showToast({ title, message = "", variant = "info", durationMs = 3600 }) {
  const root = document.getElementById("toast-root");
  if (!root) return;

  const closeBtn = el(
    "button",
    {
      type: "button",
      className: "btn-icon",
      "aria-label": "Dismiss notification",
      onClick: () => toast.remove(),
    },
    icon("x", 14)
  );

  const toast = el(
    "div",
    { className: `toast ${variant}`, role: "status" },
    el(
      "div",
      {},
      el("div", { className: "toast-title" }, title),
      message ? el("div", { className: "toast-message" }, message) : null
    ),
    closeBtn
  );

  root.appendChild(toast);
  if (durationMs > 0) {
    setTimeout(() => {
      if (toast.isConnected) toast.remove();
    }, durationMs);
  }
}
