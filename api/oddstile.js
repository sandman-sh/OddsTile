import { createClient } from '@libsql/client/web';
import { apiMiddleware } from '../server/api.js';
import { httpError, reply } from '../server/auth.js';

const routePattern = /^\/(?:auth|features|solana)\/[a-z]+$|^\/solana$/;
let client;

function connect() {
  const { TURSO_DATABASE_URL: url, TURSO_AUTH_TOKEN: authToken } = process.env;
  if (!url || !authToken) throw httpError(503, 'The hosted OddsTile database has not been connected.');
  client ??= createClient({ url, authToken });
  return client;
}

const api = apiMiddleware({ connect });

export default async function handler(request, response) {
  const url = new URL(request.url, 'http://localhost');
  if (url.pathname === '/api/oddstile') {
    const route = url.searchParams.get('_route');
    if (!route || !routePattern.test(route)) return reply(response, 404, { error: 'OddsTile endpoint not found.' });
    url.searchParams.delete('_route');
    request.url = `/api${route}${url.search}`;
  }
  return api(request, response, () => reply(response, 404, { error: 'OddsTile endpoint not found.' }));
}
