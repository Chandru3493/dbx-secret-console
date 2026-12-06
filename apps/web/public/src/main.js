import { api } from "./api/client.js";
import { renderIntroPage } from "./components/introPage.js";
import { renderScopesPanel } from "./components/scopesPanel.js";
import { renderSecretsPanel } from "./components/secretsPanel.js";
import {
  renderBootstrapIntroSkeleton,
  renderBootstrapWorkspaceSkeleton,
} from "./components/skeletons.js";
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
let workspaceRequestSeq = 0;
let scopeDetailsRequestSeq = 0;
let workspaceMenuOpen = false;

function fetchLiveAccountInfo(workspaceId, reqSeq) {
  api
    .fetchLiveAccountInfo(workspaceId)
    .then((liveAccount) => {
      if (
        reqSeq !== workspaceRequestSeq ||
        store.getState().activeWorkspaceId !== workspaceId
      ) {
        return;
      }
      store.setState({ liveAccount, accountLoading: false });
    })
    .catch(() => {
      if (
        reqSeq !== workspaceRequestSeq ||
        store.getState().activeWorkspaceId !== workspaceId
      ) {
        return;
      }
      store.setState({ accountLoading: false });
    });
}

async function loadScopeDetails(workspaceId, scopeName, tab = "secrets") {
  const reqSeq = ++scopeDetailsRequestSeq;
  store.clearRevealedSecrets();
  const scope = store.getState().scopes.find((s) => s.name === scopeName);
  if (!scope) {
    store.setState({
      selectedScopeName: null,
      secrets: [],
      acls: [],
      secretsLoading: false,
      aclsLoading: false,
      route: { page: "scopes", scopeName: null, tab: "secrets" },
    });
    return;
  }

  const isDatabricks = scope.backend_type === "DATABRICKS";
  store.setState({
    selectedScopeName: scopeName,
    secretSearch: "",
    secrets: [],
    acls: [],
    secretsLoading: isDatabricks,
    aclsLoading: true,
    route: { page: "scopes", scopeName, tab },
  });

  if (isDatabricks) {
    api
      .listSecrets(workspaceId, scopeName)
      .then((secretsRes) => {
        const cur = store.getState();
        if (
          reqSeq !== scopeDetailsRequestSeq ||
          cur.activeWorkspaceId !== workspaceId ||
          cur.selectedScopeName !== scopeName
        ) {
          return;
        }
        store.setState({ secrets: secretsRes.secrets || [], secretsLoading: false });
      })
      .catch((err) => {
        const cur = store.getState();
        if (
          reqSeq !== scopeDetailsRequestSeq ||
          cur.activeWorkspaceId !== workspaceId ||
          cur.selectedScopeName !== scopeName
        ) {
          return;
        }
        store.setState({ secretsLoading: false });
        showToast({ title: "Error loading secrets", message: err.message, variant: "error" });
      });
  }

  api
    .listAcls(workspaceId, scopeName)
    .then((aclsRes) => {
      const cur = store.getState();
      if (
        reqSeq !== scopeDetailsRequestSeq ||
        cur.activeWorkspaceId !== workspaceId ||
        cur.selectedScopeName !== scopeName
      ) {
        return;
      }
      store.setState({ acls: aclsRes.items || [], aclsLoading: false });
    })
    .catch((err) => {
      const cur = store.getState();
      if (
        reqSeq !== scopeDetailsRequestSeq ||
        cur.activeWorkspaceId !== workspaceId ||
        cur.selectedScopeName !== scopeName
      ) {
        return;
      }
      store.setState({ aclsLoading: false });
      if (cur.route.tab === "acls") {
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
  const reqSeq = ++workspaceRequestSeq;
  store.clearRevealedSecrets();
  store.setState({
    activeWorkspaceId: workspaceId,
    scopesLoading: !preloadedScopes,
    accountLoading: true,
    liveAccount: null,
    scopes: preloadedScopes || [],
    secrets: [],
    acls: [],
    secretsLoading: false,
    aclsLoading: false,
    selectedScopeName: null,
  });

  // Fetch live account metadata in the background without blocking scope/secret rendering.
  fetchLiveAccountInfo(workspaceId, reqSeq);

  try {
    const scopes = preloadedScopes || (await api.listScopes(workspaceId)).scopes || [];
    if (
      reqSeq !== workspaceRequestSeq ||
      store.getState().activeWorkspaceId !== workspaceId
    ) {
      return;
    }

    const matchedScopeObj = preferredScopeName
      ? scopes.find((s) => s.name === preferredScopeName)
      : null;
    const targetScopeObj = matchedScopeObj || scopes[0] || null;
    const targetScope = targetScopeObj?.name || null;
    const targetIsDatabricks = targetScopeObj?.backend_type === "DATABRICKS";

    store.setState({
      scopes,
      selectedScopeName: targetScope,
      scopesLoading: false,
      secretsLoading: Boolean(targetIsDatabricks),
      aclsLoading: Boolean(targetScope),
    });

    if (targetScope) {
      navigateTo(buildScopePath(targetScope, preferredTab), { replace: true });
      await loadScopeDetails(workspaceId, targetScope, preferredTab);
    } else {
      navigateTo("/scopes", { replace: true });
    }
  } catch (err) {
    if (
      reqSeq !== workspaceRequestSeq ||
      store.getState().activeWorkspaceId !== workspaceId
    ) {
      return;
    }
    store.setState({ scopesLoading: false });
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
    bootstrapping: false,
    connected: true,
    scopesLoading: !res.initialScopes,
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
}

async function handleToggleRevealSecret(key) {
  const state = store.getState();
  if (state.revealingSecrets.has(key)) {
    return;
  }
  if (state.revealedSecrets.has(key)) {
    store.hideSecret(key);
    return;
  }

  const workspaceId = state.activeWorkspaceId;
  const scopeName = state.selectedScopeName;
  const reqSeq = scopeDetailsRequestSeq;

  store.startRevealingSecret(key);
  try {
    const res = await api.getSecret(workspaceId, scopeName, key);
    const utf8Value = decodeBase64ToUtf8(res.value);
    const cur = store.getState();
    if (
      reqSeq === scopeDetailsRequestSeq &&
      cur.activeWorkspaceId === workspaceId &&
      cur.selectedScopeName === scopeName
    ) {
      store.revealSecret(key, utf8Value);
    }
  } catch (err) {
    const cur = store.getState();
    if (
      reqSeq === scopeDetailsRequestSeq &&
      cur.activeWorkspaceId === workspaceId &&
      cur.selectedScopeName === scopeName
    ) {
      showToast({ title: "Failed to reveal secret", message: err.message, variant: "error" });
    }
  } finally {
    const cur = store.getState();
    if (
      reqSeq === scopeDetailsRequestSeq &&
      cur.activeWorkspaceId === workspaceId &&
      cur.selectedScopeName === scopeName
    ) {
      store.finishRevealingSecret(key);
    }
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

  if (state.bootstrapping || !state.connected || state.route.page === "intro") {
    workspaceMenuOpen = false;
    clearNode(root);
    if (state.bootstrapping) {
      root.appendChild(
        state.route?.page === "scopes"
          ? renderBootstrapWorkspaceSkeleton({ tab: state.route?.tab || "secrets" })
          : renderBootstrapIntroSkeleton()
      );
      return;
    }
    root.appendChild(
      renderIntroPage({
        onConnect: handleConnect,
      })
    );
    return;
  }

  const prevScopesScroll = root.querySelector(".scopes-list")?.scrollTop || 0;
  const prevDetailScroll = root.querySelector(".detail-body")?.scrollTop || 0;
  const activeEl = document.activeElement;
  const focusLabel =
    activeEl && root.contains(activeEl) ? activeEl.getAttribute("aria-label") : null;
  const focusSelStart =
    activeEl && "selectionStart" in activeEl && typeof activeEl.selectionStart === "number"
      ? activeEl.selectionStart
      : null;
  const focusSelEnd =
    activeEl && "selectionEnd" in activeEl && typeof activeEl.selectionEnd === "number"
      ? activeEl.selectionEnd
      : null;

  clearNode(root);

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
              const { activeWorkspaceId, selectedScopeName } = store.getState();
              if (!activeWorkspaceId || !selectedScopeName) return;
              const reqSeq = scopeDetailsRequestSeq;
              store.setState({ aclsLoading: true });
              try {
                const aclsRes = await api.listAcls(activeWorkspaceId, selectedScopeName);
                const cur = store.getState();
                if (
                  reqSeq === scopeDetailsRequestSeq &&
                  cur.activeWorkspaceId === activeWorkspaceId &&
                  cur.selectedScopeName === selectedScopeName
                ) {
                  store.setState({ acls: aclsRes.items || [], aclsLoading: false });
                }
              } catch (err) {
                const cur = store.getState();
                if (
                  reqSeq === scopeDetailsRequestSeq &&
                  cur.activeWorkspaceId === activeWorkspaceId &&
                  cur.selectedScopeName === selectedScopeName
                ) {
                  store.setState({ aclsLoading: false });
                }
                showToast({ title: "Error loading ACLs", message: err.message, variant: "error" });
              }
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
              const { activeWorkspaceId, selectedScopeName } = store.getState();
              if (!activeWorkspaceId || !selectedScopeName) return;
              const reqSeq = scopeDetailsRequestSeq;
              store.setState({ aclsLoading: true });
              try {
                const aclsRes = await api.listAcls(activeWorkspaceId, selectedScopeName);
                const cur = store.getState();
                if (
                  reqSeq === scopeDetailsRequestSeq &&
                  cur.activeWorkspaceId === activeWorkspaceId &&
                  cur.selectedScopeName === selectedScopeName
                ) {
                  store.setState({ acls: aclsRes.items || [], aclsLoading: false });
                }
              } catch (err) {
                const cur = store.getState();
                if (
                  reqSeq === scopeDetailsRequestSeq &&
                  cur.activeWorkspaceId === activeWorkspaceId &&
                  cur.selectedScopeName === selectedScopeName
                ) {
                  store.setState({ aclsLoading: false });
                }
                showToast({ title: "Error loading ACLs", message: err.message, variant: "error" });
              }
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
        initialMenuOpen: workspaceMenuOpen,
        onMenuOpenChange: (open) => {
          workspaceMenuOpen = open;
        },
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
          workspaceMenuOpen = false;
          store.resetSession();
          navigateTo("/", { replace: true });
        },
      }),
      el("div", { className: "workspace-body" }, mainArea)
    )
  );

  const nextScopesList = root.querySelector(".scopes-list");
  if (nextScopesList && prevScopesScroll > 0) {
    nextScopesList.scrollTop = prevScopesScroll;
  }
  const nextDetailBody = root.querySelector(".detail-body");
  if (nextDetailBody && prevDetailScroll > 0) {
    nextDetailBody.scrollTop = prevDetailScroll;
  }
  if (focusLabel) {
    for (const node of root.querySelectorAll("[aria-label]")) {
      if (node.getAttribute("aria-label") === focusLabel && !node.disabled) {
        node.focus({ preventScroll: true });
        if (focusSelStart !== null && typeof node.setSelectionRange === "function") {
          try {
            node.setSelectionRange(focusSelStart, focusSelEnd ?? focusSelStart);
          } catch {
            // Ignore non-selectable inputs
          }
        }
        break;
      }
    }
  }
}

window.addEventListener("popstate", () => {
  applyRoute(window.location.pathname, { replace: true });
});

store.subscribe(renderApp);

async function bootstrap() {
  const initialPath = window.location.pathname;
  store.setSilent({ route: parseRoute(initialPath) });
  renderApp();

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
      bootstrapping: false,
      connected: true,
      scopesLoading: true,
      route: targetRoute,
      servicePrincipal: session.servicePrincipal,
      workspaces: session.workspaces,
      activeWorkspaceId: firstWsId,
    });

    await loadWorkspaceContext(firstWsId, targetRoute.scopeName, targetRoute.tab);
    return;
  }

  store.setSilent({ bootstrapping: false });
  applyRoute(initialPath, { replace: true });
}

bootstrap();
