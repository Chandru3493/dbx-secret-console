import { el, icon } from "../utils/dom.js";
import { renderAclsTableSkeletonRows } from "./skeletons.js";

export function renderAclsTab({ scopeName, acls, loading = false, onOpenPutAcl, onDeleteAcl }) {
  return el(
    "div",
    { className: "stack-sm" },
    el(
      "div",
      { className: "toolbar-row" },
      el("span", { className: "text-sm-sec" }, `Scope ACLs for ${scopeName}`),
      el(
        "button",
        {
          type: "button",
          className: "btn btn-primary btn-sm",
          onClick: () => onOpenPutAcl(),
        },
        icon("plus", 14),
        "Add ACL"
      )
    ),
    el(
      "div",
      { className: "table-card" },
      loading
        ? el(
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
        : acls.length === 0
          ? el(
              "div",
              { className: "empty-state pad-table-empty" },
              el("h3", {}, "No ACLs found"),
              el("p", {}, `Add a principal permission rule for "${scopeName}".`)
            )
          : el(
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
                {},
                ...acls.map((item) =>
                  el(
                    "tr",
                    {},
                    el("td", { className: "mono fw-600" }, item.principal),
                    el("td", {}, el("span", { className: "tag" }, item.permission)),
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
                            title: "Edit ACL",
                            "aria-label": `Edit ACL for ${item.principal}`,
                            onClick: () => onOpenPutAcl(item),
                          },
                          icon("edit", 14)
                        ),
                        el(
                          "button",
                          {
                            type: "button",
                            className: "btn-icon danger",
                            title: "Delete ACL",
                            "aria-label": `Delete ACL for ${item.principal}`,
                            onClick: () => onDeleteAcl(item.principal),
                          },
                          icon("trash", 14)
                        )
                      )
                    )
                  )
                )
              )
            )
    )
  );
}
