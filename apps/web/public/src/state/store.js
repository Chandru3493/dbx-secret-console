/**
 * Reactive In-Memory State Store
 * Customer secrets revealed via `secrets/get` stay strictly in volatile memory.
 */

const initialState = {
  connected: false,
  route: { page: "intro", scopeName: null, tab: "secrets" },
  loading: false,
  connecting: false,

  servicePrincipal: null, // { id, clientId, hasSecret: true }
  workspaces: [], // [{ id, label, workspaceHost, cloud }]
  activeWorkspaceId: null,

  liveAccount: null,

  scopes: [],
  scopeSearch: "",
  scopeBackendFilter: "ALL", // "ALL" | "DATABRICKS" | "AZURE_KEYVAULT"
  selectedScopeName: null,

  secrets: [],
  secretSearch: "",
  revealedSecrets: new Map(), // key -> { utf8Value, base64Value, showRawBase64, expiresAt }

  acls: [],
};

class Store {
  constructor() {
    this.state = {
      ...initialState,
      revealedSecrets: new Map(),
    };
    this.listeners = new Set();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getState() {
    return this.state;
  }

  setState(partial) {
    this.state = {
      ...this.state,
      ...(typeof partial === "function" ? partial(this.state) : partial),
    };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  setSilent(partial) {
    this.state = {
      ...this.state,
      ...partial,
    };
  }

  clearRevealedSecrets() {
    if (this.state.revealedSecrets.size === 0) return;
    this.setState({ revealedSecrets: new Map() });
  }

  hideSecret(key) {
    if (!this.state.revealedSecrets.has(key)) return;
    const next = new Map(this.state.revealedSecrets);
    next.delete(key);
    this.setState({ revealedSecrets: next });
  }

  revealSecret(key, utf8Value, base64Value, ttlSeconds = 30) {
    const next = new Map(this.state.revealedSecrets);
    next.set(key, {
      utf8Value,
      base64Value,
      showRawBase64: false,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
    this.setState({ revealedSecrets: next });
  }

  toggleSecretFormat(key) {
    const existing = this.state.revealedSecrets.get(key);
    if (!existing) return;
    const next = new Map(this.state.revealedSecrets);
    next.set(key, { ...existing, showRawBase64: !existing.showRawBase64 });
    this.setState({ revealedSecrets: next });
  }

  resetSession() {
    this.state.revealedSecrets.clear();
    this.setState({
      ...initialState,
      revealedSecrets: new Map(),
    });
  }
}

export const store = new Store();
