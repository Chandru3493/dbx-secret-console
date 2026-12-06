import { el, icon } from "../utils/dom.js";
import { maskClientId } from "../utils/encoding.js";

export function renderTopBar({
  state,
  initialMenuOpen = false,
  onMenuOpenChange,
  onNavigate,
  onSwitchWorkspace,
  onOpenAddWorkspace,
  onRemoveWorkspace,
  onOpenRotateSecret,
  onDisconnect,
}) {
  let switcherOpen = Boolean(initialMenuOpen);

  const activeWs = state.workspaces.find((w) => w.id === state.activeWorkspaceId) || state.workspaces[0];
  const sp = state.servicePrincipal;
  const acc = state.liveAccount;
  const switcherMenu = el("div", { className: `popover-menu ${switcherOpen ? "" : "hidden"}` });

  function closeMenu() {
    switcherOpen = false;
    switcherMenu.classList.add("hidden");
    if (onMenuOpenChange) onMenuOpenChange(false);
  }

  function populateSwitcherMenu() {
    while (switcherMenu.firstChild) switcherMenu.removeChild(switcherMenu.firstChild);

    switcherMenu.appendChild(
      el("div", { className: "popover-section-title" }, `Workspaces (${state.workspaces.length})`)
    );

    for (const ws of state.workspaces) {
      const isCurrent = activeWs && ws.id === activeWs.id;
      switcherMenu.appendChild(
        el(
          "div",
          { className: `workspace-option-row ${isCurrent ? "active" : ""}` },
          el(
            "button",
            {
              type: "button",
              className: "workspace-option-main",
              onClick: () => {
                closeMenu();
                if (!isCurrent) onSwitchWorkspace(ws.id);
              },
            },
            el(
              "div",
              { className: "min-w-0" },
              el("div", { className: "ws-opt-label" }, ws.label),
              el("div", { className: "mono ws-opt-host" }, ws.workspaceHost)
            ),
            el("span", { className: "tag" }, ws.cloud)
          ),
          state.workspaces.length > 1
            ? el(
                "button",
                {
                  type: "button",
                  className: "btn-icon danger",
                  title: "Remove workspace",
                  "aria-label": `Remove ${ws.label}`,
                  onClick: (e) => {
                    e.stopPropagation();
                    closeMenu();
                    onRemoveWorkspace(ws.id);
                  },
                },
                icon("trash", 13)
              )
            : null
        )
      );
    }

    switcherMenu.appendChild(
      el(
        "div",
        { className: "popover-foot" },
        el(
          "button",
          {
            type: "button",
            className: "btn btn-secondary btn-sm w-full",
            onClick: () => {
              closeMenu();
              onOpenAddWorkspace();
            },
          },
          icon("plus", 14),
          "Add Workspace"
        )
      )
    );

    switcherMenu.appendChild(el("div", { className: "popover-divider" }));

    switcherMenu.appendChild(
      el(
        "div",
        { className: "popover-section-title" },
        el("span", {}, "Connection"),
        el("span", { className: "text-sm-muted" }, "Live session")
      )
    );

    switcherMenu.appendChild(
      el(
        "div",
        { className: "popover-kv-list" },
        acc
          ? el("div", { className: "popover-kv" }, el("span", {}, "Account"), el("span", {}, acc.displayName))
          : state.accountLoading
            ? el(
                "div",
                { className: "popover-kv" },
                el("span", {}, "Account"),
                el("span", { className: "skel skel-kv-val", "aria-hidden": "true" })
              )
            : null,
        acc
          ? el("div", { className: "popover-kv" }, el("span", {}, "Org ID"), el("span", {}, acc.workspaceOrgId))
          : state.accountLoading
            ? el(
                "div",
                { className: "popover-kv" },
                el("span", {}, "Org ID"),
                el("span", { className: "skel skel-kv-val", "aria-hidden": "true" })
              )
            : null,
        sp
          ? el(
              "div",
              { className: "popover-kv" },
              el("span", {}, "Client ID"),
              el("span", {}, maskClientId(sp.clientId))
            )
          : null
      )
    );

    switcherMenu.appendChild(
      el(
        "div",
        { className: "popover-foot" },
        el(
          "button",
          {
            type: "button",
            className: "btn btn-secondary btn-sm w-full",
            onClick: () => {
              closeMenu();
              onOpenRotateSecret();
            },
          },
          icon("key", 13),
          "Rotate Client Secret"
        )
      )
    );
  }

  populateSwitcherMenu();

  switcherMenu.addEventListener("click", (e) => {
    e.stopPropagation();
  });

  if (switcherOpen) {
    document.addEventListener("click", closeMenu, { once: true });
  }

  const switcherTrigger = el(
    "button",
    {
      type: "button",
      className: "switcher-trigger",
      "aria-haspopup": "menu",
      onClick: (e) => {
        e.stopPropagation();
        switcherOpen = !switcherOpen;
        switcherMenu.classList.toggle("hidden", !switcherOpen);
        if (onMenuOpenChange) onMenuOpenChange(switcherOpen);
        if (switcherOpen) {
          document.addEventListener("click", closeMenu, { once: true });
        }
      },
    },
    el(
      "div",
      { className: "switcher-meta" },
      el("span", { className: "switcher-label" }, activeWs ? activeWs.label : "Select Workspace"),
      el("span", { className: "switcher-host" }, activeWs ? activeWs.workspaceHost : "")
    ),
    icon("chevronDown", 14)
  );

  return el(
    "header",
    { className: "topbar" },
    el(
      "div",
      { className: "topbar-left" },
      el(
        "a",
        {
          href: "/scopes",
          className: "topbar-brand",
          onClick: (e) => {
            e.preventDefault();
            onNavigate("/scopes");
          },
        },
        el("img", { src: "/assets/Databricks-Emblem.png", alt: "Databricks" }),
        el("span", { className: "topbar-brand-title" }, "DBX Secret Console")
      )
    ),
    el(
      "div",
      { className: "topbar-right" },
      el("div", { className: "workspace-switcher" }, switcherTrigger, switcherMenu),
      el(
        "button",
        {
          type: "button",
          className: "btn btn-ghost btn-sm",
          onClick: () => onDisconnect(),
        },
        icon("logOut", 14),
        "Disconnect"
      )
    )
  );
}
