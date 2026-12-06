import { el, icon } from "../utils/dom.js";
import { maskClientId } from "../utils/encoding.js";

export function renderTopBar({
  state,
  onNavigate,
  onSwitchWorkspace,
  onOpenAddWorkspace,
  onDisconnect,
}) {
  let switcherOpen = false;
  let accountOpen = false;

  const activeWs = state.workspaces.find((w) => w.id === state.activeWorkspaceId) || state.workspaces[0];
  const switcherMenu = el("div", { className: "popover-menu hidden" });
  const accountMenu = el("div", { className: "popover-menu right hidden" });

  function populateSwitcherMenu() {
    while (switcherMenu.firstChild) switcherMenu.removeChild(switcherMenu.firstChild);
    switcherMenu.appendChild(
      el("div", { className: "popover-section-title" }, `Workspaces (${state.workspaces.length})`)
    );

    for (const ws of state.workspaces) {
      const isCurrent = activeWs && ws.id === activeWs.id;
      switcherMenu.appendChild(
        el(
          "button",
          {
            type: "button",
            className: `workspace-option ${isCurrent ? "active" : ""}`,
            onClick: () => {
              switcherOpen = false;
              switcherMenu.classList.add("hidden");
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
              switcherOpen = false;
              switcherMenu.classList.add("hidden");
              onOpenAddWorkspace();
            },
          },
          icon("plus", 14),
          "Add Workspace"
        )
      )
    );
  }

  function populateAccountMenu() {
    while (accountMenu.firstChild) accountMenu.removeChild(accountMenu.firstChild);
    const acc = state.liveAccount;

    accountMenu.appendChild(
      el(
        "div",
        { className: "popover-section-title" },
        el("span", {}, "Account"),
        el("span", { className: "text-sm-muted" }, "Live only")
      )
    );

    if (!acc) {
      accountMenu.appendChild(el("div", { className: "account-detail-grid" }, "Loading..."));
      return;
    }

    accountMenu.appendChild(
      el(
        "div",
        { className: "account-detail-grid" },
        el("div", { className: "account-kv" }, el("span", {}, "Name"), el("span", {}, acc.displayName)),
        el("div", { className: "account-kv" }, el("span", {}, "App ID"), el("span", {}, maskClientId(acc.applicationId))),
        el("div", { className: "account-kv" }, el("span", {}, "Org ID"), el("span", {}, acc.workspaceOrgId)),
        el("div", { className: "account-kv" }, el("span", {}, "Roles"), el("span", {}, acc.roles.join(", ")))
      )
    );
  }

  populateSwitcherMenu();
  populateAccountMenu();

  const closeMenus = () => {
    switcherOpen = false;
    accountOpen = false;
    switcherMenu.classList.add("hidden");
    accountMenu.classList.add("hidden");
  };

  const switcherTrigger = el(
    "button",
    {
      type: "button",
      className: "switcher-trigger",
      "aria-haspopup": "listbox",
      onClick: (e) => {
        e.stopPropagation();
        switcherOpen = !switcherOpen;
        accountOpen = false;
        accountMenu.classList.add("hidden");
        switcherMenu.classList.toggle("hidden", !switcherOpen);
        if (switcherOpen) {
          document.addEventListener("click", closeMenus, { once: true });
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

  const accountTrigger = el(
    "button",
    {
      type: "button",
      className: "account-pill",
      onClick: (e) => {
        e.stopPropagation();
        accountOpen = !accountOpen;
        switcherOpen = false;
        switcherMenu.classList.add("hidden");
        accountMenu.classList.toggle("hidden", !accountOpen);
        if (accountOpen) {
          document.addEventListener("click", closeMenus, { once: true });
        }
      },
    },
    el("span", { className: "fw-600" }, state.liveAccount ? state.liveAccount.displayName : "Account"),
    icon("chevronDown", 13)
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
      ),
      el("div", { className: "workspace-switcher" }, switcherTrigger, switcherMenu)
    ),
    el(
      "div",
      { className: "topbar-right" },
      el("div", { className: "account-pill-wrap" }, accountTrigger, accountMenu),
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
