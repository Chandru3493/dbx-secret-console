import { api } from "./api/client.js";
import { renderIntroPage } from "./components/introPage.js";
import { renderScopesPanel } from "./components/scopesPanel.js";
import { renderSecretsPanel } from "./components/secretsPanel.js";
import { showToast } from "./components/toast.js";
import { renderTopBar } from "./components/topBar.js";
import { buildScopePath, navigateTo, parseRoute } from "./router.js";
import { store } from "./state/store.js";
import { clearNode, el } from "./utils/dom.js";
import { decodeBase64ToUtf8 } from "./utils/encoding.js";

// Start session check immediately while initial DOM modules settle.
const initialSessionPromise = api.getSession().catch(() => null);

let modalsModulePromise = null;
function loadModals() {
  if (!modalsModulePromise) {
    modalsModulePromise = import("./components/modals.js");
  }
  return modalsModulePromise;
}

let pendingPostConnectPath = null;

async function loadScopeDetails(workspaceId, scopeName, tab = "secrets") {
  store.clearRevealedSecrets();
  const scope = store.getState().scopes.find((s) => s.name === scopeName);
  if (!scope) {
    store.setState({
      selectedScopeName: null,
      secrets: [],
      acls: [],
      route: { page: "scopes", scopeName: null, tab: "secrets" },
    });
    return;
  }

  store.setState({
    selectedScopeName: scopeName,
    secretSearch: "",
    secrets: [],
    acls: [],
    route: { page: "scopes", scopeName, tab },
  });

  if (scope.backend_type === "DATABRICKS") {
    api
      .listSecrets(workspaceId, scopeName)
      .then((secretsRes) => {
        if (store.getState().selectedScopeName !== scopeName) return;
        store.setState({ secrets: secretsRes.secrets || [] });
      })
      .catch((err) => {
        if (store.getState().selectedScopeName !== scopeName) return;
        showToast({ title: "Error loading secrets", message: err.message, variant: "error" });
      });
  }

  api
    .listAcls(workspaceId, scopeName)
    .then((aclsRes) => {
      if (store.getState().selectedScopeName !== scopeName) return;
      store.setState({ acls: aclsRes.items || [] });
    })
    .catch((err) => {
      const current = store.getState();
      if (current.selectedScopeName === scopeName && current.route.tab === "acls") {
        showToast({ title: "Error loading ACLs", message: err.message, variant: "error" });
      }
    });
}

async function loadWorkspaceContext(
  workspaceId,
  preferredScopeName = null,
  preferredTab = "secrets",
  preloadedScopes = null
) {
  store.clearRevealedSecrets();
  store.setState({
    activeWorkspaceId: workspaceId,
    loading: !preloadedScopes,
    liveAccount: null,
    scopes: preloadedScopes || [],
    secrets: [],
    acls: [],
    selectedScopeName: null,
  });

  // Fetch live account metadata in the background without blocking scope/secret rendering.
  api
    .fetchLiveAccountInfo(workspaceId)
    .then((liveAccount) => {
      if (store.getState().activeWorkspaceId === workspaceId) {
        store.setState({ liveAccount });
      }
    })
    .catch(() => {
      // Non-fatal; workspace scopes still remain functional.
    });

  try {
    const scopes = preloadedScopes || (await api.listScopes(workspaceId)).scopes || [];
    const targetScope =
      (preferredScopeName && scopes.some((s) => s.name === preferredScopeName)
        ? preferredScopeName
        : scopes[0]?.name) || null;

    store.setState({
      scopes,
      selectedScopeName: targetScope,
      loading: false,
    });

    if (targetScope) {
      navigateTo(buildScopePath(targetScope, preferredTab), { replace: true });
      await loadScopeDetails(workspaceId, targetScope, preferredTab);
    } else {
      navigateTo("/scopes", { replace: true });
    }
  } catch (err) {
    store.setState({ loading: false });
    showToast({ title: "Failed to load workspace", message: err.message, variant: "error" });
  }
}

