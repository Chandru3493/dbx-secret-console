import { el } from "../utils/dom.js";

export function renderBootstrapIntroSkeleton() {
  const featurePlaceholders = [];
  for (let i = 0; i < 4; i += 1) {
    featurePlaceholders.push(
      el(
        "div",
        { className: "intro-feature-item" },
        el("div", { className: "skel skel-feature-icon" }),
        el(
          "div",
          { className: "skel-feature-body" },
          el("div", { className: "skel skel-feature-title" }),
          el("div", { className: "skel skel-feature-desc" })
        )
      )
    );
  }

  return el(
    "div",
    {
      className: "intro-split",
      "aria-busy": "true",
      role: "status",
      "aria-label": "Loading DBX Secret Console",
    },
    el(
      "section",
      { className: "intro-left" },
      el(
        "div",
        { className: "intro-brand" },
        el("img", {
          src: "/assets/Databricks-Emblem.png",
          alt: "Databricks",
          className: "intro-brand-emblem",
        }),
        el(
          "div",
          {},
          el("span", { className: "intro-brand-title" }, "DBX Secret Console"),
          el("span", { className: "intro-brand-sub" }, "Databricks secret scope management")
        )
      ),
      el(
        "div",
        { className: "intro-card-wrap" },
        el(
          "div",
          { className: "intro-card", "aria-hidden": "true" },
          el("div", { className: "skel skel-intro-title" }),
          el("div", { className: "skel skel-intro-sub" }),
          el(
            "div",
            { className: "connect-form" },
            el(
              "div",
              { className: "field" },
              el("span", { className: "skel skel-label" }),
              el("div", { className: "skel skel-input" })
            ),
            el(
              "div",
              { className: "field" },
              el("span", { className: "skel skel-label" }),
              el("div", { className: "skel skel-input" })
            ),
            el(
              "div",
              { className: "field" },
              el(
                "div",
                { className: "field-label" },
                el("span", { className: "skel skel-label" }),
                el("span", { className: "skel skel-inline-btn" })
              ),
              el(
                "div",
                { className: "host-list" },
                el(
                  "div",
                  { className: "host-row" },
                  el("div", { className: "skel skel-input" }),
                  el("div", { className: "skel skel-input" }),
                  el("span", { className: "skel skel-icon-box" })
                )
              )
            ),
            el("div", { className: "skel skel-btn-connect" })
          )
        )
      ),
      el("footer", { className: "intro-footer" }, "© 2026 DBX Secret Console")
    ),
    el(
      "section",
      { className: "intro-right" },
      el(
        "div",
        { className: "intro-right-inner", "aria-hidden": "true" },
        el(
          "div",
          { className: "skel-hero-lines" },
          el("div", { className: "skel skel-hero-line" }),
          el("div", { className: "skel skel-hero-line" })
        ),
        el(
          "div",
          { className: "skel-desc-lines" },
          el("div", { className: "skel skel-desc-line" }),
          el("div", { className: "skel skel-desc-line" })
        ),
        el("div", { className: "intro-feature-list" }, ...featurePlaceholders)
      )
    )
  );
}

function renderTopBarSkeleton() {
  return el(
    "header",
    { className: "topbar" },
    el(
      "div",
      { className: "topbar-left" },
      el(
        "div",
        { className: "topbar-brand" },
        el("img", { src: "/assets/Databricks-Emblem.png", alt: "Databricks" }),
        el("span", { className: "topbar-brand-title" }, "DBX Secret Console")
      )
    ),
    el(
      "div",
      { className: "topbar-right", "aria-hidden": "true" },
      el(
        "div",
        { className: "workspace-switcher" },
        el(
          "div",
          { className: "switcher-trigger switcher-trigger-skel" },
          el(
            "div",
            { className: "switcher-meta" },
            el("span", { className: "skel skel-switcher-label" }),
            el("span", { className: "skel skel-switcher-host" })
          ),
          el("span", { className: "skel skel-switcher-caret" })
        )
      ),
      el("span", { className: "skel skel-topbar-btn" })
    )
  );
}

export function renderFilterPillsSkeleton() {
  return el(
    "div",
    { className: "filter-pills", "aria-hidden": "true" },
    el("span", { className: "skel skel-filter-pill" }),
    el("span", { className: "skel skel-filter-pill" }),
    el("span", { className: "skel skel-filter-pill" })
  );
}

export function renderScopesSkeletonItems(count = 6) {
  const items = [];
  for (let i = 0; i < count; i += 1) {
    items.push(
      el(
        "div",
        { className: "scope-item scope-item-skel", "aria-hidden": "true" },
        el(
          "div",
          { className: "scope-item-top" },
          el("span", { className: "skel skel-scope-name" }),
          el("span", { className: "skel skel-tag" })
        ),
        el(
          "div",
          { className: "scope-item-meta" },
          el("span", { className: "skel skel-scope-meta" })
        )
      )
    );
  }
  return items;
}

