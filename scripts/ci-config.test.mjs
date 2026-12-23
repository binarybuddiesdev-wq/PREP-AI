// Guards the mistakes that stop GitHub Actions before any check runs.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';
import { parse } from 'yaml';

const fromRoot = (relative) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const readJson = (relative) => JSON.parse(readFileSync(fromRoot(relative), 'utf8'));

const packageFiles = [
  'package.json',
  'server/package.json',
  'ui/package.json',
  'piston-cli/package.json',
];
const workflows = readdirSync(fromRoot('.github/workflows'))
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => ({
    file,
    document: parse(readFileSync(fromRoot(`.github/workflows/${file}`), 'utf8')),
  }));

test('every package declares the same pnpm in packageManager', () => {
  const declared = packageFiles.map((file) => `${file}: ${readJson(file).packageManager}`);
  const expected = readJson('server/package.json').packageManager;
  assert.deepEqual(
    declared,
    packageFiles.map((file) => `${file}: ${expected}`)
  );
});

test('workflows take the pnpm version from packageManager, not their own pin', () => {
  for (const { file, document } of workflows) {
    for (const job of Object.values(document.jobs)) {
      for (const step of job.steps ?? []) {
        if (step.uses?.startsWith('pnpm/action-setup')) {
          assert.equal(step.with?.version, undefined, `${file} pins pnpm separately`);
        }
      }
    }
  }
});

test('workflow permissions are literal values GitHub accepts', () => {
  for (const { file, document } of workflows) {
    const blocks = [document, ...Object.values(document.jobs)];
    for (const { permissions } of blocks) {
      if (permissions === undefined || typeof permissions === 'string') continue;
      for (const [scope, value] of Object.entries(permissions)) {
        assert.ok(['read', 'write', 'none'].includes(value), `${file}: ${scope} is ${value}`);
      }
    }
  }
});

test('every database SQL script stops psql at the first error', () => {
  for (const directory of ['server/prisma/audit', 'server/prisma/rls']) {
    for (const file of readdirSync(fromRoot(directory)).filter((name) => name.endsWith('.sql'))) {
      const firstLine = readFileSync(fromRoot(`${directory}/${file}`), 'utf8').split(/\r?\n/)[0];
      assert.equal(firstLine, '\\set ON_ERROR_STOP on', `${directory}/${file}`);
    }
  }
});

test('server and UI agree on the API error codes', () => {
  const codes = (file) =>
    [...readFileSync(fromRoot(file), 'utf8').matchAll(/^ {2}([A-Z_]+): '([A-Z_]+)',$/gm)].map(
      ([, key, value]) => `${key}=${value}`
    );
  const server = codes('server/src/common/constants/error-codes.ts');
  assert.ok(server.length > 0);
  assert.deepEqual(codes('ui/src/core/api/errorCodes.ts'), server);
});

test('the database and the application allow the same audit actions', () => {
  const read = (file) => readFileSync(fromRoot(file), 'utf8');
  const actions = (source, pattern) => [...source.matchAll(pattern)].map(([, name]) => name).sort();
  const inSql = actions(
    read('server/prisma/audit/001-audit-log-controls.sql'),
    /WHEN '([a-z_]+\.[a-z_]+)' THEN/g
  );
  const source = read('server/src/modules/audit/audit-log.service.ts');
  const union = source.slice(source.indexOf('TAuditAction'), source.indexOf('TAuditResourceType'));
  assert.ok(inSql.length > 0);
  assert.deepEqual(actions(union, /\| '([a-z_]+\.[a-z_]+)'/g), inSql);
});
