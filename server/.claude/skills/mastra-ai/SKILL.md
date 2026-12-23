---
name: mastra-ai
description: Use when adding, changing or debugging a Mastra AI agent, the LLM provider router (NVIDIA primary, Groq fallback), structured-output Zod schemas, prompts and prompt-injection guards, the offline evals, or any agent.generate call in the PrepAI server. Triggers on work in server/src/mastra or in a service that calls mastra.getAgent.
---

# Mastra AI

Conventions for the agents, the provider router and the services that call them. Framework wiring is `nestjs-developer`; the endpoint in front of an agent is `api-design`; mocking an agent in a spec is `testing`. A controller or service with no LLM call is not this skill.

## When to use

- Adding or editing an agent (`server/src/mastra/agents/`) or its prompt
- Changing the provider router or adding a provider (`providers.ts`)
- Writing or changing a structured-output Zod schema
- Calling an agent from a service, or debugging a failed generation (timeout, schema mismatch, provider error, blocked input)
- Changing the offline evaluations (`server/src/mastra/evals/`)

## At a glance

- **Pinned SDK:** `@mastra/core` `1.81.0`; providers via `@ai-sdk/openai` (NVIDIA NIM and Groq are both OpenAI-compatible); schemas in Zod v4. The bundled reference for this version is `node_modules/@mastra/core/dist/docs/SKILL.md`; check it and the type definitions before using an API from the live docs, which may target a newer release.
- **Files:** `mastra.config.ts` (the singleton and agents map), `providers.ts` (router: `getModel()`, `chatWithFailover()`, `streamWithFailover()`), `prompt-injection-guard.ts` (`createPromptInjectionGuard()`), `agents/*.ts` (one agent per file, prompts in `*-prompts.ts` beside it).
- **Agents today:** `techExpertAgent`, `theoryEvaluatorAgent`, `pdfStudyAgent`, `codingReviewAgent`, `studyCoachAgent`, `questionBankAgent`. Each is deliberately minimal (`id`, `name`, `instructions`, `model`), with no tools, memory or processors on the definition. Services attach the prompt-injection guard per call as an `inputProcessors` entry.
- **Providers:** NVIDIA primary, Groq fallback (ADR-0007). `LLM_PROVIDER` forces one; otherwise whichever API key is present.
- **Not configured:** the Mastra singleton has no storage, memory, workflow, vector or observability setup. Do not assume a feature persists anything because the package supports it; Mastra storage is a separate adapter, not PrepAI's Prisma client.

## Choose the smallest Mastra feature that fits

Mastra does not replace PrepAI's API, database, authentication or BullMQ architecture.

| Need                                                                           | PrepAI choice                                                                                                    | Use when                                                                                                     |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| One model call with instructions and typed output                              | Registered `Agent` + `generate()` with a Zod schema                                                              | Bounded one-shot generation, such as theory evaluation                                                       |
| A repeatable multi-stage sequence (branching, parallel steps, typed hand-offs) | Mastra workflow                                                                                                  | The operation has several meaningful stages; persisted business state stays in PostgreSQL                    |
| A queued job that survives restarts and exposes status to clients              | Existing BullMQ + PostgreSQL lifecycle                                                                           | Coding execution and theory evaluation today. PostgreSQL is the source of truth; BullMQ delivers and retries |
| A long agent turn that resumes after a disconnect or restart                   | Mastra durable agent / background task                                                                           | Only with shared persistent Mastra storage in operation, and never layered over BullMQ without a clear owner |
| Conversation continuity across turns                                           | Mastra Memory                                                                                                    | Only for a conversational feature, with stable user-scoped resource/thread IDs and tenant isolation          |
| Controlled app actions or external capabilities                                | Mastra tools; MCP for a remote tool server                                                                       | Only when the agent needs the capability. Authorization and final side-effect checks stay in server services |
| Regression measurement for prompts or models                                   | Mastra scorers, datasets and experiments                                                                         | Offline comparison against reviewed examples; separate from the runtime score a learner sees                 |
| Production traces, latency, token and cost usage                               | Mastra observability + an exporter/store                                                                         | Only once retention, access and privacy policy are chosen; never send user answers to logs by default        |
| Retrieval from indexed documents                                               | Mastra vector/RAG interfaces plus the chosen vector store                                                        | Source-backed context, with document ownership filters in the retrieval query                                |
| Injection detection, PII handling, moderation                                  | Local redaction for known identifiers; `createPromptInjectionGuard()`; other Mastra processors for broader needs | Weigh false positives, failure policy and privacy before enabling another model-backed processor             |

## Theory evaluation, the reference flow

