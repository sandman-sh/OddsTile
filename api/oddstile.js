const routePattern = /^\/(?:auth|features|solana)\/[a-z]+$|^\/solana$/;
let started;

async function initialize() {
  const [{ apiMiddleware }, { httpError, reply }, { createClient }] = await Promise.all([
    import('../server/api.js'), import('../server/auth.js'), import('@libsql/client/web'),
  ]);
  let client;
  function connect() {
    const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = process.env;
    if (!url || !authToken) throw httpError(503, 'The hosted OddsTile database has not been connected.');
    client ??= createClient({ url, authToken });
    return client;
  }
  return { api: apiMiddleware({ connect }), reply };
}

export default async function handler(request, response) {
  try {
    started ??= initialize().catch((error) => {
      started = undefined;
      throw error;
    });
    const { api, reply } = await started;
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/api/oddstile') {
      const route = url.searchParams.get('_route');
      if (!route || !routePattern.test(route)) return reply(response, 404, { error: 'OddsTile endpoint not found.' });
      url.searchParams.delete('_route');
      request.url = `/api${route}${url.search}`;
    }
    return await api(request, response, () => reply(response, 404, { error: 'OddsTile endpoint not found.' }));
  } catch (error) {
    const code = error.code || error.name;
    console.error('OddsTile function failed:', code);
    if (!response.headersSent) {
      response.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ error: 'The OddsTile API is temporarily unavailable.', code }));
    }
  }
}
