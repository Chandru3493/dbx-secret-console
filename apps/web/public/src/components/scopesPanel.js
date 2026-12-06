import { buildScopePath } from "../router.js";
import { clearNode, el, icon } from "../utils/dom.js";
import { renderFilterPillsSkeleton, renderScopesSkeletonItems } from "./skeletons.js";

export function renderScopesPanel({
  state,
  onSelectScope,
  onOpenCreateScope,
  onRefreshScopes,
  onSearchChange,
  onFilterChange,
}) {
  const isLoading = Boolean(state.scopesLoading);
  const listEl = el("div", {
    className: "scopes-list",
    ...(isLoading ? { "aria-busy": "true", "aria-label": "Loading secret scopes" } : {}),
  });

  function renderScopeItems(query, backendFilter) {
    clearNode(listEl);
    const q = (query || "").trim().toLowerCase();

    const filtered = state.scopes.filter((scope) => {
      if (backendFilter !== "ALL" && scope.backend_type !== backendFilter) return false;
      if (q && !scope.name.toLowerCase().includes(q)) return false;
      return true;
    });

    if (filtered.length === 0) {
      listEl.appendChild(
        el(
          "div",
          { className: "empty-state pad-compact" },
          el("h3", {}, "No scopes"),
          el(
            "p",
            {},
            state.scopes.length === 0 ? "Create a secret scope to begin." : "No matching scopes."
          )
        )
      );
      return;
    }

    for (const scope of filtered) {
      const isActive = scope.name === state.selectedScopeName;
      const isDatabricks = scope.backend_type === "DATABRICKS";

      listEl.appendChild(
        el(
          "a",
          {
            href: buildScopePath(scope.name, "secrets"),
            className: `scope-item ${isActive ? "active" : ""}`,
            onClick: (e) => {
              e.preventDefault();
              onSelectScope(scope.name);
            },
          },
          el(
            "div",
            { className: "scope-item-top" },
            el("span", { className: "scope-item-name", title: scope.name }, scope.name),
            el(
              "span",
              { className: `tag ${isDatabricks ? "" : "tag-kv"}` },
              isDatabricks ? "Databricks" : "Key Vault"
            )
          ),
          el(
            "div",
            { className: "scope-item-meta" },
            el(
              "span",
              {},
              isDatabricks
                ? isActive
                  ? `${state.secrets.length} secrets`
                  : typeof scope.secretCountHint === "number"
                    ? `${scope.secretCountHint} secrets`
                    : "Databricks-managed"
                : "External"
            )
          )
        )
      );
    }
  }

  const searchInput = el("input", {
    className: "input",
    type: "search",
    value: state.scopeSearch,
    disabled: isLoading,
    placeholder: "Filter scopes...",
    "aria-label": "Filter secret scopes",
    onInput: (e) => {
      const val = e.target.value;
      onSearchChange(val);
      renderScopeItems(val, state.scopeBackendFilter);
    },
  });

  const filters = [
    { id: "ALL", label: `All (${state.scopes.length})` },
    {
      id: "DATABRICKS",
      label: `Databricks (${state.scopes.filter((s) => s.backend_type === "DATABRICKS").length})`,
    },
    {
      id: "AZURE_KEYVAULT",
      label: `Key Vault (${state.scopes.filter((s) => s.backend_type !== "DATABRICKS").length})`,
    },
  ];

  if (isLoading) {
    for (const skelItem of renderScopesSkeletonItems(6)) {
      listEl.appendChild(skelItem);
    }
  } else {
    renderScopeItems(state.scopeSearch, state.scopeBackendFilter);
  }

  return el(
    "section",
    { className: "scopes-pane", "aria-label": "Secret Scopes" },
    el(
      "div",
      { className: "pane-header" },
      el(
        "div",
        { className: "pane-title-row" },
        el("h2", {}, "Secret Scopes"),
        el(
          "div",
          { className: "row-gap-xs" },
          el(
            "button",
            {
              type: "button",
              className: `btn-icon ${isLoading ? "is-spinning" : ""}`,
              disabled: isLoading,
              title: "Refresh",
              "aria-label": "Refresh scopes",
              onClick: () => onRefreshScopes(),
            },
            icon("refresh", 14)
          ),
          el(
            "button",
            {
              type: "button",
              className: "btn btn-primary btn-sm",
              disabled: isLoading,
              onClick: () => onOpenCreateScope(),
            },
            icon("plus", 14),
            "New Scope"
          )
        )
      ),
      searchInput,
      isLoading
        ? renderFilterPillsSkeleton()
        : el(
            "div",
            { className: "filter-pills" },
            ...filters.map((f) =>
              el(
                "button",
                {
                  type: "button",
                  className: `filter-pill ${state.scopeBackendFilter === f.id ? "active" : ""}`,
                  onClick: () => onFilterChange(f.id),
                },
                f.label
              )
            )
          )
    ),
    listEl
  );
}
