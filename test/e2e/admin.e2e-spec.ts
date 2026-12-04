import { api, appHeaders, readE2EConfig } from './support';

describe('removed service-wide admin APIs', () => {
  const config = readE2EConfig();

  it.each([
    ['GET', '/v1/admin/apps'],
    ['GET', `/v1/admin/apps/${config.publicAppSlug}`],
    ['PUT', `/v1/admin/apps/${config.publicAppSlug}/users/user-id/access`],
    ['DELETE', `/v1/admin/apps/${config.publicAppSlug}/users/user-id/access`],
    ['PATCH', '/v1/admin/users/user-id/config'],
    ['GET', `/v1/admin/apps/${config.publicAppSlug}/users/user-id/sessions`],
    ['DELETE', `/v1/admin/apps/${config.publicAppSlug}/users/user-id/sessions/session-id`],
  ])('does not expose %s %s', async (method, route) => {
    const call = method === 'GET'
      ? api().get(route)
      : method === 'PUT'
        ? api().put(route)
        : method === 'DELETE'
          ? api().delete(route)
          : api().patch(route);
    const response = await call
      .set(appHeaders(config.publicAppSlug))
      .send({ name: 'Not an admin route' });
    expect(response.status).toBe(404);
  });
});
