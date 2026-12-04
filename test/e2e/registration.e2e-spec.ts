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

  it('allows public registration without proof when the app auto-approves accounts', async () => {
    const user = uniqueUser('public-registration');
    trackUserEmail(user.email);
    const response = await api()
      .post('/v1/registration/public')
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
  });

  it('allows public and backend registration in any mode', async () => {
    const publicUser = uniqueUser('any-public');
    const backendUser = uniqueUser('any-backend');
    trackUserEmail(publicUser.email);
    trackUserEmail(backendUser.email);

    await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.anyRegistrationAppSlug))
      .send(publicUser)
      .expect(201);
    await api()
      .post('/v1/registration/internal')
      .set(appHeaders(config.anyRegistrationAppSlug))
      .send(backendUser)
      .expect(201);
  });

  it('allows backend account creation in disabled mode and blocks public registration', async () => {
    const backendUser = uniqueUser('disabled-backend');
    const publicUser = uniqueUser('disabled-public');
    trackUserEmail(backendUser.email);
    trackUserEmail(publicUser.email);

    await api()
      .post('/v1/registration/internal')
      .set(appHeaders(config.disabledRegistrationAppSlug))
      .send(backendUser)
      .expect(201);
    await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.disabledRegistrationAppSlug))
      .send(publicUser)
      .expect(403);
  });

  it('rejects backend registration in public mode and credentials without users:create', async () => {
    const deniedUser = uniqueUser('public-backend');
    const limitedUser = uniqueUser('limited-backend');
    trackUserEmail(deniedUser.email);
    trackUserEmail(limitedUser.email);

    await api()
      .post('/v1/registration/internal')
      .set(appHeaders(config.securityAppSlug))
      .send(deniedUser)
      .expect(403);
    await api()
      .post('/v1/registration/internal')
      .set(appHeaders(config.anyRegistrationAppSlug, { profile: 'registration' }))
      .send(limitedUser)
      .expect(403);
  });

  it('stores an unverified account and allows app-scoped email verification', async () => {
    const user = uniqueUser('verification');
    trackUserEmail(user.email);
    const registration = await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.verificationAppSlug))
      .send(user)
      .expect(201);

    await api()
      .post('/v1/auth/login')
      .set(appHeaders(config.verificationAppSlug))
      .send({ identifier: user.email, password: user.password })
      .expect(401);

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
      .post('/v1/registration/public')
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
      .post('/v1/registration/public')
      .set(appHeaders(config.verificationAppSlug, { profile: 'registration' }))
      .send({ ...user, verifiedEmail: user.email })
      .expect(403);
    await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.verificationAppSlug))
      .send({ ...mismatched, verifiedEmail: 'other@example.test' })
      .expect(403);
    await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.verificationAppSlug))
      .send({ ...user, verifiedEmail: user.email.toUpperCase() })
      .expect(201);
  });

  it('returns a conflict for duplicate registration', async () => {
    const user = uniqueUser('duplicate');
    trackUserEmail(user.email);
    await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(201);
    const response = await api()
      .post('/v1/registration/public')
      .set(appHeaders(config.securityAppSlug))
      .send(user)
      .expect(409);
    expect(response.body.message).toMatch(/already exists/i);
  });
});
