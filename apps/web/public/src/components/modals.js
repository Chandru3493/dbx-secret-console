import { clearNode, el, icon } from "../utils/dom.js";
import {
  MAX_SECRET_BYTES,
  getUtf8ByteLength,
  validateAzureKeyVault,
  validateClientSecret,
  validateScopeName,
  validateSecretKey,
  validateSecretValue,
  validateWorkspaceHost,
} from "../utils/validation.js";
import { formatBytes } from "../utils/encoding.js";

function closeModal() {
  const root = document.getElementById("modal-root");
  if (root) clearNode(root);
}

function showModal({ title, bodyNodes, footerNodes }) {
  const root = document.getElementById("modal-root");
  if (!root) return;
  clearNode(root);

  const onBackdropClick = (e) => {
    if (e.target === backdrop) closeAndCleanup();
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") closeAndCleanup();
  };
  document.addEventListener("keydown", onKeyDown);

  const closeAndCleanup = () => {
    document.removeEventListener("keydown", onKeyDown);
    closeModal();
  };

  const backdrop = el(
    "div",
    { className: "modal-backdrop", role: "dialog", "aria-modal": "true", onClick: onBackdropClick },
    el(
      "div",
      { className: "modal-card" },
      el(
        "div",
        { className: "modal-header" },
        el("h3", { className: "modal-title" }, title),
        el(
          "button",
          { type: "button", className: "btn-icon", "aria-label": "Close", onClick: closeAndCleanup },
          icon("x", 15)
        )
      ),
      el("div", { className: "modal-body" }, ...bodyNodes),
      el("div", { className: "modal-footer" }, ...footerNodes)
    )
  );

  root.appendChild(backdrop);
  return closeAndCleanup;
}

