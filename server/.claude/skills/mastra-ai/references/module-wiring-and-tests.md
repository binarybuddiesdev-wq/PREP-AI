# Types, controllers and tests for Mastra-powered modules

Reference for the `mastra-ai` skill. The `*.types.ts` pattern, the controller pattern, and the spec pattern for a module that calls an agent.

## The types and schemas pattern

Each module that uses Mastra defines its types in a
`<name>.types.ts` file co-located with the service/controller:

```ts
// tech-expert.types.ts
import { z } from 'zod';

// Zod schemas for validation + structured output
export const techExpertRequestSchema = z.object({
  question: z.string().min(1),
});

export const techAnswerSchema = z.object({
  topic: z.string(),
  summary: z.string(),
  keyPoints: z.array(z.string()),
  examples: z.array(z.string()),
  relatedTopics: z.array(z.string()),
});

export type TechAnswer = z.infer<typeof techAnswerSchema>;

// NestJS DTOs with class-validator + swagger decorators
export class TechExpertRequestDto implements ITechExpertRequest { ... }
export class TechExpertResponseDto implements ITechExpertResponse { ... }

// Interface shapes for service return values
export interface ITechExpertRequest { question: string; }
export interface ITechExpertResponse { data: ...; error: string | null; meta: Record<string, unknown>; }
```

The pattern:

1. **Zod schemas** for request validation and structured output
2. **`z.infer<typeof schema>`** for TypeScript types derived from Zod
3. **class-validator DTOs** with `@ApiProperty` decorators for Swagger
4. **Interfaces** for the service return value shape

The controller uses `ZodValidationPipe(techExpertRequestSchema)`
for request validation, and the service uses the Zod schema as
the `structuredOutput.schema`.

## The controller pattern for Mastra-powered endpoints

```ts
@Controller('tech-expert')
export class TechExpertController {
  constructor(private readonly techExpertService: TechExpertService) {}

  @Post()
  @HttpCode(200)
  public async ask(
    @CurrentUser('id') userId: string,
    @Body(new ZodValidationPipe(techExpertRequestSchema)) body: TechExpertRequestDto
  ): Promise<ITechExpertResponse> {
    return this.techExpertService.askQuestion(userId, body);
  }
}
```

- The Zod pipe goes on the parameter. A method-level pipe also runs on
  `@CurrentUser('id')` and rejects every signed-in request; ESLint bans it.
- Routes are closed by the global guard. The user id is what the budget is
  reserved against.
- Cover the route over HTTP (`tech-expert.http.spec.ts`): a signed-in success
  and a malformed body. Calling the method directly runs no pipe or guard.

## The testing pattern for Mastra-powered services

Mock `mastra.config.js` with `vi.mock` at the top level, and give the service
fakes for metrics, Redis and the token budget. `tech-expert.service.spec.ts` is
the example to copy: it covers the 429 before any model call, the output cap,
settlement never above the reservation, and a 503 that does not repeat the
provider's message.
