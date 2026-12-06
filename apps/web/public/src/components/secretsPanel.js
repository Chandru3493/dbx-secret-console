import { buildScopePath } from "../router.js";
import { clearNode, el, icon } from "../utils/dom.js";
import { formatEpochMs } from "../utils/encoding.js";
import { MAX_SECRETS_PER_SCOPE } from "../utils/validation.js";
import { renderAclsTab } from "./aclsTab.js";
import { renderDetailPaneSkeleton, renderSecretsTableSkeletonRows } from "./skeletons.js";

export function renderSecretsPanel({
  state,
  onSwitchTab,
  onOpenAddSecret,
  onOpenEditSecret,
  onDeleteSecret,
  onToggleRevealSecret,
  onCopySecret,
  onDeleteScope,
  onOpenPutAcl,
  onDeleteAcl,
  onSecretSearchChange,
}) {
  const scope = state.scopes.find((s) => s.name === state.selectedScopeName);

  if (state.scopesLoading && !scope) {
    return renderDetailPaneSkeleton({ tab: state.route?.tab || "secrets" });
  }

  if (!scope) {
    return el(
      "section",
      { className: "detail-pane" },
      el(
        "div",
        { className: "empty-state m-auto" },
        el("h3", {}, "Select a secret scope"),
        el("p", {}, "Choose a scope from the list or create a new one.")
      )
    );
  }

  const isDatabricks = scope.backend_type === "DATABRICKS";
  const activeTab = state.route.tab === "acls" ? "acls" : "secrets";
  const bodyEl = el("div", { className: "detail-body" });

  function renderSecretsTable(tbody, query) {
    clearNode(tbody);
    const q = (query || "").trim().toLowerCase();
    const filtered = state.secrets.filter((sec) => !q || sec.key.toLowerCase().includes(q));

    if (filtered.length === 0) {
      tbody.appendChild(
        el(
          "tr",
          {},
          el(
            "td",
            { colSpan: 4 },
            el(
              "div",
              { className: "empty-state pad-table-empty" },
              el("h3", {}, state.secrets.length === 0 ? "No secrets in scope" : "No matching keys"),
              el(
                "p",
                {},
                state.secrets.length === 0
                  ? "Use Add Secret to create the first key in this scope."
                  : "Try a different filter."
              )
            )
          )
        )
      );
      return;
    }

    for (const sec of filtered) {
      const isRevealing = state.revealingSecrets.has(sec.key);
      const revealedValue = state.revealedSecrets.get(sec.key);
      const isRevealed = typeof revealedValue === "string";

      const valueCell = isRevealing
        ? el(
            "div",
            { className: "secret-value-cell" },
            el("span", {
              className: "secret-value-box skel is-revealing",
              "aria-busy": "true",
              "aria-label": "Revealing secret value",
            })
          )
        : isRevealed
          ? el(
              "div",
              { className: "secret-value-cell" },
              el("span", { className: "secret-value-box", title: "Revealed secret value" }, revealedValue),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-icon",
                  title: "Copy secret",
                  "aria-label": `Copy value for ${sec.key}`,
                  onClick: () => onCopySecret(sec.key, revealedValue),
                },
                icon("copy", 14)
              )
            )
          : el(
              "div",
              { className: "secret-value-cell" },
              el("span", { className: "secret-value-box is-masked", "aria-label": "Hidden" }, "••••••••••••")
            );

      tbody.appendChild(
        el(
          "tr",
          {},
          el("td", { className: "mono fw-600" }, sec.key),
          el("td", {}, valueCell),
          el("td", { className: "text-ts" }, formatEpochMs(sec.last_updated_timestamp)),
          el(
            "td",
            {},
            el(
              "div",
              { className: "row-actions" },
              el(
                "button",
                {
                  type: "button",
                  className: "btn-icon",
                  disabled: isRevealing,
                  title: isRevealed ? "Hide secret" : "Reveal secret",
                  "aria-label": isRevealed ? `Hide secret ${sec.key}` : `Reveal secret ${sec.key}`,
                  onClick: () => onToggleRevealSecret(sec.key),
                },
                icon(isRevealed ? "eyeOff" : "eye", 15)
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-icon",
                  title: "Edit secret",
                  "aria-label": `Edit secret ${sec.key}`,
                  onClick: () => onOpenEditSecret(sec.key),
                },
                icon("edit", 14)
              ),
              el(
                "button",
                {
                  type: "button",
                  className: "btn-icon danger",
                  title: "Delete secret",
                  "aria-label": `Delete secret ${sec.key}`,
                  onClick: () => onDeleteSecret(sec.key),
                },
                icon("trash", 14)
              )
            )
          )
        )
      );
    }
  }

  if (activeTab === "acls") {
    bodyEl.appendChild(
      renderAclsTab({
        scopeName: scope.name,
        acls: state.acls,
        loading: state.aclsLoading,
        onOpenPutAcl,
        onDeleteAcl,
      })
    );
  } else if (!isDatabricks) {
    const kvMeta = scope.keyvault_metadata;
    bodyEl.appendChild(
      el(
        "div",
        { className: "akv-warning-banner", role: "alert" },
        el("span", { className: "akv-warning-icon" }, icon("alertTriangle", 18)),
        el(
          "div",
          {},
          el("h3", {}, "Not managed by Databricks"),
          el(
            "p",
            {},
            `This scope is backed by ${scope.backend_type} and is not managed by Databricks. Secrets cannot be viewed or updated here.`
          )
        )
      )
    );
    bodyEl.appendChild(
      el(
        "div",
        { className: "akv-summary-card" },
        el("h3", { className: "h3-card" }, "Scope Details"),
        el(
          "div",
          { className: "akv-meta-grid" },
          el("span", { className: "akv-meta-label" }, "Scope Name"),
          el("span", { className: "akv-meta-val" }, scope.name),
          el("span", { className: "akv-meta-label" }, "Backend"),
          el("span", { className: "akv-meta-val" }, scope.backend_type),
          kvMeta?.dns_name ? el("span", { className: "akv-meta-label" }, "Key Vault DNS") : null,
          kvMeta?.dns_name ? el("span", { className: "akv-meta-val" }, kvMeta.dns_name) : null,
          kvMeta?.resource_id ? el("span", { className: "akv-meta-label" }, "Resource ID") : null,
          kvMeta?.resource_id ? el("span", { className: "akv-meta-val" }, kvMeta.resource_id) : null
        )
      )
    );
  } else if (state.secretsLoading) {
    const searchInput = el("input", {
      className: "input toolbar-search",
      type: "search",
      value: state.secretSearch,
      disabled: true,
      placeholder: "Filter keys...",
      "aria-label": "Filter secret keys",
    });

    bodyEl.appendChild(
      el(
        "div",
        { className: "toolbar-row" },
        searchInput,
        el("span", { className: "skel skel-counter", "aria-hidden": "true" })
      )
    );

    bodyEl.appendChild(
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
              el("th", {}, "Key"),
              el("th", {}, "Value"),
              el("th", {}, "Last Updated"),
              el("th", { className: "th-right" }, "Actions")
            )
          ),
          el(
            "tbody",
            { "aria-busy": "true", "aria-label": "Loading secrets" },
            ...renderSecretsTableSkeletonRows(5)
          )
        )
      )
    );
  } else {
    const tbody = el("tbody");
    renderSecretsTable(tbody, state.secretSearch);

    const searchInput = el("input", {
      className: "input toolbar-search",
      type: "search",
      value: state.secretSearch,
      placeholder: "Filter keys...",
      "aria-label": "Filter secret keys",
      onInput: (e) => {
        const val = e.target.value;
        onSecretSearchChange(val);
        renderSecretsTable(tbody, val);
      },
    });

    bodyEl.appendChild(
      el(
        "div",
        { className: "toolbar-row" },
        searchInput,
        el("span", { className: "mono text-sm-muted" }, `${state.secrets.length} / ${MAX_SECRETS_PER_SCOPE}`)
      )
    );

    bodyEl.appendChild(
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
              el("th", {}, "Key"),
              el("th", {}, "Value"),
              el("th", {}, "Last Updated"),
              el("th", { className: "th-right" }, "Actions")
            )
          ),
          tbody
        )
      )
    );
  }

  const secretsTabContent = isDatabricks
    ? state.secretsLoading
      ? ["Secrets", el("span", { className: "skel skel-inline-badge", "aria-hidden": "true" })]
      : `Secrets (${state.secrets.length})`
    : "Overview";

  const aclsTabContent = state.aclsLoading
    ? ["Permissions", el("span", { className: "skel skel-inline-badge", "aria-hidden": "true" })]
    : `Permissions (${state.acls.length})`;

  return el(
    "section",
    { className: "detail-pane", "aria-label": "Scope Details" },
    el(
      "div",
      { className: "detail-header" },
      el(
        "div",
        { className: "detail-header-top" },
        el(
          "div",
          { className: "detail-scope-title" },
          el("h1", {}, scope.name)
        ),
        el(
          "div",
          { className: "detail-actions" },
          isDatabricks
            ? el(
                "button",
                {
                  type: "button",
                  className: "btn btn-primary btn-sm",
                  onClick: () => onOpenAddSecret(),
                },
                icon("plus", 14),
                "Add Secret"
              )
            : null,
          el(
            "button",
            {
              type: "button",
              className: "btn btn-danger btn-sm",
              onClick: () => onDeleteScope(scope.name),
            },
            icon("trash", 14),
            "Delete Scope"
          )
        )
      ),
      el(
        "div",
        { className: "detail-tabs", role: "tablist" },
        el(
          "a",
          {
            href: buildScopePath(scope.name, "secrets"),
            role: "tab",
            "aria-selected": activeTab === "secrets",
            className: `tab-btn ${activeTab === "secrets" ? "active" : ""}`,
            onClick: (e) => {
              e.preventDefault();
              onSwitchTab("secrets");
            },
          },
          secretsTabContent
        ),
        el(
          "a",
          {
            href: buildScopePath(scope.name, "acls"),
            role: "tab",
            "aria-selected": activeTab === "acls",
            className: `tab-btn ${activeTab === "acls" ? "active" : ""}`,
            onClick: (e) => {
              e.preventDefault();
              onSwitchTab("acls");
            },
          },
          aclsTabContent
        )
      )
    ),
    bodyEl
  );
}
