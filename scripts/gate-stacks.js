// Which stacks a set of changed files has to be checked against.
const BOTH = ['server', 'ui'];

export const stacksForChanges = (changed, branch) => {
  // On main there is no merge base to diff against, so committed work would look unchanged.
  if (branch === 'main') return BOTH;

  const stacks = new Set();
  for (const file of changed) {
    if (file.startsWith('server/') || file.startsWith('routes/')) {
      stacks.add('server');
    } else if (file.startsWith('ui/')) {
      stacks.add('ui');
    } else if (!file.startsWith('docs/') && !file.endsWith('.md')) {
      return BOTH;
    }
  }
  return BOTH.filter((stack) => stacks.has(stack));
};
