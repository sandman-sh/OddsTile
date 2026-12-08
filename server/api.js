import { authMiddleware, reply } from './auth.js';
import { featuresMiddleware } from './features.js';
import { rpcMiddleware } from './rpc.js';

export function apiMiddleware({ database, connect, origin, endpoint, provider } = {}) {
  const auth = authMiddleware({ database, connect, publicOrigin: origin });
  const features = featuresMiddleware({ database, connect, origin, endpoint, identity: auth.identity });
  const rpc = rpcMiddleware({ origin, endpoint, provider, authenticated: auth.authenticated });
  return (request, response, next) => auth(request, response, () => features(request, response, () => rpc(request, response, () => {
    if (request.url?.startsWith('/api/')) return reply(response, 404, { error: 'OddsTile endpoint not found.' });
    return next();
  })));
}
