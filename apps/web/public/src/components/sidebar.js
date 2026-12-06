import { el, icon } from "../utils/dom.js";

export function renderSidebar({ activePage, onNavigate }) {
  const items = [
    { page: "scopes", path: "/scopes", label: "Secret Scopes", iconName: "layers" },
    { page: "connections", path: "/connections", label: "Connections", iconName: "server" },
  ];

  return el(
    "aside",
    { className: "nav-rail", "aria-label": "Navigation" },
    ...items.map((item) =>
      el(
        "a",
        {
          href: item.path,
          className: `nav-item ${activePage === item.page ? "active" : ""}`,
          onClick: (e) => {
            e.preventDefault();
            onNavigate(item.path);
          },
        },
        icon(item.iconName, 15),
        el("span", {}, item.label)
      )
    )
  );
}
