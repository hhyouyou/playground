import { assetContent } from './assets.mjs';
import {
  changePassword,
  deleteAccount,
  forgot,
  login,
  logout,
  me,
  register,
  resetPassword,
  updatePreferences,
} from './auth.mjs';
import {
  HttpError,
  assertMutation,
  methodNotAllowed,
  sendJson,
} from './http.mjs';
import {
  activateProvider,
  createCreation,
  createProject,
  createProvider,
  createTask,
  credits,
  deleteProject,
  deleteProvider,
  listProjects,
  listProviders,
  listTasks,
  projectDetail,
  retryTask,
  updateProject,
  updateProvider,
} from './resources.mjs';

const health = (_req, res) => sendJson(res, 200, { ok: true });
const routes = [
  { path: '/api/health', methods: { GET: health } },
  { path: '/api/auth/register', methods: { POST: register } },
  { path: '/api/auth/login', methods: { POST: login } },
  { path: '/api/auth/logout', methods: { POST: logout } },
  { path: '/api/auth/me', methods: { GET: me } },
  { path: '/api/auth/forgot', methods: { POST: forgot } },
  { path: '/api/auth/reset', methods: { POST: resetPassword } },
  { path: '/api/account/preferences', methods: { PATCH: updatePreferences } },
  { path: '/api/account/password', methods: { POST: changePassword } },
  { path: '/api/account', methods: { DELETE: deleteAccount } },
  { path: '/api/creations', methods: { POST: createCreation } },
  { path: '/api/projects', methods: { GET: listProjects, POST: createProject } },
  { pattern: /^\/api\/projects\/(?<id>[^/]+)$/, methods: { GET: projectDetail, PATCH: updateProject, DELETE: deleteProject } },
  { path: '/api/tasks', methods: { GET: listTasks, POST: createTask } },
  { pattern: /^\/api\/tasks\/(?<id>[^/]+)\/retry$/, methods: { POST: retryTask } },
  { path: '/api/providers', methods: { GET: listProviders, POST: createProvider } },
  { pattern: /^\/api\/providers\/(?<id>[^/]+)$/, methods: { PATCH: updateProvider, DELETE: deleteProvider } },
  { pattern: /^\/api\/providers\/(?<id>[^/]+)\/activate$/, methods: { POST: activateProvider } },
  { path: '/api/credits', methods: { GET: credits } },
  { pattern: /^\/api\/assets\/(?<id>[^/]+)\/content$/, methods: { GET: assetContent, HEAD: assetContent } },
];

export async function handleApi(req, res, ctx, url) {
  let route;
  let params = {};
  for (const candidate of routes) {
    if (candidate.path === url.pathname) {
      route = candidate;
      break;
    }
    if (candidate.pattern) {
      const match = candidate.pattern.exec(url.pathname);
      if (match) {
        route = candidate;
        params = match.groups || {};
        break;
      }
    }
  }
  if (!route) throw new HttpError(404, 'API_NOT_FOUND', 'API endpoint not found.');
  const handler = route.methods[req.method];
  if (!handler) {
    methodNotAllowed(res, Object.keys(route.methods));
    return;
  }
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) assertMutation(req);
  await handler(req, res, ctx, params, url);
}