export function renderSecretsTableSkeletonRows(count = 5) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    rows.push(
      el(
        "tr",
        { className: "skel-table-row", "aria-hidden": "true" },
        el("td", {}, el("span", { className: "skel skel-key-cell" })),
        el(
          "td",
          {},
          el(
            "div",
            { className: "secret-value-cell" },
            el("span", { className: "secret-value-box skel skel-value-box" }),
            el("span", { className: "skel skel-icon-box" })
          )
        ),
        el("td", {}, el("span", { className: "skel skel-ts-cell" })),
        el(
          "td",
          {},
          el(
            "div",
            { className: "row-actions" },
            el("span", { className: "skel skel-icon-box" }),
            el("span", { className: "skel skel-icon-box" }),
            el("span", { className: "skel skel-icon-box" })
          )
        )
      )
    );
  }
  return rows;
}

export function renderAclsTableSkeletonRows(count = 4) {
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    rows.push(
      el(
        "tr",
        { className: "skel-table-row", "aria-hidden": "true" },
        el("td", {}, el("span", { className: "skel skel-principal-cell" })),
        el("td", {}, el("span", { className: "skel skel-perm-tag" })),
        el(
          "td",
          {},
          el(
            "div",
            { className: "row-actions" },
            el("span", { className: "skel skel-icon-box" }),
            el("span", { className: "skel skel-icon-box" })
          )
        )
      )
    );
  }
  return rows;
}

export function renderDetailPaneSkeleton({ tab = "secrets" } = {}) {
  const isAcls = tab === "acls";

  const bodyContent = isAcls
    ? el(
        "div",
        { className: "stack-sm" },
        el(
          "div",
          { className: "toolbar-row", "aria-hidden": "true" },
          el("span", { className: "skel skel-toolbar-label" }),
          el("span", { className: "skel skel-btn-sm skel-btn-acl" })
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
                el("th", {}, "Principal"),
                el("th", {}, "Permission"),
                el("th", { className: "th-right" }, "Actions")
              )
            ),
            el(
              "tbody",
              { "aria-busy": "true", "aria-label": "Loading scope permissions" },
              ...renderAclsTableSkeletonRows(4)
            )
          )
        )
      )
    : [
        el(
          "div",
          { className: "toolbar-row", "aria-hidden": "true" },
          el("span", { className: "skel skel-toolbar-search" }),
          el("span", { className: "skel skel-counter" })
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
        ),
      ];

  return el(
    "section",
    { className: "detail-pane", "aria-busy": "true", "aria-label": "Loading scope details" },
    el(
      "div",
      { className: "detail-header", "aria-hidden": "true" },
      el(
        "div",
        { className: "detail-header-top" },
        el(
          "div",
          { className: "detail-scope-title" },
          el("span", { className: "skel skel-detail-title" })
        ),
        el(
          "div",
          { className: "detail-actions" },
          el("span", { className: "skel skel-btn-sm" }),
          el("span", { className: "skel skel-btn-sm" })
        )
      ),
      el(
        "div",
        { className: "detail-tabs" },
        el(
          "span",
          { className: `skel-tab-wrap ${!isAcls ? "active" : ""}` },
          el("span", { className: "skel skel-tab" })
        ),
        el(
          "span",
          { className: `skel-tab-wrap ${isAcls ? "active" : ""}` },
          el("span", { className: "skel skel-tab" })
        )
      )
    ),
    el("div", { className: "detail-body" }, bodyContent)
  );
}

export function renderBootstrapWorkspaceSkeleton({ tab = "secrets" } = {}) {
  const scopesPane = el(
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
          { className: "row-gap-xs", "aria-hidden": "true" },
          el("span", { className: "skel skel-icon-box" }),
          el("span", { className: "skel skel-btn-sm" })
        )
      ),
      el("div", { className: "skel skel-input-sm", "aria-hidden": "true" }),
      renderFilterPillsSkeleton()
    ),
    el(
      "div",
      { className: "scopes-list", "aria-busy": "true", "aria-label": "Loading secret scopes" },
      ...renderScopesSkeletonItems(6)
    )
  );

  return el(
    "div",
    {
      className: "workspace-shell",
      "aria-busy": "true",
      role: "status",
      "aria-label": "Loading workspace",
    },
    renderTopBarSkeleton(),
    el(
      "div",
      { className: "workspace-body" },
      el(
        "main",
        { className: "main-content" },
        el(
          "div",
          { className: "split-view" },
          scopesPane,
          renderDetailPaneSkeleton({ tab })
        )
      )
    )
  );
}