async function applyRoute(pathname, { replace = false } = {}) {
  const state = store.getState();
  const parsed = parseRoute(pathname);

  if (!state.connected) {
    if (parsed.page !== "intro") {
      pendingPostConnectPath = pathname;
      navigateTo("/", { replace: true });
    }
    store.setState({ route: { page: "intro", scopeName: null, tab: "secrets" } });
    return;
  }

  if (parsed.page === "intro" || parsed.page === "unknown") {
    const fallbackScope = state.selectedScopeName || state.scopes[0]?.name || null;
    const targetPath = buildScopePath(fallbackScope, "secrets");
    navigateTo(targetPath, { replace: true });
    store.setState({
      route: { page: "scopes", scopeName: fallbackScope, tab: "secrets" },
    });
    return;
  }

  const requestedScope = parsed.scopeName;
  const tab = parsed.tab || "secrets";
  const matched = requestedScope && state.scopes.find((s) => s.name === requestedScope);

  if (matched) {
    const targetPath = buildScopePath(matched.name, tab);
    navigateTo(targetPath, { replace });
    if (matched.name !== state.selectedScopeName) {
      await loadScopeDetails(state.activeWorkspaceId, matched.name, tab);
    } else {
      store.setState({ route: { page: "scopes", scopeName: matched.name, tab } });
    }
    return;
  }

  const fallback = state.selectedScopeName || state.scopes[0]?.name || null;
  const targetPath = buildScopePath(fallback, tab);
  navigateTo(targetPath, { replace: true });
  if (fallback && fallback !== state.selectedScopeName) {
    await loadScopeDetails(state.activeWorkspaceId, fallback, tab);
  } else {
    store.setState({ route: { page: "scopes", scopeName: fallback, tab } });
  }
}

function goToPath(path) {
  navigateTo(path);
  applyRoute(path);
}

async function handleConnect(payload) {
  store.setState({ connecting: true });
  try {
    const res = await api.connectServicePrincipal(payload);
    const firstWsId = res.workspaces[0]?.id;
    const desired = pendingPostConnectPath ? parseRoute(pendingPostConnectPath) : null;
    pendingPostConnectPath = null;

    const initialRoute = {
      page: "scopes",
      scopeName: desired?.scopeName || null,
      tab: desired?.tab || "secrets",
    };

    store.setState({
      connected: true,
      connecting: false,
      route: initialRoute,
      servicePrincipal: res.servicePrincipal,
      workspaces: res.workspaces,
      activeWorkspaceId: firstWsId,
    });

    await loadWorkspaceContext(
      firstWsId,
      initialRoute.scopeName,
      initialRoute.tab,
      res.initialScopes || null
    );
  } catch (err) {
    store.setState({ connecting: false });
    throw err;
  }
}

async function handleToggleRevealSecret(key) {
  const state = store.getState();
  if (state.revealedSecrets.has(key)) {
    store.hideSecret(key);
    return;
  }

  try {
    const res = await api.getSecret(state.activeWorkspaceId, state.selectedScopeName, key);
    const utf8Value = decodeBase64ToUtf8(res.value);
    store.revealSecret(key, utf8Value);
  } catch (err) {
    showToast({ title: "Failed to reveal secret", message: err.message, variant: "error" });
  }
}

async function handleCopySecret(key, value) {
  try {
    await navigator.clipboard.writeText(value);
    showToast({ title: "Copied", message: `${key} copied to clipboard.`, durationMs: 2200 });
  } catch {
    showToast({ title: "Copy failed", message: "Copy the revealed value manually.", variant: "warning" });
  }
}

