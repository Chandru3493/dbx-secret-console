export async function onRequest(context) {
  const { request, env } = context;

  if (env.API_WORKER) {
    return env.API_WORKER.fetch(request);
  }

  const fallbackOrigin = env.API_WORKER_URL;
  if (!fallbackOrigin) {
    return new Response(
      JSON.stringify({ error: "API_WORKER binding is not configured on this Pages project." }),
      {
        status: 502,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, fallbackOrigin);
  const headers = new Headers(request.headers);
  headers.set("X-Forwarded-Origin", incomingUrl.origin);

  const init = {
    method: request.method,
    headers,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  return fetch(new Request(targetUrl.toString(), init));
}
