import { api } from "./api/client.js";
import { renderCredentialsView } from "./components/credentialsView.js";
import { renderIntroPage } from "./components/introPage.js";
import {
  openAddWorkspaceModal,
  openCreateScopeModal,
  openDeleteConfirmModal,
  openPutAclModal,
  openPutSecretModal,
  openRotateSecretModal,
} from "./components/modals.js";
import { renderScopesPanel } from "./components/scopesPanel.js";
import { renderSecretsPanel } from "./components/secretsPanel.js";
import { renderSidebar } from "./components/sidebar.js";
import { showToast } from "./components/toast.js";
import { renderTopBar } from "./components/topBar.js";
import { buildScopePath, navigateTo, parseRoute } from "./router.js";
import { store } from "./state/store.js";
import { clearNode, el } from "./utils/dom.js";
import { decodeBase64ToUtf8 } from "./utils/encoding.js";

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

  try {
    if (scope.backend_type === "DATABRICKS") {
      const [secretsRes, aclsRes] = await Promise.all([
        api.listSecrets(workspaceId, scopeName),
        api.listAcls(workspaceId, scopeName),
      ]);
      store.setState({
        secrets: secretsRes.secrets || [],
        acls: aclsRes.items || [],
      });
    } else {
      const aclsRes = await api.listAcls(workspaceId, scopeName);
      store.setState({
        secrets: [],
        acls: aclsRes.items || [],
      });
    }
  } catch (err) {
    showToast({ title: "Error loading scope", message: err.message, variant: "error" });
  }
}