function renderApp() {
  const root = document.getElementById("app");
  if (!root) return;
  const state = store.getState();
  clearNode(root);

  if (!state.connected || state.route.page === "intro") {
    root.appendChild(
      renderIntroPage({
        connecting: state.connecting,
        onConnect: handleConnect,
      })
    );
    return;
  }

  const mainArea = el(
    "main",
    { className: "main-content" },
    el(
      "div",
      { className: "split-view" },
      renderScopesPanel({
        state,
        onSelectScope: (scopeName) => goToPath(buildScopePath(scopeName, "secrets")),
        onRefreshScopes: () =>
          loadWorkspaceContext(state.activeWorkspaceId, state.selectedScopeName, state.route.tab),
        onSearchChange: (val) => store.setSilent({ scopeSearch: val }),
        onFilterChange: (filter) => store.setState({ scopeBackendFilter: filter }),
        onOpenCreateScope: async () => {
          const { openCreateScopeModal } = await loadModals();
          openCreateScopeModal({
            onSubmit: async (payload) => {
              await api.createScope(state.activeWorkspaceId, payload);
              showToast({ title: "Scope created", message: payload.scope });
              const scopesRes = await api.listScopes(state.activeWorkspaceId);
              store.setState({ scopes: scopesRes.scopes || [] });
              goToPath(buildScopePath(payload.scope, "secrets"));
            },
          });
        },
      }),
      renderSecretsPanel({
        state,
        onSwitchTab: (tab) => goToPath(buildScopePath(state.selectedScopeName, tab)),
        onSecretSearchChange: (val) => store.setSilent({ secretSearch: val }),
        onToggleRevealSecret: handleToggleRevealSecret,
        onCopySecret: handleCopySecret,
        onOpenAddSecret: async () => {
          const { openPutSecretModal } = await loadModals();
          openPutSecretModal({
            scopeName: state.selectedScopeName,
            onSubmit: async (payload) => {
              await api.putSecret(state.activeWorkspaceId, payload);
              showToast({ title: "Secret saved", message: payload.key });
              await loadScopeDetails(state.activeWorkspaceId, state.selectedScopeName, "secrets");
            },
          });
        },
        onOpenEditSecret: async (key) => {
          const { openPutSecretModal } = await loadModals();
          const prefill = state.revealedSecrets.get(key) || "";
          openPutSecretModal({
            scopeName: state.selectedScopeName,
            existingKey: key,
            existingValue: prefill,
            onSubmit: async (payload) => {
              await api.putSecret(state.activeWorkspaceId, payload);
              store.hideSecret(key);
              showToast({ title: "Secret updated", message: key });
              await loadScopeDetails(state.activeWorkspaceId, state.selectedScopeName, "secrets");
            },
          });
        },
        onDeleteSecret: async (key) => {
          const { openDeleteConfirmModal } = await loadModals();
          openDeleteConfirmModal({
            title: "Delete Secret",
            description: `Delete "${key}" from scope "${state.selectedScopeName}"?`,
            confirmText: key,
            requireTypeMatch: false,
            onConfirm: async () => {
              await api.deleteSecret(state.activeWorkspaceId, state.selectedScopeName, key);
              store.hideSecret(key);
              showToast({ title: "Secret deleted", message: key });
              await loadScopeDetails(state.activeWorkspaceId, state.selectedScopeName, "secrets");
            },
          });
        },
        onDeleteScope: async (scopeName) => {
          const { openDeleteConfirmModal } = await loadModals();
          openDeleteConfirmModal({
            title: "Delete Scope",
            description: `Permanently delete scope "${scopeName}" and all its secrets?`,
            confirmText: scopeName,
            requireTypeMatch: true,
            onConfirm: async () => {
              await api.deleteScope(state.activeWorkspaceId, scopeName);
              showToast({ title: "Scope deleted", message: scopeName });
              await loadWorkspaceContext(state.activeWorkspaceId);
            },
          });
        },
        onOpenPutAcl: async (existing) => {
          const { openPutAclModal } = await loadModals();
          openPutAclModal({
            scopeName: state.selectedScopeName,
            existingPrincipal: existing?.principal || "",
            existingPermission: existing?.permission || "READ",
            onSubmit: async (payload) => {
              await api.putAcl(state.activeWorkspaceId, payload);
              showToast({ title: "ACL saved", message: `${payload.principal}: ${payload.permission}` });
              const aclsRes = await api.listAcls(state.activeWorkspaceId, state.selectedScopeName);
              store.setState({ acls: aclsRes.items || [] });
            },
          });
        },
        onDeleteAcl: async (principal) => {
          const { openDeleteConfirmModal } = await loadModals();
          openDeleteConfirmModal({
            title: "Delete ACL",
            description: `Remove "${principal}" from scope "${state.selectedScopeName}"?`,
            confirmText: principal,
            requireTypeMatch: false,
            onConfirm: async () => {
              await api.deleteAcl(state.activeWorkspaceId, {
                scope: state.selectedScopeName,
                principal,
              });
              showToast({ title: "ACL removed", message: principal });
              const aclsRes = await api.listAcls(state.activeWorkspaceId, state.selectedScopeName);
              store.setState({ acls: aclsRes.items || [] });
            },
          });
        },
      })
    )
  );

  root.appendChild(
    el(
      "div",
      { className: "workspace-shell" },
      renderTopBar({
        state,
        onNavigate: goToPath,
        onSwitchWorkspace: (wsId) => loadWorkspaceContext(wsId),
        onOpenAddWorkspace: async () => {
          const { openAddWorkspaceModal } = await loadModals();
          openAddWorkspaceModal({
            onSubmit: async (wsPayload) => {
              const added = await api.addWorkspaceHost(wsPayload);
              store.setState({ workspaces: [...state.workspaces, added] });
              showToast({ title: "Workspace added", message: added.label });
              await loadWorkspaceContext(added.id);
            },
          });
        },
        onRemoveWorkspace: async (wsId) => {
          try {
            await api.removeWorkspaceHost(wsId);
            const remaining = state.workspaces.filter((w) => w.id !== wsId);
            store.setState({ workspaces: remaining });
            if (state.activeWorkspaceId === wsId && remaining[0]) {
              await loadWorkspaceContext(remaining[0].id);
            }
            showToast({ title: "Workspace removed" });
          } catch (err) {
            showToast({ title: "Failed to remove workspace", message: err.message, variant: "error" });
          }
        },
        onOpenRotateSecret: async () => {
          const { openRotateSecretModal } = await loadModals();
          openRotateSecretModal({
            onSubmit: async (newSecret) => {
              const updatedSp = await api.rotateClientSecret(newSecret);
              store.setState({ servicePrincipal: updatedSp });
              showToast({ title: "Client secret updated" });
            },
          });
        },
        onDisconnect: async () => {
          try {
            await api.disconnect();
          } catch {
            // clear local state regardless
          }
          pendingPostConnectPath = null;
          store.resetSession();
          navigateTo("/", { replace: true });
        },
      }),
      el("div", { className: "workspace-body" }, mainArea)
    )
  );
}

window.addEventListener("popstate", () => {
  applyRoute(window.location.pathname, { replace: true });
});

store.subscribe(renderApp);

async function bootstrap() {
  const initialPath = window.location.pathname;
  const session = await initialSessionPromise;
  if (session && session.connected && session.workspaces?.length) {
    const firstWsId = session.workspaces[0].id;
    const parsed = parseRoute(initialPath);
    const targetRoute = {
      page: "scopes",
      scopeName: parsed.scopeName || null,
      tab: parsed.tab || "secrets",
    };

    store.setState({
      connected: true,
      route: targetRoute,
      servicePrincipal: session.servicePrincipal,
      workspaces: session.workspaces,
      activeWorkspaceId: firstWsId,
    });

    await loadWorkspaceContext(firstWsId, targetRoute.scopeName, targetRoute.tab);
    return;
  }

  applyRoute(initialPath, { replace: true });
  renderApp();
}

bootstrap();
