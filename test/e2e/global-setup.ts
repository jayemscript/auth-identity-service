import { createHash } from 'node:crypto';
import { Client } from 'pg';
import {
  credentialFor,
  E2E_REGISTRATION_SCOPES,
  E2E_SCOPES,
  readE2EConfig,
} from './support/config';

async function setup(): Promise<void> {
  const config = readE2EConfig();
  const client = new Client(config.db);
  const requiredSlugs = [
    config.publicAppSlug,
    config.alternateAppSlug,
    config.securityAppSlug,
    config.lockoutAppSlug,
    config.eventAppSlug,
    config.anyRegistrationAppSlug,
    config.disabledRegistrationAppSlug,
    config.verificationAppSlug,
    config.verificationAlternateAppSlug,
  ];
  await client.connect();
  try {
    const relations = await client.query<{ relation: string; found: string | null }>(
      `SELECT relation, to_regclass(relation)::text AS found
       FROM unnest($1::text[]) AS t(relation)`,
      [
        [
          'public.migrations',
          'system.policy_definitions',
          'apps.applications',
          'apps.application_credentials',
          'apps.application_credential_scopes',
          'auth.jwks',
          'security.audit_logs',
          'security.security_events',
          'security.login_attempts',
          'security.account_lockouts',
          'security.ip_rules',
          'security.email_domain_rules',
          'security.user_devices',
          'events.event_catalog',
          'events.domain_events',
          'events.webhook_endpoints',
          'events.webhook_deliveries',
        ],
      ],
    );
    const missing = relations.rows
      .filter((row) => !row.found)
      .map((row) => row.relation);
    if (missing.length) {
      throw new Error(
        `E2E tests stopped: migrations are incomplete. Missing: ${missing.join(', ')}.`,
      );
    }

    await provisionFixtureApps(client, config);

    const apps = await client.query<{ slug: string }>(
      `SELECT slug::text AS slug FROM apps.applications
       WHERE status = 'active' AND slug = ANY($1::text[])`,
      [requiredSlugs],
    );
    const foundSlugs = new Set(apps.rows.map((row) => row.slug.toLowerCase()));
    const absentSlugs = requiredSlugs.filter((slug) => !foundSlugs.has(slug));
    if (absentSlugs.length) {
      throw new Error(
        `E2E tests stopped: bootstrap is missing active app(s): ${absentSlugs.join(', ')}.`,
      );
    }
  } finally {
    await client.end();
  }

  const cleanupClient = new Client(config.db);
  await cleanupClient.connect();
  try {
    await cleanupClient.query('BEGIN');
    try {
      const fixtureSlugs = [
        config.securityAppSlug,
        config.lockoutAppSlug,
        config.eventAppSlug,
        config.anyRegistrationAppSlug,
        config.disabledRegistrationAppSlug,
        config.verificationAppSlug,
        config.verificationAlternateAppSlug,
      ];
      const fixtureApps = await cleanupClient.query<{ id: string }>(
        'SELECT id FROM apps.applications WHERE slug = ANY($1::text[])',
        [fixtureSlugs],
      );
      const fixtureIds = fixtureApps.rows.map(({ id }) => id);
      if (fixtureIds.length) {
        await cleanupClient.query('DELETE FROM events.webhook_deliveries WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM auth.sessions WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM events.domain_events WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM events.webhook_endpoints WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM security.ip_rules WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM security.email_domain_rules WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM security.account_lockouts WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM security.login_attempts WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM security.user_devices WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
        await cleanupClient.query('DELETE FROM security.security_events WHERE application_id = ANY($1::uuid[])', [fixtureIds]);
      }
      await cleanupClient.query(
        `DELETE FROM identity.users WHERE email::text ILIKE $1`,
        [`e2e-${config.runTag}-%@example.test`],
      );
      await cleanupClient.query(
        `DELETE FROM apps.application_credentials WHERE name LIKE $1`,
        [`local-e2e-${config.runTag}-%`],
      );
      await cleanupClient.query('COMMIT');
    } catch (error) {
      await cleanupClient.query('ROLLBACK');
      throw error;
    }
  } finally {
    await cleanupClient.end();
  }

  let response: Response;
  try {
    response = await fetch(`${config.apiBaseUrl}/health`, {
      headers: { 'X-API-Key': config.apiKey },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error(
      `E2E tests stopped: the local API is not reachable at ${config.apiBaseUrl}. Start the server and retry.`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `E2E tests stopped: GET /health returned ${response.status}. Confirm the service is ready and the .env API_KEY matches the running server.`,
    );
  }
  const health = (await response.json()) as { data?: { status?: string } };
  if (health.data?.status !== 'ready') {
    throw new Error('E2E tests stopped: GET /health did not report ready.');
  }

  const setupClient = new Client(config.db);
  await setupClient.connect();
  try {
    await provisionCredentials(setupClient, config, requiredSlugs);
  } finally {
    await setupClient.end();
  }
}

async function provisionFixtureApps(
  client: Client,
  config: ReturnType<typeof readE2EConfig>,
): Promise<void> {
  await client.query('BEGIN');
  try {
    const apps = [
      { slug: config.securityAppSlug, name: 'E2E Security Rules', clientType: 'test', threshold: 0, mode: 'public', approval: 'auto_approve' },
      { slug: config.lockoutAppSlug, name: 'E2E Login Lockouts', clientType: 'test', threshold: 3, mode: 'public', approval: 'auto_approve' },
      { slug: config.eventAppSlug, name: 'E2E Event Outbox', clientType: 'test', threshold: 0, mode: 'public', approval: 'auto_approve' },
      { slug: config.anyRegistrationAppSlug, name: 'E2E Any Registration', clientType: 'test', threshold: 0, mode: 'any', approval: 'auto_approve' },
      { slug: config.disabledRegistrationAppSlug, name: 'E2E Disabled Registration', clientType: 'test', threshold: 0, mode: 'disabled', approval: 'auto_approve' },
      { slug: config.verificationAppSlug, name: 'E2E Email Verification', clientType: 'test', threshold: 0, mode: 'public', approval: 'email_verification' },
      { slug: config.verificationAlternateAppSlug, name: 'E2E Email Verification Alternate', clientType: 'test', threshold: 0, mode: 'public', approval: 'email_verification' },
    ];
    for (const app of apps) {
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM apps.applications WHERE slug = $1',
        [app.slug],
      );
      let applicationId = existing.rows[0]?.id;
      if (!applicationId) {
        const id = await client.query<{ id: string }>('SELECT gen_random_uuid() AS id');
        applicationId = id.rows[0].id;
        await client.query(
          'INSERT INTO apps.applications(id,slug,name,client_type) VALUES ($1,$2,$3,$4)',
          [applicationId, app.slug, app.name, app.clientType],
        );
      }
      const policy = {
        'registration.mode': app.mode,
        'account.approval': app.approval,
        'email_verification.required': false,
        'session.max_concurrent': 20,
        'session.idle_timeout_minutes': 10080,
        'risk.lockout_threshold': app.threshold,
        'risk.lockout_duration_minutes': '5',
      };
      for (const [key, value] of Object.entries(policy))
        await client.query(
          `INSERT INTO apps.application_policy_entries(application_id,key,value)
           VALUES ($1,$2,$3::jsonb) ON CONFLICT (application_id,key) DO NOTHING`,
          [applicationId, key, JSON.stringify(value)],
        );
      const existingPolicy = await client.query<{ key: string; value: unknown }>(
        'SELECT key,value FROM apps.application_policy_entries WHERE application_id = $1',
        [applicationId],
      );
      for (const [key, value] of Object.entries(policy)) {
        const stored = existingPolicy.rows.find((entry) => entry.key === key)?.value;
        if (JSON.stringify(stored) !== JSON.stringify(value))
          throw new Error(`Fixture app ${app.slug} has conflicting policy ${key}.`);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function provisionCredentials(
  client: Client,
  config: ReturnType<typeof readE2EConfig>,
  appSlugs: string[],
): Promise<void> {
  await client.query('BEGIN');
  try {
    for (const slug of new Set(appSlugs)) {
      const [full, limited, registration] = [
        credentialFor(config, slug, 'full'),
        credentialFor(config, slug, 'limited'),
        credentialFor(config, slug, 'registration'),
      ];
      const app = await client.query<{ id: string }>(
        `SELECT id FROM apps.applications WHERE slug = $1 AND status = 'active'`,
        [slug],
      );
      const applicationId = app.rows[0]?.id;
      if (!applicationId) throw new Error(`App ${slug} disappeared during setup.`);

      for (const credential of [full, limited, registration]) {
        const hash = createHash('sha256')
          .update(credential.secret)
          .digest('hex');
        await client.query(
          `DELETE FROM apps.application_credentials WHERE id = $1`,
          [credential.id],
        );
        await client.query(
          `INSERT INTO apps.application_credentials
             (id, application_id, name, secret_hash, expires_at, revoked_at)
           VALUES ($1, $2, $3, $4, now() + interval '4 hours', NULL)`,
          [credential.id, applicationId, credential.name, hash],
        );
        const scopes = credential === full
          ? E2E_SCOPES
          : credential === registration
            ? E2E_REGISTRATION_SCOPES
            : ['auth:login'];
        for (const scope of scopes) {
          await client.query(
            `INSERT INTO apps.application_credential_scopes (credential_id, scope)
             VALUES ($1, $2)`,
            [credential.id, scope],
          );
        }
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export default setup;
