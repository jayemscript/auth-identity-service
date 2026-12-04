import {
  api,
  appHeaders,
  cleanupTrackedUsers,
  readE2EConfig,
  trackUserEmail,
  uniqueUser,
  withDatabase,
} from './support';

describe('registration endpoints', () => {
  const config = readE2EConfig();

  afterEach(cleanupTrackedUsers);

  it('creates an account without proof when the app auto-approves accounts', async () => {
    const user = uniqueUser('public-registration');
    trackUserEmail(user.email);
    const response = await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(201);
    expect(response.body.message).toMatch(/account was created/i);
    expect(response.body.data.userId).toEqual(expect.any(String));

    await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.securityAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(201);
    await withDatabase(async (client) => {
      const result = await client.query<{
        first_login_at: Date | null;
        registration_cleanup_eligible: boolean;
      }>(
        `SELECT u.first_login_at, c.registration_cleanup_eligible
         FROM identity.users u JOIN identity.user_configs c ON c.user_id = u.id
         WHERE u.email::text = $1`,
        [user.email],
      );
      expect(result.rows[0]?.first_login_at).toBeTruthy();
      expect(result.rows[0]?.registration_cleanup_eligible).toBe(true);
    });
  });

  it('accepts both the current registration scope and the legacy create scope', async () => {
    const registeredUser = uniqueUser('register-scope');
    const createdUser = uniqueUser('create-scope');
    trackUserEmail(registeredUser.email);
    trackUserEmail(createdUser.email);

    await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug, { profile: 'registration' }))
      .send(registeredUser)
      .expect(201);
    await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug, { profile: 'create' }))
      .send(createdUser)
      .expect(201);
  });

  it('requires a registration scope and retires the old routes', async () => {
    const limitedUser = uniqueUser('limited-registration');
    trackUserEmail(limitedUser.email);

    await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug, { profile: 'limited' }))
      .send(limitedUser)
      .expect(403);
    await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.securityAppSlug))
      .send(limitedUser)
      .expect(404);
    await api()
      .post('/v1/registration/internal')
      .set(appHeaders(config.securityAppSlug))
      .send(limitedUser)
      .expect(404);
  });

  it('stores an unverified account and allows app-scoped email verification', async () => {
    const user = uniqueUser('verification');
    trackUserEmail(user.email);
    const registration = await api()
      .post('/v1/registration')
      .set(appHeaders(config.verificationAppSlug))
      .send(user)
      .expect(201);

    await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.verificationAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(401);
    const blockedLoginState = await withDatabase(async (client) => {
      const result = await client.query<{ first_login_at: Date | null }>(
        'SELECT first_login_at FROM identity.users WHERE id = $1',
        [registration.body.data.userId],
      );
      return result.rows[0]?.first_login_at;
    });
    expect(blockedLoginState).toBeNull();

    await api()
      .put(`/v1/registration/${registration.body.data.userId}/email-verification`)
      .set(appHeaders(config.verificationAppSlug, { profile: 'registration' }))
      .send({ verifiedEmail: user.email })
      .expect(403);

    await api()
      .put(`/v1/registration/${registration.body.data.userId}/email-verification`)
      .set(appHeaders(config.verificationAppSlug))
      .send({ verifiedEmail: 'someone-else@example.test' })
      .expect(403);

    await api()
      .put(`/v1/registration/${registration.body.data.userId}/email-verification`)
      .set(appHeaders(config.verificationAppSlug))
      .send({ verifiedEmail: user.email.toUpperCase() })
      .expect(200);
    const firstTimestamp = await withDatabase(async (client) => {
      const result = await client.query<{ email_verified_at: Date }>(
        `SELECT g.email_verified_at FROM identity.user_application_access g
         JOIN apps.applications a ON a.id = g.application_id
         WHERE g.user_id = $1 AND a.slug = $2`,
        [registration.body.data.userId, config.verificationAppSlug],
      );
      return result.rows[0].email_verified_at.toISOString();
    });
    await api()
      .put(`/v1/registration/${registration.body.data.userId}/email-verification`)
      .set(appHeaders(config.verificationAppSlug))
      .send({ verifiedEmail: user.email })
      .expect(200);
    const secondTimestamp = await withDatabase(async (client) => {
      const result = await client.query<{ email_verified_at: Date }>(
        `SELECT g.email_verified_at FROM identity.user_application_access g
         JOIN apps.applications a ON a.id = g.application_id
         WHERE g.user_id = $1 AND a.slug = $2`,
        [registration.body.data.userId, config.verificationAppSlug],
      );
      return result.rows[0].email_verified_at.toISOString();
    });
    expect(secondTimestamp).toBe(firstTimestamp);

    const login = await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.verificationAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(201);

    await withDatabase(async (client) => {
      await client.query(
        `UPDATE identity.user_application_access g SET email_verified_at = NULL
         FROM apps.applications a
         WHERE g.application_id = a.id AND a.slug = $1 AND g.user_id = $2`,
        [config.verificationAppSlug, registration.body.data.userId],
      );
    });
    const inactive = await api()
      .post('/v1/auth/verify')
      .set(appHeaders(config.verificationAppSlug))
      .send({ token: login.body.data.accessToken, tokenType: 'access' })
      .expect(200);
    expect(inactive.body.data.active).toBe(false);
    await api()
      .post('/v1/auth/refresh')
      .set(appHeaders(config.verificationAppSlug))
      .send({ refreshToken: login.body.data.refreshToken })
      .expect(401);
    await api()
      .get('/v1/sessions')
      .set(appHeaders(config.verificationAppSlug, {
        accessToken: login.body.data.accessToken,
      }))
      .expect(401);
  });

  it('does not let verification in one app unlock another app', async () => {
    const user = uniqueUser('verification-isolation');
    trackUserEmail(user.email);
    const registration = await api()
      .post('/v1/registration')
      .set(appHeaders(config.verificationAppSlug))
      .send(user)
      .expect(201);
    await withDatabase(async (client) => {
      await client.query(
        `INSERT INTO identity.user_application_access
           (id,user_id,application_id,status,grant_source)
         SELECT gen_random_uuid(),$1,a.id,'active','registration'
         FROM apps.applications a WHERE a.slug = $2`,
        [registration.body.data.userId, config.verificationAlternateAppSlug],
      );
    });

    await api()
      .put(`/v1/registration/${registration.body.data.userId}/email-verification`)
      .set(appHeaders(config.verificationAppSlug))
      .send({ verifiedEmail: user.email })
      .expect(200);
    await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.verificationAlternateAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(401);
  });

  it('accepts matching inline email proof only for a credential with verification scope', async () => {
    const user = uniqueUser('inline-verification');
    const mismatched = uniqueUser('inline-mismatch');
    trackUserEmail(user.email);
    trackUserEmail(mismatched.email);

    await api()
      .post('/v1/registration')
      .set(appHeaders(config.verificationAppSlug, { profile: 'registration' }))
      .send({ ...user, verifiedEmail: user.email })
      .expect(403);
    await api()
      .post('/v1/registration')
      .set(appHeaders(config.verificationAppSlug))
      .send({ ...mismatched, verifiedEmail: 'other@example.test' })
      .expect(403);
    await api()
      .post('/v1/registration')
      .set(appHeaders(config.verificationAppSlug))
      .send({ ...user, verifiedEmail: user.email.toUpperCase() })
      .expect(201);
  });

  it('returns a conflict for duplicate registration', async () => {
    const user = uniqueUser('duplicate');
    trackUserEmail(user.email);
    await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(201);
    const response = await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(409);
    expect(response.body.message).toMatch(/already exists/i);
  });

  it('keeps an identity reserved after the account is soft-deleted', async () => {
    const user = uniqueUser('soft-deleted-duplicate');
    trackUserEmail(user.email);
    const created = await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(201);
    const login = await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.securityAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(201);
    await api()
      .post('/v1/app-access/check')
      .set(appHeaders(config.securityAppSlug))
      .send({ userId: created.body.data.userId })
      .expect(201)
      .expect(({ body }) => expect(body.data.allowed).toBe(true));
    await withDatabase(async (client) => {
      await client.query(
        'UPDATE identity.users SET deleted_at = now() WHERE id = $1',
        [created.body.data.userId],
      );
    });

    const response = await api()
      .post('/v1/registration')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(409);
    expect(response.body.message).toMatch(/already exists/i);
    await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.securityAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(401);
    await api()
      .post('/v1/auth/verify')
      .set(appHeaders(config.securityAppSlug))
      .send({ token: login.body.data.accessToken, tokenType: 'access' })
      .expect(200)
      .expect(({ body }) => expect(body.data.active).toBe(false));
    await api()
      .post('/v1/auth/refresh')
      .set(appHeaders(config.securityAppSlug))
      .send({ refreshToken: login.body.data.refreshToken })
      .expect(401);
    await api()
      .get('/v1/sessions')
      .set(appHeaders(config.securityAppSlug, {
        accessToken: login.body.data.accessToken,
      }))
      .expect(401);
    await api()
      .post('/v1/app-access/check')
      .set(appHeaders(config.securityAppSlug))
      .send({ userId: created.body.data.userId })
      .expect(201)
      .expect(({ body }) => expect(body.data.allowed).toBe(false));
    await api()
      .put(`/v1/registration/${created.body.data.userId}/email-verification`)
      .set(appHeaders(config.securityAppSlug))
      .send({ verifiedEmail: user.email })
      .expect(403);
  });
});
