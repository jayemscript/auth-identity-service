import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { AppDataSource } from '../../../database/data-source';
import { hashPassword } from '../../../auth/password-hashing';
import { issueApplicationCredential } from './application-credential';

interface AppSeed {
  name: string;
  clientType: string;
  slug: string;
}

interface UserSeed {
  name: string;
  email: string;
  username: string;
  password?: string;
  passwordSecret?: string; // Legacy seed key, treated as the literal password.
  appsSlugs: string[];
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
          `SELECT id, name, client_type, status FROM apps.applications
           WHERE slug = $1 FOR UPDATE`,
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
          if (existing.status !== 'active')
            throw new Error(`App ${app.slug} is not active`);
          const [activeCredential] = await tx.query(
            `SELECT id FROM apps.application_credentials
             WHERE application_id = $1 AND revoked_at IS NULL
             LIMIT 1`,
            [existing.id],
          );
          if (!activeCredential) {
            const credential = await issueApplicationCredential(
              tx,
              existing.id,
            );
            issued.push({ slug: app.slug, value: credential.value });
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
  if (!appsSlugs.length)
    throw new Error(`User ${email} must belong to at least one app`);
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
  const seededEmails = seeds.flatMap(({ email, appsSlugs }) =>
    appsSlugs.map((slug) => `${slug}\0${email}`),
  );
  const seededUsernames = seeds.flatMap(({ username, appsSlugs }) =>
    appsSlugs.map((slug) => `${slug}\0${username}`),
  );
  if (
    new Set(seededEmails).size !== seededEmails.length ||
    new Set(seededUsernames).size !== seededUsernames.length
  )
    throw new Error('Seed emails and usernames must be unique within each app');

  await AppDataSource.initialize();
  try {
    await AppDataSource.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        'auth-identity-service-bootstrap-users',
      ]);
      for (const seed of seeds) {
        const appRows = seed.appsSlugs.length
          ? await tx.query(
              `SELECT id, slug FROM apps.applications
               WHERE lower(slug::text) = ANY($1::text[]) AND status = 'active'`,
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

        for (const slug of seed.appsSlugs) {
          const applicationId = appIds.get(slug);
          const matchedUsers = await tx.query(
            `SELECT id, name, lower(email) AS email, lower(username) AS username
             FROM identity.users
             WHERE application_id = $1
               AND (lower(email) = $2 OR lower(username) = $3)
             FOR UPDATE`,
            [applicationId, seed.email, seed.username],
          );
          if (matchedUsers.length) {
            const [existing] = matchedUsers;
            if (
              matchedUsers.length !== 1 ||
              existing.email !== seed.email ||
              existing.username !== seed.username ||
              existing.name !== seed.name
            )
              throw new Error(
                `Seed identity conflicts with an existing account for ${seed.email} in ${slug}`,
              );
            continue;
          }

          const userId = randomUUID();
          const passwordHash = await hashPassword(seed.password);
          await tx.query(
            `INSERT INTO identity.users
               (id, application_id, name, email, email_verified, username)
             VALUES ($1, $2, $3, $4, false, $5)`,
            [userId, applicationId, seed.name, seed.email, seed.username],
          );
          await tx.query(
            `INSERT INTO identity.accounts
               (id, account_id, provider_id, user_id, password_hash)
             VALUES ($1, $2, 'credential', $2, $3)`,
            [randomUUID(), userId, passwordHash],
          );
          await tx.query(
            `INSERT INTO identity.user_configs
               (id, user_id, creation_source, created_by_application_id)
             VALUES ($1, $2, 'seed', $3)`,
            [randomUUID(), userId, applicationId],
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
  users: bootstrapUsers,
};
const selectedCommand = commands[command ?? ''];
if (!selectedCommand) {
  console.error('Usage: bootstrap.ts <apps|users> <seed-file>');
  process.exitCode = 1;
} else {
  void selectedCommand(seedPath).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