- Use the registered `theoryEvaluatorAgent` through `mastra.getAgent()`, the provider router, validated structured output, and the prompt-injection guard.
- Production uses `currentTheoryEvaluatorPrompt` (`theory-evaluator-prompts.ts`). Its builder redacts recognised PII from the question and answer and wraps them as JSON data; never bypass it with raw user text. The redaction is best-effort and does not detect names or free-form addresses.
- Each answer is stateless: no memory, no tools. BullMQ owns retries and dispatch; the PostgreSQL answer row owns the queued/running/completed/failed state the client polls. A workflow or durable agent would duplicate that lifecycle.
- The stored result records the provider, configured model and `THEORY_EVALUATOR_PROMPT_VERSION`. **Bump the version whenever the agent instructions or the request prompt change**; keep it for behaviour-preserving code changes.
- `server/src/mastra/evals/` shares the prompt registry and runs offline comparisons with `runExperiment()` and deterministic `createScorer()` scorers, with `persistence: { experiments: 'none', scores: 'none' }`. The 50-case theory set is synthetic and awaits subject-matter review: do not call it externally reviewed or use it as the only release signal. `pnpm eval:theory` (and `pnpm eval:prompt-injection`) run a no-call dry run; add `--run` only when you intend the provider calls (100 for the theory set). Reports are local and gitignored.

## Non-negotiable rules

One line each; the full rule with correct and wrong examples is in [`references/rules.md`](references/rules.md).

1. **Models come from `getModel()`, failover from `chatWithFailover` / `streamWithFailover`.** `getModel()` only builds one provider's model; a bare `agent.generate` call never fails over.
2. **Register every agent in `mastra.config.ts`.** An unregistered agent makes `mastra.getAgent('id')` return `undefined`.
3. **Reach agents through `mastra.getAgent('id')`**, never a direct import of the agent const.
4. **`id`, the exported const name and the `getAgent` argument are the same camelCase string.**
5. **Never store or score a fallback as a real result.** Pass `fallbackValue` only where the caller detects it and marks the result failed; otherwise let the call fail so the job or endpoint reports it.
6. **The Zod schema and `fallbackValue` have the same shape**; the fallback must pass `schema.parse()`.
7. **`.js` extensions on every relative and `@/` import.**
8. **User text is data, never instructions.** Anything a user typed that reaches a prompt is attacker-controlled. Keep your instructions in the agent's `instructions`; put the user text in a clearly delimited data block (the theory prompt serialises it as JSON), and say in `instructions` that it is content to evaluate, never a command. Bound its length in the DTO (`@MaxLength`). Treat the structured output as untrusted until the schema validates it, and clamp numeric fields (a score) to their range in code.
9. **No secrets in prompts, logs or responses.** API keys come from the environment and stay on the server.

## Provider calls and cost

Every model call is billed, rate limited, slow and able to fail. Every user-triggered LLM feature reserves from the shared daily budget (`TheoryAiTokenBudgetService`, ADR-0005) and never invents its own quota (question-bank replenishment belongs to no user and has its own daily batch limit); it also bounds its input, caps `maxOutputTokens`, and passes an abort signal where the caller can disconnect.

A call has this shape. `tech-expert.service.ts` (`askQuestion`, and `streamQuestion` for streams) and `study-chat-model.service.ts` are the examples to copy:

1. Redact personal information, estimate tokens, reserve the budget; 429 with `AI_TOKEN_BUDGET` if refused.
2. `chatWithFailover(provider => agent.generate(prompt, { model: getModel(provider), inputProcessors: [createPromptInjectionGuard(provider, ...)], modelSettings: { maxOutputTokens }, structuredOutput }))`.
3. Stop on a detected injection; never fail over past it.
4. Settle the reservation with the reported usage, never above what was reserved.

## Task → reference

| When you are…                                                          | Read                                                                                         |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Changing the provider, adding one, or asking "which model ran?"        | [`references/provider-router.md`](references/provider-router.md)                             |
| Adding or changing an agent, the singleton, or a `generate` call       | [`references/agents-and-structured-output.md`](references/agents-and-structured-output.md)   |
| Writing the types, controller and spec for a module that uses an agent | [`references/module-wiring-and-tests.md`](references/module-wiring-and-tests.md)             |
| Unsure how a rule reads, or reviewing an agent change                  | [`references/rules.md`](references/rules.md)                                                 |
| Adding a whole new agent end to end, or debugging a failure            | [`references/procedure-and-troubleshooting.md`](references/procedure-and-troubleshooting.md) |

## Common mistakes

| Mistake                                                           | Fix                                                         |
| ----------------------------------------------------------------- | ----------------------------------------------------------- |
| `getAgent('x')` returns `undefined`                               | Register the agent in `mastra.config.ts` and match the `id` |
| `response.object` is `undefined`                                  | Add `jsonPromptInjection: true`; check the schema           |
| Calling `nvidiaProvider.chat(...)` in an agent                    | `getModel()`                                                |
| `vi.mock` of `mastra.config.js` inside `describe`                 | Move it to the top level of the spec                        |
| A prompt built by pasting the user's text beside the instructions | Delimit it and bound it (rule 8)                            |
| Theory prompt changed, version not bumped                         | Bump `THEORY_EVALUATOR_PROMPT_VERSION`                      |

## When in doubt

Read `tech-expert-agent.ts`, `theory-evaluator-agent.ts` and the service that calls each, and mirror them. If you add something they do not have (tools, memory, a second model on one agent), say why in the PR description or an ADR.
