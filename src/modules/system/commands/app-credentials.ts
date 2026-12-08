import 'dotenv/config';
import { AppDataSource } from '../../../database/data-source';
import { issueApplicationCredential } from './application-credential';

async function main() {
  const [action, appSlug, ...extraArguments] = process.argv.slice(2);
  if (action !== 'issue' || !appSlug || extraArguments.length > 0)
    throw new Error('Usage: issue <app-slug>');
  await AppDataSource.initialize();
  try {
    const [app] = await AppDataSource.query(
      `SELECT id FROM apps.applications WHERE slug = $1 AND status = 'active'`,
      [appSlug.toLowerCase()],
    );
    if (!app) throw new Error(`Active app ${appSlug} was not found.`);
    const credential = await AppDataSource.transaction(async (tx) => {
      return issueApplicationCredential(tx, app.id);
    });
    console.log(
      `The previous credential was revoked. Save this credential once.\n${credential.value}`,
    );
  } finally {
    await AppDataSource.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