export function openCreateScopeModal({ onSubmit }) {
  let backendType = "DATABRICKS";
  let initialPrincipal = "";

  const nameInput = el("input", {
    className: "input",
    type: "text",
    placeholder: "prod-etl-secrets",
    maxLength: 128,
    autocomplete: "off",
  });

  const backendSelect = el(
    "select",
    { className: "select" },
    el("option", { value: "DATABRICKS" }, "DATABRICKS"),
    el("option", { value: "AZURE_KEYVAULT" }, "AZURE_KEYVAULT")
  );

  const principalSelect = el(
    "select",
    { className: "select" },
    el("option", { value: "" }, "Creator only (default)"),
    el("option", { value: "users" }, "users (all workspace users)")
  );

  const akvResourceInput = el("input", {
    className: "input",
    type: "text",
    placeholder: "/subscriptions/.../vaults/my-vault",
  });

  const akvDnsInput = el("input", {
    className: "input",
    type: "url",
    placeholder: "https://my-vault.vault.azure.net/",
  });

  const akvSection = el(
    "div",
    { className: "field hidden" },
    el("label", { className: "field-label" }, "Azure Key Vault Resource ID"),
    akvResourceInput,
    el("label", { className: "field-label mt-2" }, "Azure Key Vault DNS Name"),
    akvDnsInput
  );

  const errorBox = el("div", { className: "field-error hidden" });
  const submitBtn = el("button", { type: "button", className: "btn btn-primary" }, "Create Scope");

  backendSelect.addEventListener("change", () => {
    backendType = backendSelect.value;
    akvSection.classList.toggle("hidden", backendType !== "AZURE_KEYVAULT");
  });

  principalSelect.addEventListener("change", () => {
    initialPrincipal = principalSelect.value;
  });

  const cancelBtn = el("button", { type: "button", className: "btn btn-secondary" }, "Cancel");

  const close = showModal({
    title: "Create Secret Scope",
    bodyNodes: [
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Scope Name"),
        nameInput,
        el("span", { className: "field-hint" }, "Alphanumeric, '-', '_', '.' (max 128 chars).")
      ),
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Backend Type"),
        backendSelect
      ),
      akvSection,
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Initial Manage Principal"),
        principalSelect
      ),
      errorBox,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener("click", close);
  nameInput.focus();

  submitBtn.addEventListener("click", async () => {
    errorBox.classList.add("hidden");
    const nameErr = validateScopeName(nameInput.value);
    if (nameErr) {
      errorBox.textContent = nameErr;
      errorBox.classList.remove("hidden");
      return;
    }

    const payload = {
      scope: nameInput.value.trim(),
      scope_backend_type: backendType,
      ...(initialPrincipal ? { initial_manage_principal: initialPrincipal } : {}),
    };

    if (backendType === "AZURE_KEYVAULT") {
      const akvErr = validateAzureKeyVault(akvResourceInput.value, akvDnsInput.value);
      if (akvErr) {
        errorBox.textContent = akvErr;
        errorBox.classList.remove("hidden");
        return;
      }
      payload.backend_azure_keyvault = {
        resource_id: akvResourceInput.value.trim(),
        dns_name: akvDnsInput.value.trim(),
      };
    }

    submitBtn.disabled = true;
    submitBtn.classList.add("is-loading");
    submitBtn.textContent = "Creating...";
    try {
      await onSubmit(payload);
      close();
    } catch (err) {
      errorBox.textContent = err.message || "Failed to create scope.";
      errorBox.classList.remove("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = "Create Scope";
    } finally {
      submitBtn.classList.remove("is-loading");
    }
  });
}

export function openPutSecretModal({ scopeName, existingKey = "", existingValue = "", onSubmit }) {
  const isEdit = Boolean(existingKey);

  const keyInput = el("input", {
    className: "input",
    type: "text",
    value: existingKey,
    disabled: isEdit,
    placeholder: "secret-key",
    maxLength: 128,
    autocomplete: "off",
  });

  const valueArea = el("textarea", {
    className: "textarea",
    placeholder: "Enter secret value...",
    value: existingValue || "",
  });

  const sizeCounter = el("span", { className: "field-hint mono" }, "0 B / 128.0 KB");
  const updateSize = () => {
    const bytes = getUtf8ByteLength(valueArea.value);
    sizeCounter.textContent = `${formatBytes(bytes)} / ${formatBytes(MAX_SECRET_BYTES)}`;
  };
  valueArea.addEventListener("input", updateSize);
  updateSize();

  const errorBox = el("div", { className: "field-error hidden" });
  const cancelBtn = el("button", { type: "button", className: "btn btn-secondary" }, "Cancel");
  const submitBtn = el(
    "button",
    { type: "button", className: "btn btn-primary" },
    isEdit ? "Update Secret" : "Save Secret"
  );

  const close = showModal({
    title: isEdit ? `Update Secret (${scopeName})` : `Add Secret (${scopeName})`,
    bodyNodes: [
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Key"),
        keyInput
      ),
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, el("span", {}, "Value"), sizeCounter),
        valueArea
      ),
      errorBox,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener("click", close);
  (isEdit ? valueArea : keyInput).focus();

  submitBtn.addEventListener("click", async () => {
    errorBox.classList.add("hidden");
    const keyErr = validateSecretKey(keyInput.value);
    if (keyErr) {
      errorBox.textContent = keyErr;
      errorBox.classList.remove("hidden");
      return;
    }
    const valErr = validateSecretValue(valueArea.value, "string");
    if (valErr) {
      errorBox.textContent = valErr;
      errorBox.classList.remove("hidden");
      return;
    }

    const payload = {
      scope: scopeName,
      key: keyInput.value.trim(),
      string_value: valueArea.value,
    };

    submitBtn.disabled = true;
    submitBtn.classList.add("is-loading");
    submitBtn.textContent = "Saving...";
    try {
      await onSubmit(payload);
      close();
    } catch (err) {
      errorBox.textContent = err.message || "Failed to save secret.";
      errorBox.classList.remove("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = isEdit ? "Update Secret" : "Save Secret";
    } finally {
      submitBtn.classList.remove("is-loading");
    }
  });
}

export function openDeleteConfirmModal({ title, description, confirmText, requireTypeMatch = false, onConfirm }) {
  const typeInput = el("input", {
    className: "input",
    type: "text",
    placeholder: confirmText,
    autocomplete: "off",
  });
  const errorBox = el("div", { className: "field-error hidden" });
  const cancelBtn = el("button", { type: "button", className: "btn btn-secondary" }, "Cancel");
  const deleteBtn = el(
    "button",
    { type: "button", className: "btn btn-danger", disabled: requireTypeMatch },
    "Delete"
  );

  let isDeleting = false;
  if (requireTypeMatch) {
    typeInput.addEventListener("input", () => {
      if (isDeleting) return;
      deleteBtn.disabled = typeInput.value.trim() !== confirmText;
    });
  }

  const close = showModal({
    title,
    bodyNodes: [
      el("p", { className: "text-md-sec" }, description),
      requireTypeMatch
        ? el(
            "div",
            { className: "field" },
            el("label", { className: "field-label" }, `Type "${confirmText}" to confirm`),
            typeInput
          )
        : null,
      errorBox,
    ],
    footerNodes: [cancelBtn, deleteBtn],
  });

  cancelBtn.addEventListener("click", close);
  if (requireTypeMatch) typeInput.focus();

  deleteBtn.addEventListener("click", async () => {
    if (isDeleting) return;
    isDeleting = true;
    deleteBtn.disabled = true;
    deleteBtn.classList.add("is-loading");
    deleteBtn.textContent = "Deleting...";
    try {
      await onConfirm();
      close();
    } catch (err) {
      isDeleting = false;
      errorBox.textContent = err.message || "Delete failed.";
      errorBox.classList.remove("hidden");
      deleteBtn.disabled = requireTypeMatch && typeInput.value.trim() !== confirmText;
      deleteBtn.textContent = "Delete";
    } finally {
      isDeleting = false;
      deleteBtn.classList.remove("is-loading");
    }
  });
}

export function openAddWorkspaceModal({ onSubmit }) {
  const labelInput = el("input", {
    className: "input",
    type: "text",
    placeholder: "Staging",
  });
  const hostInput = el("input", {
    className: "input",
    type: "url",
    placeholder: "https://adb-1234567890123456.7.azuredatabricks.net",
  });
  const errorBox = el("div", { className: "field-error hidden" });
  const cancelBtn = el("button", { type: "button", className: "btn btn-secondary" }, "Cancel");
  const submitBtn = el("button", { type: "button", className: "btn btn-primary" }, "Add Workspace");

  const close = showModal({
    title: "Add Workspace",
    bodyNodes: [
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Label"),
        labelInput
      ),
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Workspace Host URL"),
        hostInput
      ),
      errorBox,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener("click", close);
  hostInput.focus();

  submitBtn.addEventListener("click", async () => {
    errorBox.classList.add("hidden");
    const check = validateWorkspaceHost(hostInput.value);
    if (!check.valid) {
      errorBox.textContent = check.error;
      errorBox.classList.remove("hidden");
      return;
    }
    submitBtn.disabled = true;
    submitBtn.classList.add("is-loading");
    submitBtn.textContent = "Adding...";
    try {
      await onSubmit({ label: labelInput.value.trim(), workspaceHost: check.normalizedHost });
      close();
    } catch (err) {
      errorBox.textContent = err.message || "Failed to add workspace.";
      errorBox.classList.remove("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = "Add Workspace";
    } finally {
      submitBtn.classList.remove("is-loading");
    }
  });
}

export function openPutAclModal({ scopeName, existingPrincipal = "", existingPermission = "READ", onSubmit }) {
  const isEdit = Boolean(existingPrincipal);
  const principalInput = el("input", {
    className: "input",
    type: "text",
    value: existingPrincipal,
    disabled: isEdit,
    placeholder: "data-scientists",
  });
  const permSelect = el(
    "select",
    { className: "select" },
    el("option", { value: "READ" }, "READ"),
    el("option", { value: "WRITE" }, "WRITE"),
    el("option", { value: "MANAGE" }, "MANAGE")
  );
  permSelect.value = existingPermission;

  const errorBox = el("div", { className: "field-error hidden" });
  const cancelBtn = el("button", { type: "button", className: "btn btn-secondary" }, "Cancel");
  const submitBtn = el("button", { type: "button", className: "btn btn-primary" }, "Save");

  const close = showModal({
    title: isEdit ? `Update ACL (${scopeName})` : `Add ACL (${scopeName})`,
    bodyNodes: [
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Principal"),
        principalInput
      ),
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "Permission"),
        permSelect
      ),
      errorBox,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener("click", close);
  (isEdit ? permSelect : principalInput).focus();

  submitBtn.addEventListener("click", async () => {
    errorBox.classList.add("hidden");
    const p = principalInput.value.trim();
    if (!p) {
      errorBox.textContent = "Principal is required.";
      errorBox.classList.remove("hidden");
      return;
    }
    submitBtn.disabled = true;
    submitBtn.classList.add("is-loading");
    submitBtn.textContent = "Saving...";
    try {
      await onSubmit({ scope: scopeName, principal: p, permission: permSelect.value });
      close();
    } catch (err) {
      errorBox.textContent = err.message || "Failed to save ACL.";
      errorBox.classList.remove("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = "Save";
    } finally {
      submitBtn.classList.remove("is-loading");
    }
  });
}

export function openRotateSecretModal({ onSubmit }) {
  let visible = false;
  const secretInput = el("input", {
    className: "input",
    type: "password",
    placeholder: "New Client Secret",
    autocomplete: "new-password",
  });
  const toggleBtn = el(
    "button",
    {
      type: "button",
      className: "btn-icon input-action-btn",
      "aria-label": "Toggle visibility",
    },
    icon("eye", 15)
  );
  toggleBtn.addEventListener("click", () => {
    visible = !visible;
    secretInput.type = visible ? "text" : "password";
    clearNode(toggleBtn);
    toggleBtn.appendChild(icon(visible ? "eyeOff" : "eye", 15));
  });

  const errorBox = el("div", { className: "field-error hidden" });
  const cancelBtn = el("button", { type: "button", className: "btn btn-secondary" }, "Cancel");
  const submitBtn = el("button", { type: "button", className: "btn btn-primary" }, "Update Secret");

  const close = showModal({
    title: "Rotate Client Secret",
    bodyNodes: [
      el(
        "div",
        { className: "field" },
        el("label", { className: "field-label" }, "New Client Secret"),
        el("div", { className: "input-with-action" }, secretInput, toggleBtn)
      ),
      errorBox,
    ],
    footerNodes: [cancelBtn, submitBtn],
  });

  cancelBtn.addEventListener("click", close);
  secretInput.focus();

  submitBtn.addEventListener("click", async () => {
    errorBox.classList.add("hidden");
    const err = validateClientSecret(secretInput.value);
    if (err) {
      errorBox.textContent = err;
      errorBox.classList.remove("hidden");
      return;
    }
    submitBtn.disabled = true;
    submitBtn.classList.add("is-loading");
    submitBtn.textContent = "Updating...";
    try {
      await onSubmit(secretInput.value.trim());
      close();
    } catch (e) {
      errorBox.textContent = e.message || "Failed to update secret.";
      errorBox.classList.remove("hidden");
      submitBtn.disabled = false;
      submitBtn.textContent = "Update Secret";
    } finally {
      submitBtn.classList.remove("is-loading");
    }
  });
}
