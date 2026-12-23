# Mastra rules — full text and examples

Reference for the `mastra-ai` skill. The seven non-negotiable rules with correct and wrong examples.

## The non-negotiable rules

### 1. Models from `getModel()`, failover from the router functions

```ts
// CORRECT: in a service, so a failed provider is retried on the other one
await chatWithFailover((provider) => agent.generate(prompt, { model: getModel(provider) }));

// WRONG: no failover, however the agent was defined
await agent.generate(prompt);

// WRONG: bypasses provider choice and model overrides
model: nvidiaProvider.chat('some-model'),
```

`getModel()` builds one provider's model. Only `chatWithFailover` and
`streamWithFailover` try the second provider.

### 2. Every agent is registered in `mastra.config.ts`

```ts
// CORRECT — agent is in the agents map
export const mastra = new Mastra({
  agents: {
    techExpertAgent,
    newAgent, // ← new agent added here
  },
});

// WRONG — agent exists but is not registered
// mastra.getAgent('newAgent') returns undefined
```

If you add an agent file but forget to register it in
`mastra.config.ts`, `mastra.getAgent('id')` returns `undefined`.

### 3. Use `mastra.getAgent('id')` — not a direct import

```ts
// CORRECT
const agent = mastra.getAgent('techExpertAgent');

// WRONG
import { techExpertAgent } from '../../mastra/agents/tech-expert-agent.js';
const agent = techExpertAgent;
```

The `mastra` singleton manages agent lifecycle and state.
Importing the agent directly bypasses this and breaks the
singleton pattern.

### 4. The `id` must match the export name and the getAgent call

```ts
// In the agent file:
export const techExpertAgent = new Agent({
  id: 'techExpertAgent',  // ← must match
});

// In the service:
const agent = mastra.getAgent('techExpertAgent');  // ← must match

// In mastra.config.ts:
agents: { techExpertAgent },  // ← must match
```

All three must agree. If any one is different, `getAgent` fails
silently or throws.

### 5. A fallback is never a result

`errorStrategy: 'fallback'` hides the failure. Use it only when the caller
recognises the fallback and reports a failure (theory evaluation does). A
generated question or a score that silently came from a fallback is a defect:
without a fallback the error reaches the job or the endpoint, which reports it.

### 6. The Zod schema and any fallback have the same shape

The fallback is used as it is, so it must pass `schema.parse()`. A plain
`z.object` drops unknown keys rather than rejecting them, so an extra field is
silently lost, not reported.

### 7. Use `.js` extensions in all imports

```ts
// CORRECT
import { getModel } from '../providers.js';
import { mastra } from '../../mastra/mastra.config.js';
import { ApiTags } from '@/common/index.js';

// WRONG
import { getModel } from '../providers';
import { mastra } from '../../mastra/mastra.config';
import { ApiTags } from '@/common';
```

ESM / NodeNext — both relative imports (`./`, `../`) AND path alias imports (`@/...`) must include the `.js` extension.
