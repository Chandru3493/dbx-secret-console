import { clearNode, el, icon } from "../utils/dom.js";
import { validateClientId, validateClientSecret, validateWorkspaceHost } from "../utils/validation.js";

export function renderIntroPage({ onConnect }) {
  let showSecret = false;
  let isSubmitting = false;
  const hostEntries = [{ label: "Production", workspaceHost: "" }];

  const clientIdInput = el("input", {
    id: "sp-client-id",
    className: "input",
    type: "text",
    placeholder: "Service Principal Client ID",
    autocomplete: "off",
  });

  const clientSecretInput = el("input", {
    id: "sp-client-secret",
    className: "input",
    type: "password",
    placeholder: "Client Secret",
    autocomplete: "new-password",
  });

  const secretEyeBtn = el(
    "button",
    {
      type: "button",
      className: "btn-icon input-action-btn",
      "aria-label": "Toggle client secret visibility",
      onClick: () => {
        showSecret = !showSecret;
        clientSecretInput.type = showSecret ? "text" : "password";
        clearNode(secretEyeBtn);
        secretEyeBtn.appendChild(icon(showSecret ? "eyeOff" : "eye", 15));
      },
    },
    icon("eye", 15)
  );

  const hostsContainer = el("div", { className: "host-list" });
  const formError = el("div", { className: "field-error hidden" });

  function renderHostRows() {
    clearNode(hostsContainer);
    hostEntries.forEach((entry, idx) => {
      const labelInput = el("input", {
        className: "input",
        type: "text",
        value: entry.label,
        disabled: isSubmitting,
        placeholder: "Label",
        "aria-label": `Workspace ${idx + 1} label`,
        onInput: (e) => {
          hostEntries[idx].label = e.target.value;
        },
      });

      const urlInput = el("input", {
        className: "input",
        type: "url",
        value: entry.workspaceHost,
        disabled: isSubmitting,
        placeholder: "https://adb-123456.7.azuredatabricks.net",
        "aria-label": `Workspace ${idx + 1} host URL`,
        onInput: (e) => {
          hostEntries[idx].workspaceHost = e.target.value;
        },
      });

      const removeBtn = el(
        "button",
        {
          type: "button",
          className: "btn-icon danger",
          disabled: isSubmitting || hostEntries.length <= 1,
          title: "Remove host",
          "aria-label": "Remove workspace host",
          onClick: () => {
            if (!isSubmitting && hostEntries.length > 1) {
              hostEntries.splice(idx, 1);
              renderHostRows();
            }
          },
        },
        icon("trash", 14)
      );

      hostsContainer.appendChild(el("div", { className: "host-row" }, labelInput, urlInput, removeBtn));
    });
  }

  renderHostRows();

  const addHostBtn = el(
    "button",
    {
      type: "button",
      className: "btn btn-ghost btn-sm",
      onClick: () => {
        if (isSubmitting) return;
        hostEntries.push({ label: `Workspace ${hostEntries.length + 1}`, workspaceHost: "" });
        renderHostRows();
      },
    },
    icon("plus", 14),
    "Add host"
  );

  const submitBtn = el(
    "button",
    { type: "submit", className: "btn-connect" },
    "Connect workspace"
  );

  function setSubmitting(next) {
    isSubmitting = next;
    clientIdInput.disabled = next;
    clientSecretInput.disabled = next;
    secretEyeBtn.disabled = next;
    addHostBtn.disabled = next;
    for (const input of hostsContainer.querySelectorAll("input")) {
      input.disabled = next;
    }
    for (const btn of hostsContainer.querySelectorAll("button")) {
      btn.disabled = next || hostEntries.length <= 1;
    }
    submitBtn.disabled = next;
    submitBtn.classList.toggle("is-loading", next);
    submitBtn.textContent = next ? "Connecting..." : "Connect workspace";
  }

  const form = el(
    "form",
    {
      className: "connect-form",
      novalidate: true,
      onSubmit: async (e) => {
        e.preventDefault();
        if (isSubmitting) return;
        formError.classList.add("hidden");

        const idErr = validateClientId(clientIdInput.value);
        if (idErr) {
          formError.textContent = idErr;
          formError.classList.remove("hidden");
          clientIdInput.focus();
          return;
        }
        const secErr = validateClientSecret(clientSecretInput.value);
        if (secErr) {
          formError.textContent = secErr;
          formError.classList.remove("hidden");
          clientSecretInput.focus();
          return;
        }

        for (let i = 0; i < hostEntries.length; i += 1) {
          const check = validateWorkspaceHost(hostEntries[i].workspaceHost);
          if (!check.valid) {
            formError.textContent = `Workspace ${i + 1}: ${check.error}`;
            formError.classList.remove("hidden");
            return;
          }
        }

        setSubmitting(true);
        try {
          await onConnect({
            clientId: clientIdInput.value.trim(),
            clientSecret: clientSecretInput.value.trim(),
            hosts: hostEntries.map((h) => ({
              label: h.label.trim(),
              workspaceHost: h.workspaceHost.trim(),
            })),
          });
        } catch (err) {
          setSubmitting(false);
          formError.textContent = err.message || "Failed to connect.";
          formError.classList.remove("hidden");
        }
      },
    },
    el(
      "div",
      { className: "field" },
      el("label", { className: "field-label", for: "sp-client-id" }, "Client ID"),
      clientIdInput
    ),
    el(
      "div",
      { className: "field" },
      el("label", { className: "field-label", for: "sp-client-secret" }, "Client Secret"),
      el("div", { className: "input-with-action" }, clientSecretInput, secretEyeBtn)
    ),
    el(
      "div",
      { className: "field" },
      el(
        "div",
        { className: "field-label" },
        el("span", {}, "Workspace Hosts"),
        addHostBtn
      ),
      hostsContainer
    ),
    formError,
    submitBtn
  );

  const features = [
    {
      iconName: "layers",
      tone: "tone-blue",
      title: "Multi-workspace switching",
      desc: "Switch across AWS, Azure, and GCP workspaces under one SP.",
    },
    {
      iconName: "eye",
      tone: "tone-teal",
      title: "On-demand secret reveal",
      desc: "Keys stay masked until you click to fetch and view them live.",
    },
    {
      iconName: "alertTriangle",
      tone: "tone-amber",
      title: "Key Vault protection",
      desc: "Blocks edits on scopes managed externally by Azure Key Vault.",
    },
    {
      iconName: "lock",
      tone: "tone-slate",
      title: "Encrypted credentials",
      desc: "Secrets stay out of the DB; SP credentials stay encrypted.",
    },
  ];

  return el(
    "div",
    { className: "intro-split" },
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
          { className: "intro-card" },
          el("h2", { className: "intro-card-title" }, "Welcome"),
          el(
            "p",
            { className: "intro-card-sub" },
            "Connect your Workspace Admin Service Principal."
          ),
          form
        )
      ),
      el(
        "footer",
        { className: "intro-footer" },
        el("span", {}, "© 2026 DBX Secret Console"),
        el("span", { "aria-hidden": "true" }, "·"),
        el(
          "a",
          {
            href: "https://github.com/Chandru3493/dbx-secret-console",
            target: "_blank",
            rel: "noopener noreferrer",
          },
          "Open Source (MIT)"
        ),
        el("span", { "aria-hidden": "true" }, "·"),
        el(
          "a",
          {
            href: "https://github.com/Chandru3493/dbx-secret-console/blob/main/SECURITY.md",
            target: "_blank",
            rel: "noopener noreferrer",
          },
          "Security Policy"
        )
      )
    ),
    el(
      "section",
      { className: "intro-right" },
      el(
        "div",
        { className: "intro-right-inner" },
        el(
          "h1",
          { className: "intro-hero-title" },
          "Manage Databricks secret scopes, all in one place."
        ),
        el(
          "p",
          { className: "intro-hero-desc" },
          "Databricks provides no native UI for secret scopes. Connect a Workspace Admin Service Principal to browse scopes, reveal keys, and manage secrets or ACLs using ",
          el("strong", {}, "/api/2.0/secrets"),
          "."
        ),
        el(
          "div",
          { className: "intro-feature-list" },
          ...features.map((f) =>
            el(
              "div",
              { className: "intro-feature-item" },
              el("div", { className: `intro-feature-icon ${f.tone}` }, icon(f.iconName, 16)),
              el(
                "div",
                {},
                el("h3", { className: "intro-feature-title" }, f.title),
                el("p", { className: "intro-feature-desc" }, f.desc)
              )
            )
          )
        )
      )
    )
  );
}
