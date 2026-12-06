import { el, icon } from "../utils/dom.js";

export function renderCredentialsView({
  state,
  onOpenRotateSecret,
  onOpenAddWorkspace,
  onSwitchWorkspace,
  onRemoveWorkspace,
}) {
  const sp = state.servicePrincipal;
  const acc = state.liveAccount;

  return el(
    "div",
    { className: "subpage-scroll" },
    el(
      "div",
      {},
      el("h1", { className: "h1-page" }, "Connections"),
      el("p", { className: "text-md-sec" }, "Service Principal credentials and accessible Databricks workspace hosts.")
    ),
    el(
      "section",
      { className: "panel-card" },
      el(
        "div",
        { className: "row-between" },
        el("h2", { className: "h2-card" }, "Service Principal"),
        el(
          "button",
          {
            type: "button",
            className: "btn btn-secondary btn-sm",
            onClick: () => onOpenRotateSecret(),
          },
          icon("key", 14),
          "Rotate Secret"
        )
      ),
      el(
        "div",
        { className: "akv-meta-grid" },
        el("span", { className: "akv-meta-label" }, "Client ID"),
        el("span", { className: "akv-meta-val" }, sp?.clientId || "-"),
        el("span", { className: "akv-meta-label" }, "Client Secret"),
        el("span", { className: "akv-meta-val" }, "•••••••••••• (write-only)")
      )
    ),
    el(
      "section",
      { className: "panel-card" },
      el(
        "div",
        { className: "row-between" },
        el("h2", { className: "h2-card" }, `Workspaces (${state.workspaces.length})`),
        el(
          "button",
          {
            type: "button",
            className: "btn btn-primary btn-sm",
            onClick: () => onOpenAddWorkspace(),
          },
          icon("plus", 14),
          "Add Workspace"
        )
      ),
      el(
        "div",
        { className: "table-card" },
        el(
          "table",
          { className: "data-table" },
          el(
            "thead",
            {},
            el(
              "tr",
              {},
              el("th", {}, "Label"),
              el("th", {}, "Host"),
              el("th", {}, "Cloud"),
              el("th", { className: "th-right" }, "Actions")
            )
          ),
          el(
            "tbody",
            {},
            ...state.workspaces.map((ws) => {
              const isActive = ws.id === state.activeWorkspaceId;
              return el(
                "tr",
                {},
                el(
                  "td",
                  { className: "fw-600" },
                  ws.label,
                  isActive ? el("span", { className: "tag ml-2" }, "Active") : null
                ),
                el("td", { className: "mono" }, ws.workspaceHost),
                el("td", {}, ws.cloud),
                el(
                  "td",
                  {},
                  el(
                    "div",
                    { className: "row-actions" },
                    !isActive
                      ? el(
                          "button",
                          {
                            type: "button",
                            className: "btn btn-secondary btn-sm",
                            onClick: () => onSwitchWorkspace(ws.id),
                          },
                          "Switch"
                        )
                      : null,
                    el(
                      "button",
                      {
                        type: "button",
                        className: "btn-icon danger",
                        disabled: state.workspaces.length <= 1,
                        title: state.workspaces.length <= 1 ? "Keep at least one workspace" : "Remove",
                        onClick: () => onRemoveWorkspace(ws.id),
                      },
                      icon("trash", 14)
                    )
                  )
                )
              );
            })
          )
        )
      )
    ),
    el(
      "section",
      { className: "panel-card" },
      el(
        "div",
        { className: "row-between" },
        el("h2", { className: "h2-card" }, "Account Info"),
        el("span", { className: "text-sm-muted" }, "Fetched live (not stored)")
      ),
      acc
        ? el(
            "div",
            { className: "akv-meta-grid" },
            el("span", { className: "akv-meta-label" }, "Display Name"),
            el("span", { className: "akv-meta-val" }, acc.displayName),
            el("span", { className: "akv-meta-label" }, "Org ID"),
            el("span", { className: "akv-meta-val" }, acc.workspaceOrgId),
            el("span", { className: "akv-meta-label" }, "Identity Type"),
            el("span", { className: "akv-meta-val" }, acc.identityType),
            el("span", { className: "akv-meta-label" }, "Roles"),
            el("span", { className: "akv-meta-val" }, acc.roles.join(", "))
          )
        : el("p", { className: "text-md-sec" }, "No active session.")
    )
  );
}
