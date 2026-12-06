/**
 * Path-based History API Router
 *
 * Routes:
 *   /                             -> Intro / Connect page (or /scopes when connected)
 *   /scopes                       -> Secret Scopes workspace
 *   /scopes/:scopeName            -> Selected Secret Scope (Secrets tab)
 *   /scopes/:scopeName/acls       -> Selected Secret Scope (Permissions / ACLs tab)
 *   /connections                  -> Service Principal & Workspace Hosts
 */

export function parseRoute(pathname) {
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";

  if (clean === "/") {
    return { page: "intro" };
  }

  if (clean === "/connections") {
    return { page: "connections" };
  }

  if (clean === "/scopes") {
    return { page: "scopes", scopeName: null, tab: "secrets" };
  }

  const aclMatch = clean.match(/^\/scopes\/([^/]+)\/acls$/);
  if (aclMatch) {
    return {
      page: "scopes",
      scopeName: decodeURIComponent(aclMatch[1]),
      tab: "acls",
    };
  }

  const scopeMatch = clean.match(/^\/scopes\/([^/]+)$/);
  if (scopeMatch) {
    return {
      page: "scopes",
      scopeName: decodeURIComponent(scopeMatch[1]),
      tab: "secrets",
    };
  }

  return { page: "unknown", raw: clean };
}

export function buildScopePath(scopeName, tab = "secrets") {
  if (!scopeName) return "/scopes";
  const encoded = encodeURIComponent(scopeName);
  return tab === "acls" ? `/scopes/${encoded}/acls` : `/scopes/${encoded}`;
}

export function navigateTo(path, { replace = false } = {}) {
  if (window.location.pathname === path) return;
  if (replace) {
    window.history.replaceState({}, "", path);
  } else {
    window.history.pushState({}, "", path);
  }
}
