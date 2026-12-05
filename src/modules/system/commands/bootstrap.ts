import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { AppDataSource } from '../../../database/data-source';
import { auth } from '../../../auth/better-auth';
import { withBetterAuthTransaction } from '../../../common/database';
import { issueApplicationCredential } from './application-credential';
import {
  BOOTSTRAP_STARTER_SCOPES,
  missingBootstrapScopes,
} from './starter-scopes';

interface AppSeed {
  name: string;
  clientType: string;
  slug: string;
}

interface PolicyEntry {
  key: string;
  value: unknown;
}

interface AppPolicySeed {
  app_name: string;
  app_slug: string;
  policy: PolicyEntry[];
}

interface UserSeed {
  name: string;
  email: string;
  username: string;
  password?: string;
  passwordSecret?: string; // Legacy seed key, treated as the literal password.
  appsSlugs: string[];
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(
      ([left], [right]) => left.localeCompare(right),
    );
    return `{${entries
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

async function readSeed<T>(path: string | undefined, usage: string): Promise<T[]> {
  if (!path) throw new Error(`Usage: make ${usage} SEED_FILE=path`);
  const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Seed file must contain a JSON array');
  return parsed as T[];
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`Each seed entry requires ${field}`);
  return value.trim();
}

function normalizedSlug(value: string): string {
  const slug = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/.test(slug))
    throw new Error(`Invalid app slug ${value}`);
  return slug;
}

async function bootstrapApps(path: string | undefined): Promise<void> {
  const apps = await readSeed<AppSeed>(path, 'bootstrap_apps');
  const normalized = apps.map((app) => ({
    name: requireString(app.name, 'name'),
    clientType: requireString(app.clientType, 'clientType'),
    slug: normalizedSlug(requireString(app.slug, 'slug')),
  }));
  const slugs = normalized.map(({ slug }) => slug);
  const names = normalized.map(({ name }) => name.toLowerCase());
  if (new Set(slugs).size !== slugs.length)
    throw new Error('App slugs must be unique within the seed');
  if (new Set(names).size !== names.length)
    throw new Error('App names must be unique within the seed');

  await AppDataSource.initialize();
  try {
    const issued: Array<{ slug: string; value: string }> = [];
    await AppDataSource.transaction(async (tx) => {
      for (const app of normalized) {
        const [existing] = await tx.query(
          `SELECT id, name, client_type FROM apps.applications WHERE slug = $1`,
          [app.slug],
        );
        if (existing) {
          if (
            existing.name !== app.name ||
            existing.client_type !== app.clientType
          )
            throw new Error(
              `App ${app.slug} is already registered with different metadata`,
            );
          // Bootstrap inserts the app and its original credential in one transaction.
          const [original] = await tx.query(
            `WITH original_credential AS (
               SELECT c.id, c.revoked_at, c.expires_at, count(*) OVER () AS matches
               FROM apps.application_credentials c
               JOIN apps.applications a ON a.id = c.application_id
               WHERE a.id = $1 AND a.status = 'active'
                 AND c.name = (a.slug::text || '-bootstrap')
                 AND c.created_at = a.created_at
             )
             SELECT original.id, original.revoked_at, original.expires_at,
                    original.matches,
                    COALESCE(array_agg(scope.scope) FILTER (WHERE scope.scope IS NOT NULL), '{}') AS scopes
             FROM original_credential original
             LEFT JOIN apps.application_credential_scopes scope ON scope.credential_id = original.id
             GROUP BY original.id, original.revoked_at, original.expires_at, original.matches`,
            [existing.id],
          );
          if (original && Number(original.matches) === 1 && !original.revoked_at &&
            (!original.expires_at || new Date(original.expires_at) > new Date())) {
            const missingScopes = missingBootstrapScopes(
              Array.isArray(original.scopes) ? original.scopes : [],
            );
            if (missingScopes.length)
              await tx.query(
                `INSERT INTO apps.application_credential_scopes (credential_id, scope)
                 SELECT $1, scopes.scope FROM unnest($2::text[]) AS scopes(scope)
                 ON CONFLICT (credential_id, scope) DO NOTHING`,
                [original.id, missingScopes],
              );
          }
          continue;
        }

        const [nameConflict] = await tx.query(
          `SELECT slug FROM apps.applications WHERE lower(name) = lower($1)`,
          [app.name],
        );
        if (nameConflict)
          throw new Error(
            `App name ${app.name} is already used by ${nameConflict.slug}`,
          );

        const applicationId = randomUUID();
        await tx.query(
          `INSERT INTO apps.applications(id, slug, name, client_type) VALUES ($1, $2, $3, $4)`,
          [applicationId, app.slug, app.name, app.clientType],
        );
        const credential = await issueApplicationCredential(
          tx,
          applicationId,
          `${app.slug}-bootstrap`,
          BOOTSTRAP_STARTER_SCOPES,
        );
        issued.push({ slug: app.slug, value: credential.value });
      }
    });
    for (const credential of issued)
      console.log(`App ${credential.slug} credential, save it once:\n${credential.value}`);
  } finally {
    await AppDataSource.destroy();
  }
}

async function bootstrapAppPolicies(path: string | undefined): Promise<void> {
  const seeds = await readSeed<AppPolicySeed>(path, 'bootstrap_apps_policies');
  const normalized = seeds.map((seed) => {
    const name = requireString(seed.app_name, 'app_name');
    const slug = normalizedSlug(requireString(seed.app_slug, 'app_slug'));
    if (!Array.isArray(seed.policy))
      throw new Error(`Policy for app ${slug} must be an array`);
    const policy = seed.policy.map((entry) => ({
      key: requireString(entry?.key, `policy key for app ${slug}`),
      value: entry?.value,
    }));
    if (policy.some(({ value }) => value === undefined))
      throw new Error(`Every policy entry for app ${slug} requires a value`);
    if (new Set(policy.map(({ key }) => key)).size !== policy.length)
      throw new Error(`Policy keys for app ${slug} must be unique`);
    return { name, slug, policy };
  });

  await AppDataSource.initialize();
  try {
    await AppDataSource.transaction(async (tx) => {
      for (const seed of normalized) {
        const [app] = await tx.query(
          `SELECT id FROM apps.applications
           WHERE slug = $1 AND lower(name) = lower($2)`,
          [seed.slug, seed.name],
        );
        if (!app)
          throw new Error(
            `Registered app ${seed.name} (${seed.slug}) was not found`,
          );
        for (const entry of seed.policy) {
          const [existing] = await tx.query(
            `SELECT value FROM apps.application_policy_entries WHERE application_id = $1 AND key = $2`,
            [app.id, entry.key],
          );
          if (existing) {
            if (stableJson(existing.value) !== stableJson(entry.value))
              throw new Error(
                `Policy ${entry.key} for app ${seed.slug} already has a different value`,
              );
            continue;
          }
          await tx.query(
            `INSERT INTO apps.application_policy_entries(application_id, key, value) VALUES ($1, $2, $3::jsonb)`,
            [app.id, entry.key, JSON.stringify(entry.value)],
          );
        }
      }
    });
  } finally {
    await AppDataSource.destroy();
  }
}

function validateUserSeed(seed: UserSeed) {
  const name = requireString(seed.name, 'name');
  const email = requireString(seed.email, 'email').toLowerCase();
  const username = requireString(seed.username, 'username').toLowerCase();
  if (seed.password !== undefined && seed.passwordSecret !== undefined)
    throw new Error(`User ${email} must provide only one password field`);
  const password = seed.password ?? seed.passwordSecret;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw new Error(`Invalid email address ${email}`);
  if (!/^[a-z0-9][a-z0-9_.-]{2,31}$/.test(username))
    throw new Error(`Invalid username ${username}`);
  if (!Array.isArray(seed.appsSlugs))
    throw new Error(`User ${email} requires appsSlugs as an array`);
  const appsSlugs = seed.appsSlugs.map((slug) =>
    normalizedSlug(requireString(slug, `appsSlugs entry for ${email}`)),
  );
  if (new Set(appsSlugs).size !== appsSlugs.length)
    throw new Error(`App slugs for user ${email} must be unique`);
  if (
    typeof password !== 'string' ||
    password.length < 8 ||
    password.trim().length === 0 ||
    password.trim().toLowerCase().startsWith('replace_with')
  )
    throw new Error(`User ${email} requires a generated password of at least 8 characters`);
  return { name, email, username, password, appsSlugs };
}

async function bootstrapUsers(path: string | undefined): Promise<void> {
  const seeds = (await readSeed<UserSeed>(path, 'bootstrap_users')).map(
    validateUserSeed,
  );
  const identities = seeds.flatMap(({ email, username }) => [email, username]);
  if (new Set(identities).size !== identities.length)
    throw new Error('Seed email addresses and usernames must be unique');

  await AppDataSource.initialize();
  try {
    await AppDataSource.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        'auth-identity-service-bootstrap-users',
      ]);
      for (const seed of seeds) {
        const appRows = seed.appsSlugs.length
          ? await tx.query(
              `SELECT id, slug FROM apps.applications WHERE lower(slug::text) = ANY($1::text[])`,
              [seed.appsSlugs],
            )
          : [];
        const appIds = new Map(
          appRows.map((app: { id: string; slug: string }) => [
            String(app.slug).toLowerCase(),
            app.id,
          ]),
        );
        const missingSlugs = seed.appsSlugs.filter((slug) => !appIds.has(slug));
        if (missingSlugs.length)
          throw new Error(
            `User ${seed.email} references unregistered app(s): ${missingSlugs.join(', ')}`,
          );

        const matchedUsers = await tx.query(
          `SELECT id, name, lower(email) AS email, lower(username) AS username, deleted_at
           FROM identity.users WHERE lower(email) = $1 OR lower(username) = $2`,
          [seed.email, seed.username],
        );
        let userId: string;
        if (matchedUsers.length) {
          const [existing] = matchedUsers;
          if (
            matchedUsers.length !== 1 ||
            Boolean(existing.deleted_at) ||
            existing.email !== seed.email ||
            existing.username !== seed.username ||
            existing.name !== seed.name
          )
            throw new Error(
              `Seed identity conflicts with an existing account for ${seed.email}`,
            );
          userId = existing.id;
        } else {
          const signUpEmail = auth.api.signUpEmail as unknown as (input: {
            body: Record<string, unknown>;
          }) => Promise<{ user: { id: string } }>;
          const result = await withBetterAuthTransaction(tx, () =>
            signUpEmail({
              body: {
                email: seed.email,
                name: seed.name,
                username: seed.username,
                password: seed.password,
              },
            }),
          );
          userId = result.user.id;
        }

        await tx.query(
          `INSERT INTO identity.user_configs(id, user_id, creation_source)
           VALUES ($1, $2, 'seed') ON CONFLICT (user_id) DO NOTHING`,
          [randomUUID(), userId],
        );

        for (const slug of seed.appsSlugs) {
          await tx.query(
            `INSERT INTO identity.user_application_access(id, user_id, application_id, status, grant_source)
             VALUES ($1, $2, $3, 'active', 'seed') ON CONFLICT (user_id, application_id) DO NOTHING`,
            [randomUUID(), userId, appIds.get(slug)],
          );
        }
      }
    });
  } finally {
    await AppDataSource.destroy();
  }
}

const [command, seedPath] = process.argv.slice(2);
const commands: Record<string, (path: string | undefined) => Promise<void>> = {
  apps: bootstrapApps,
  policies: bootstrapAppPolicies,
  users: bootstrapUsers,
};
const selectedCommand = commands[command ?? ''];
if (!selectedCommand) {
  console.error('Usage: bootstrap.ts <apps|policies|users> <seed-file>');
  process.exitCode = 1;
} else {
  void selectedCommand(seedPath).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
