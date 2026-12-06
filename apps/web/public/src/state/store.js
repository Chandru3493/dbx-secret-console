/**
 * Reactive In-Memory State Store
 * Customer secrets revealed via `secrets/get` stay strictly in volatile memory.
 */

const initialState = {
  bootstrapping: true,
  connected: false,
  route: { page: "intro", scopeName: null, tab: "secrets" },
  scopesLoading: false,
  secretsLoading: false,
  aclsLoading: false,
  accountLoading: false,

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
  revealedSecrets: new Map(), // key -> string
  revealingSecrets: new Set(), // Set<string> of secret keys currently fetching

  acls: [],
};

class Store {
  constructor() {
    this.state = {
      ...initialState,
      revealedSecrets: new Map(),
      revealingSecrets: new Set(),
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
    if (this.state.revealedSecrets.size === 0 && this.state.revealingSecrets.size === 0) return;
    this.setState({
      revealedSecrets: new Map(),
      revealingSecrets: new Set(),
    });
  }

  hideSecret(key) {
    if (!this.state.revealedSecrets.has(key)) return;
    const next = new Map(this.state.revealedSecrets);
    next.delete(key);
    this.setState({ revealedSecrets: next });
  }

  revealSecret(key, value) {
    const next = new Map(this.state.revealedSecrets);
    next.set(key, value);
    this.setState({ revealedSecrets: next });
  }

  startRevealingSecret(key) {
    if (this.state.revealingSecrets.has(key)) return;
    const next = new Set(this.state.revealingSecrets);
    next.add(key);
    this.setState({ revealingSecrets: next });
  }

  finishRevealingSecret(key) {
    if (!this.state.revealingSecrets.has(key)) return;
    const next = new Set(this.state.revealingSecrets);
    next.delete(key);
    this.setState({ revealingSecrets: next });
  }

  resetSession() {
    this.state.revealedSecrets.clear();
    this.state.revealingSecrets.clear();
    this.setState({
      ...initialState,
      bootstrapping: false,
      revealedSecrets: new Map(),
      revealingSecrets: new Set(),
    });
  }
}

export const store = new Store();
