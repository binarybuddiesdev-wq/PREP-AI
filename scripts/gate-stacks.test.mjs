import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stacksForChanges } from './gate-stacks.js';

test('each package selects its own stack, and route specs belong to the server', () => {
  assert.deepEqual(stacksForChanges(['ui/src/app.tsx'], 'feature'), ['ui']);
  assert.deepEqual(stacksForChanges(['routes/user-api-spec.md'], 'feature'), ['server']);
  assert.deepEqual(stacksForChanges(['server/a.ts', 'ui/b.ts'], 'feature'), ['server', 'ui']);
});

test('shared files select both stacks', () => {
  assert.deepEqual(stacksForChanges(['eslint.config.js'], 'feature'), ['server', 'ui']);
  assert.deepEqual(stacksForChanges(['.github/workflows/ci.yml'], 'feature'), ['server', 'ui']);
});

test('documentation alone selects none', () => {
  assert.deepEqual(stacksForChanges(['docs/WORKLOG.md', 'README.md'], 'feature'), []);
});

test('main is checked in full, because its commits have nothing to diff against', () => {
  assert.deepEqual(stacksForChanges([], 'main'), ['server', 'ui']);
});