async function loadWorkspaceContext(workspaceId, preferredScopeName = null, preferredTab = "secrets") {
  store.clearRevealedSecrets();
  store.setState({
    activeWorkspaceId: workspaceId,
    loading: true,
    scopes: [],
    secrets: [],
    acls: [],
    selectedScopeName: null,
  });

  try {
    const [liveAccount, scopesRes] = await Promise.all([
      api.fetchLiveAccountInfo(workspaceId),
      api.listScopes(workspaceId),
    ]);

    const scopes = scopesRes.scopes || [];
    const targetScope =
      (preferredScopeName && scopes.some((s) => s.name === preferredScopeName)
        ? preferredScopeName
        : scopes[0]?.name) || null;

    store.setState({
      liveAccount,
      scopes,
      selectedScopeName: targetScope,
      loading: false,
    });

    if (targetScope) {
      if (store.getState().route.page === "scopes") {
        navigateTo(buildScopePath(targetScope, preferredTab), { replace: true });
      }
      await loadScopeDetails(workspaceId, targetScope, preferredTab);
    } else if (store.getState().route.page === "scopes") {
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

  if (parsed.page === "connections") {
    store.clearRevealedSecrets();
    navigateTo("/connections", { replace });
    store.setState({
      route: { page: "connections", scopeName: null, tab: "secrets" },
    });
    return;
  }

  // /scopes or /scopes/:scopeName or /scopes/:scopeName/acls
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

    const initialRoute =
      desired && desired.page === "connections"
        ? { page: "connections", scopeName: null, tab: "secrets" }
        : {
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

    if (initialRoute.page === "connections") {
      navigateTo("/connections");
      await loadWorkspaceContext(firstWsId);
    } else {
      await loadWorkspaceContext(firstWsId, initialRoute.scopeName, initialRoute.tab);
    }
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
    store.revealSecret(key, utf8Value, res.value, 30);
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

  const mainArea = el("main", { className: "main-content" });

  if (state.route.page === "scopes") {
    mainArea.appendChild(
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
          onOpenCreateScope: () =>
            openCreateScopeModal({
              onSubmit: async (payload) => {
                await api.createScope(state.activeWorkspaceId, payload);
                showToast({ title: "Scope created", message: payload.scope });
                const scopesRes = await api.listScopes(state.activeWorkspaceId);
                store.setState({ scopes: scopesRes.scopes || [] });
                goToPath(buildScopePath(payload.scope, "secrets"));
              },
            }),
        }),
        renderSecretsPanel({
          state,
          onSwitchTab: (tab) => goToPath(buildScopePath(state.selectedScopeName, tab)),
          onSecretSearchChange: (val) => store.setSilent({ secretSearch: val }),
          onToggleRevealSecret: handleToggleRevealSecret,
          onToggleSecretFormat: (key) => store.toggleSecretFormat(key),
          onCopySecret: handleCopySecret,
          onOpenAddSecret: () =>
            openPutSecretModal({
              scopeName: state.selectedScopeName,
              onSubmit: async (payload) => {
                await api.putSecret(state.activeWorkspaceId, payload);
                showToast({ title: "Secret saved", message: payload.key });
                const scopesRes = await api.listScopes(state.activeWorkspaceId);
                store.setState({ scopes: scopesRes.scopes || [] });
                await loadScopeDetails(state.activeWorkspaceId, state.selectedScopeName, "secrets");
              },
            }),
          onOpenEditSecret: (key) => {
            const prefill = state.revealedSecrets.has(key)
              ? state.revealedSecrets.get(key).utf8Value
              : "";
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
          onDeleteSecret: (key) =>
            openDeleteConfirmModal({
              title: "Delete Secret",
              description: `Delete "${key}" from scope "${state.selectedScopeName}"?`,
              confirmText: key,
              requireTypeMatch: false,
              onConfirm: async () => {
                await api.deleteSecret(state.activeWorkspaceId, state.selectedScopeName, key);
                store.hideSecret(key);
                showToast({ title: "Secret deleted", message: key });
                const scopesRes = await api.listScopes(state.activeWorkspaceId);
                store.setState({ scopes: scopesRes.scopes || [] });
                await loadScopeDetails(state.activeWorkspaceId, state.selectedScopeName, "secrets");
              },
            }),
          onDeleteScope: (scopeName) =>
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
            }),
          onOpenPutAcl: (existing) =>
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
            }),
          onDeleteAcl: (principal) =>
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
            }),
        })
      )
    );
  } else {
    mainArea.appendChild(
      renderCredentialsView({
        state,
        onOpenRotateSecret: () =>
          openRotateSecretModal({
            onSubmit: async (newSecret) => {
              const updatedSp = await api.rotateClientSecret(newSecret);
              store.setState({ servicePrincipal: updatedSp });
              showToast({ title: "Client secret updated" });
            },
          }),
        onOpenAddWorkspace: () =>
          openAddWorkspaceModal({
            onSubmit: async (wsPayload) => {
              const added = await api.addWorkspaceHost(wsPayload);
              store.setState({ workspaces: [...state.workspaces, added] });
              showToast({ title: "Workspace added", message: added.label });
            },
          }),
        onSwitchWorkspace: (wsId) => {
          navigateTo("/scopes");
          store.setState({ route: { page: "scopes", scopeName: null, tab: "secrets" } });
          loadWorkspaceContext(wsId);
        },
        onRemoveWorkspace: async (wsId) => {
          await api.removeWorkspaceHost(wsId);
          const remaining = state.workspaces.filter((w) => w.id !== wsId);
          store.setState({ workspaces: remaining });
          if (state.activeWorkspaceId === wsId && remaining[0]) {
            await loadWorkspaceContext(remaining[0].id);
          }
          showToast({ title: "Workspace removed" });
        },
      })
    );
  }

  root.appendChild(
    el(
      "div",
      { className: "workspace-shell" },
      renderTopBar({
        state,
        onNavigate: goToPath,
        onSwitchWorkspace: (wsId) => {
          if (state.route.page !== "scopes") {
            navigateTo("/scopes");
            store.setState({ route: { page: "scopes", scopeName: null, tab: "secrets" } });
          }
          loadWorkspaceContext(wsId);
        },
        onOpenAddWorkspace: () =>
          openAddWorkspaceModal({
            onSubmit: async (wsPayload) => {
              const added = await api.addWorkspaceHost(wsPayload);
              store.setState({ workspaces: [...state.workspaces, added] });
              showToast({ title: "Workspace added", message: added.label });
              await loadWorkspaceContext(added.id);
            },
          }),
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
      el(
        "div",
        { className: "workspace-body" },
        renderSidebar({
          activePage: state.route.page,
          onNavigate: goToPath,
        }),
        mainArea
      )
    )
  );
}

window.addEventListener("popstate", () => {
  applyRoute(window.location.pathname, { replace: true });
});

setInterval(() => {
  const revealed = store.getState().revealedSecrets;
  if (revealed.size === 0) return;

  const now = Date.now();
  const expiredKeys = [];
  for (const [key, entry] of revealed.entries()) {
    const remaining = Math.ceil((entry.expiresAt - now) / 1000);
    if (remaining <= 0) {
      expiredKeys.push(key);
    } else {
      const pill = document.querySelector(`[data-countdown-key="${CSS.escape(key)}"]`);
      if (pill) {
        pill.textContent = `${remaining}s`;
      }
    }
  }
  for (const key of expiredKeys) {
    store.hideSecret(key);
  }
}, 1000);

store.subscribe(renderApp);

async function bootstrap() {
  const initialPath = window.location.pathname;
  try {
    const session = await api.getSession();
    if (session && session.connected && session.workspaces?.length) {
      const firstWsId = session.workspaces[0].id;
      const parsed = parseRoute(initialPath);
      const targetRoute =
        parsed.page === "connections"
          ? { page: "connections", scopeName: null, tab: "secrets" }
          : {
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

      if (targetRoute.page === "connections") {
        navigateTo("/connections", { replace: true });
        await loadWorkspaceContext(firstWsId);
      } else {
        await loadWorkspaceContext(firstWsId, targetRoute.scopeName, targetRoute.tab);
      }
      return;
    }
  } catch {
    // No active Worker session; render intro connect page
  }

  applyRoute(initialPath, { replace: true });
  renderApp();
}

bootstrap();
