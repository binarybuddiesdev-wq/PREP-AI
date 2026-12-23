# Theory Module — API Specification

Base URL: `http://localhost:3000/api/v1/theory`

All endpoints require Bearer token authentication (Clerk).

---

## Role-Based Limits

|                                                     | Free (USER) | Premium / Admin |
| --------------------------------------------------- | ----------- | --------------- |
| **Daily practice sessions**                         | 3 per day   | Unlimited       |
| **Questions per session**                           | 10 max      | 30 max          |
| **AI-generated questions (Weak Areas / PDF Study)** | 10 max      | 30 max          |

### How Limits Are Enforced

- **Session start**: Redis atomically reserves a daily session slot. If the limit is reached, return 429 with code `DAILY_SESSION_LIMIT`. If Redis is unavailable, fail closed with 503.
- **Questions per session**: Frontend sends `totalQuestions` (role-based). Backend validates it doesn't exceed the user's limit.
- **Role is read from MongoDB User record** at request time via `ClerkAuthGuard`.

### Environment Variables

| Variable                                    | Default | Description                                                             |
| ------------------------------------------- | ------- | ----------------------------------------------------------------------- |
| `THEORY_DAILY_SESSIONS_FREE`                | 3       | Max daily sessions for free users                                       |
| `THEORY_DAILY_SESSIONS_PREMIUM`             | 999     | Max daily sessions for premium users                                    |
| `THEORY_QUESTIONS_PER_SESSION_FREE`         | 10      | Max questions per session for free users                                |
| `THEORY_QUESTIONS_PER_SESSION_PREMIUM`      | 30      | Max questions per session for premium users                             |
| `LOCAL_TEST_MODE_ENABLED`                   | false   | Enables the separate local-only test mode; development environment only |
| `LOCAL_TEST_MODE_MAX_QUESTIONS_PER_SESSION` | 100     | Configurable local question picker ceiling (10–500)                     |
| `LOCAL_TEST_MODE_DAILY_SESSIONS`            | 1000    | Daily practice sessions allowed in local test mode                      |
| `LOCAL_TEST_MODE_DAILY_SOLVED`              | 1000    | Daily coding submissions allowed in local test mode                     |
| `LOCAL_TEST_MODE_DAILY_REVIEWS`             | 1000    | Daily coding reviews allowed in local test mode                         |

The test mode flag is a separate server-validated request context, not an
account role. It does not grant admin API access. AI token and execution
capacity safeguards continue to apply. See
[`docs/routes/theory-api-spec.md`](../docs/routes/theory-api-spec.md) for the
response contract.

---

## 1. Start Practice Session

Create a new theory practice session.

**Method:** `POST`  
**Route:** `/theory/session/start`  
**Auth:** Bearer Token (any authenticated user)

### Request Body

| Field            | Type   | Required    | Description                                        |
| ---------------- | ------ | ----------- | -------------------------------------------------- |
| `topicId`        | string | conditional | Required for `topic` mode; max 64 characters.      |
| `mode`           | string | yes         | `"topic"` \| `"weak"`                              |
| `difficulty`     | string | yes         | `"Junior"` \| `"Mid"` \| `"Senior"`                |
| `totalQuestions` | number | yes         | Number of questions. Max: 10 (free), 30 (premium). |

```json
{
  "topicId": "507f1f77bcf86cd799439011",
  "mode": "topic",
  "difficulty": "Mid",
  "totalQuestions": 10
}
```

### Response (201 Created)

```json
{
  "success": true,
  "message": "Session started successfully",
  "data": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "userId": "user_2xKp9mNqR3",
    "topicId": "507f1f77bcf86cd799439011",
    "mode": "topic",
    "difficulty": "Mid",
    "totalQuestions": 10,
    "questionsAnswered": 0,
    "avgScore": 0,
    "status": "in_progress",
    "startedAt": "2026-07-25T10:30:00.000Z",
    "completedAt": null,
    "createdAt": "2026-07-25T10:30:00.000Z"
  }
}
```

### Errors

| Status | Message                                             |
| ------ | --------------------------------------------------- |
| 400    | Validation failed (missing required fields)         |
| 400    | Topic not found (when topicId provided but invalid) |
| 429    | `DAILY_SESSION_LIMIT` (free users: 3/day)           |
| 503    | Session quota service unavailable                   |

---

## 2. Get Questions for Session

Fetch questions from the question bank for the current session.

**Method:** `GET`  
**Route:** `/theory/session/:sessionId/questions`  
**Auth:** Bearer Token (session owner)

### Path Parameters

| Param       | Type   | Description      |
| ----------- | ------ | ---------------- |
| `sessionId` | string | TheorySession ID |

### Query Parameters

| Param   | Type   | Required | Description                                |
| ------- | ------ | -------- | ------------------------------------------ |
| `limit` | number | no       | Number of questions to fetch (default: 10) |

### Response (200 OK)

```json
{
  "success": true,
  "message": "Questions fetched successfully",
  "data": [
    {
      "id": "507f1f77bcf86cd799439022",
      "question": "What is the difference between useEffect and useLayoutEffect?",
      "topicId": "507f1f77bcf86cd799439011",
      "difficulty": "Mid"
    }
  ]
}
```

### Errors

| Status | Message                                      |
| ------ | -------------------------------------------- |
| 404    | Session not found or not available to caller |

---

## 3. Submit Answer

Persist a user's answer and queue AI evaluation. The response returns immediately with an answer ID; poll the answer resource for evaluation state and result.

**Method:** `POST`  
**Route:** `/theory/session/:sessionId/answer`  
**Auth:** Bearer Token (session owner)

**Success:** `202 Accepted`

**Required header:** `Idempotency-Key` (1–128 visible ASCII characters). Reuse the same key when retrying a request whose response was lost. The key is unique within the session; an identical replay returns the original answer without consuming another question slot. Reusing it with a different request body returns `409 Conflict`.

### Path Parameters

| Param       | Type   | Description      |
| ----------- | ------ | ---------------- |
| `sessionId` | string | TheorySession ID |

### Request Body

| Field          | Type   | Required | Description                                             |
| -------------- | ------ | -------- | ------------------------------------------------------- |
| `questionId`   | string | yes      | A question this session served; max 64 characters.      |
| `questionText` | string | no       | Ignored: the server stores its own copy of the question |
| `userAnswer`   | string | yes      | User's text answer; max 8,000 characters                |
| `timeTaken`    | number | no       | Time taken in seconds                                   |

```json
{
  "questionId": "507f1f77bcf86cd799439022",
  "questionText": "What is the difference between useEffect and useLayoutEffect?",
  "userAnswer": "useEffect runs after the browser paints the screen, while useLayoutEffect runs synchronously before the browser repaints...",
  "timeTaken": 120
}
```

A question outside the session is a 400. A second answer to a question whose
evaluation has not failed is a 409.

### Response (202 Accepted)

```json
{
  "success": true,
  "message": "Answer evaluation queued successfully",
  "data": {
    "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    "sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "questionId": "507f1f77bcf86cd799439022",
    "questionText": "What is the difference between useEffect and useLayoutEffect?",
    "userAnswer": "useEffect runs after the browser paints the screen, while useLayoutEffect runs synchronously before the browser repaints...",
    "aiScore": null,
    "aiFeedback": null,
    "feedbackDetails": null,
    "evaluationProvider": null,
    "evaluationModel": null,
    "evaluationPromptVersion": null,
    "status": "queued",
    "failureMessage": null,
    "startedAt": null,
    "completedAt": null,
    "timeTaken": 120,
    "createdAt": "2026-07-25T10:32:00.000Z",
    "updatedAt": "2026-07-25T10:32:00.000Z"
  }
}
```

### Errors

| Status | Message                                                 |
| ------ | ------------------------------------------------------- |
| 400    | Validation failed or Idempotency-Key is missing/invalid |
| 409    | The key was already used for a different request        |
| 404    | Session not found or not available to caller            |
| 409    | Session already completed or question limit reached     |
| 503    | Theory PostgreSQL database unavailable                  |

Queue/Redis unavailability does not discard the accepted answer. The row remains `queued` in PostgreSQL and the worker redispatches it after recovery.

---

## 4. Get Answer Evaluation

Fetch the persisted answer and evaluation lifecycle. Poll while `status` is `queued` or `running`; stop on `completed` or `failed`.

**Method:** `GET`
**Route:** `/theory/session/:sessionId/answers/:answerId`
**Auth:** Bearer Token (session owner)
**Success:** `200 OK`

```json
{
  "success": true,
  "message": "Answer evaluation fetched successfully",
  "data": {
    "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
    "sessionId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "questionId": "507f1f77bcf86cd799439022",
    "questionText": "What is the difference between useEffect and useLayoutEffect?",
    "userAnswer": "useEffect runs after the browser paints...",
    "aiScore": 8.5,
    "aiFeedback": "Good answer. Consider adding examples.",
    "feedbackDetails": {
      "strengths": ["Correct timing difference"],
      "gaps": ["No example of when to prefer useLayoutEffect"],
      "missingConcepts": ["layout thrashing"]
    },
    "evaluationProvider": "nvidia",
    "evaluationModel": "meta/llama-3.1-8b-instruct",
    "evaluationPromptVersion": "theory-evaluator-v4",
    "status": "completed",
    "failureMessage": null,
    "timeTaken": 120,
    "createdAt": "2026-07-25T10:32:00.000Z",
    "startedAt": "2026-07-25T10:32:01.000Z",
    "completedAt": "2026-07-25T10:32:04.000Z",
    "updatedAt": "2026-07-25T10:32:04.000Z"
  }
}
```

The answer endpoint also returns `status`, nullable score/feedback/provenance, and timestamps. The provider, configured model, and evaluator prompt version identify which evaluation produced a successful result; legacy and unfinished answers return null provenance. A terminal `failed` evaluation has no fabricated score and explains that no score was assigned. Only completed scores contribute to the session average; failed answers remain part of the session's submitted question count.

### Errors

| Status | Message                                |
| ------ | -------------------------------------- |
| 404    | Session or answer not found for caller |
| 503    | Theory PostgreSQL database unavailable |

---

## 5. Complete Session

Mark session as completed and compute final average score.

**Method:** `POST`  
**Route:** `/theory/session/:sessionId/complete`  
**Auth:** Bearer Token (session owner)

### Path Parameters

| Param       | Type   | Description      |
| ----------- | ------ | ---------------- |
| `sessionId` | string | TheorySession ID |

### Response (200 OK)

```json
{
  "success": true,
  "message": "Session completed successfully",
  "data": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "userId": "user_2xKp9mNqR3",
    "topicId": "507f1f77bcf86cd799439011",
    "mode": "topic",
    "difficulty": "Mid",
    "totalQuestions": 10,
    "questionsAnswered": 10,
    "avgScore": 7.8,
    "status": "completed",
    "startedAt": "2026-07-25T10:30:00.000Z",
    "completedAt": "2026-07-25T10:50:00.000Z",
    "createdAt": "2026-07-25T10:30:00.000Z"
  }
}
```

### Errors

| Status | Message                                                         |
| ------ | --------------------------------------------------------------- |
| 404    | Session not found or not available to caller                    |
| 409    | Session already completed or an answer is still being evaluated |

---

## 6. Get Session Detail

Get a single session with all its answers.

**Method:** `GET`  
**Route:** `/theory/session/:sessionId`  
**Auth:** Bearer Token (session owner)

### Path Parameters

| Param       | Type   | Description      |
| ----------- | ------ | ---------------- |
| `sessionId` | string | TheorySession ID |

### Response (200 OK)

```json
{
  "success": true,
  "message": "Session fetched successfully",
  "data": {
    "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
    "userId": "user_2xKp9mNqR3",
    "topicId": "507f1f77bcf86cd799439011",
    "mode": "topic",
    "difficulty": "Mid",
    "totalQuestions": 10,
    "questionsAnswered": 10,
    "avgScore": 7.8,
    "status": "completed",
    "startedAt": "2026-07-25T10:30:00.000Z",
    "completedAt": "2026-07-25T10:50:00.000Z",
    "createdAt": "2026-07-25T10:30:00.000Z",
    "answers": [
      {
        "id": "b2c3d4e5-f6a7-8901-bcde-f12345678901",
        "questionId": "507f1f77bcf86cd799439022",
        "questionText": "What is the difference between useEffect and useLayoutEffect?",
        "userAnswer": "useEffect runs after the browser paints...",
        "aiScore": 8.5,
        "aiFeedback": "Good answer. Consider adding examples.",
        "timeTaken": 120,
        "createdAt": "2026-07-25T10:32:00.000Z"
      }
    ]
  }
}
```

### Errors

| Status | Message                                      |
| ------ | -------------------------------------------- |
| 404    | Session not found or not available to caller |

---

## 7. Get Session History

Get all past sessions for the current user.

**Method:** `GET`  
**Route:** `/theory/sessions`  
**Auth:** Bearer Token (any authenticated user)

### Query Parameters

| Param   | Type   | Required | Description                  |
| ------- | ------ | -------- | ---------------------------- |
| `page`  | number | no       | Page number (default: 1)     |
| `limit` | number | no       | Items per page (default: 20) |

### Response (200 OK)

```json
{
  "success": true,
  "message": "Sessions fetched successfully",
  "data": {
    "sessions": [
      {
        "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
        "topicId": "507f1f77bcf86cd799439011",
        "mode": "topic",
        "difficulty": "Mid",
        "totalQuestions": 10,
        "questionsAnswered": 10,
        "avgScore": 7.8,
        "status": "completed",
        "startedAt": "2026-07-25T10:30:00.000Z",
        "completedAt": "2026-07-25T10:50:00.000Z",
        "createdAt": "2026-07-25T10:30:00.000Z"
      }
    ],
    "total": 24,
    "page": 1,
    "limit": 20
  }
}
```

### Errors

| Status | Message                   |
| ------ | ------------------------- |
| 400    | Invalid pagination params |

---

## 8. Get Weak Areas

Get topics where the user scores below 70%.

**Method:** `GET`  
**Route:** `/theory/weak-areas`  
**Auth:** Bearer Token (any authenticated user)

### Response (200 OK)

```json
{
  "success": true,
  "message": "Weak areas fetched successfully",
  "data": [
    {
      "topicId": "507f1f77bcf86cd799439033",
      "topicName": "MongoDB",
      "avgScore": 4.5,
      "sessionsCount": 5,
      "lastPracticed": "2026-07-24T15:00:00.000Z"
    },
    {
      "topicId": "507f1f77bcf86cd799439044",
      "topicName": "System Design",
      "avgScore": 6.2,
      "sessionsCount": 3,
      "lastPracticed": "2026-07-23T10:00:00.000Z"
    }
  ]
}
```

---

## 9. Get Score Trend

Get the user's last N session scores for the dashboard chart.

**Method:** `GET`  
**Route:** `/theory/score-trend`  
**Auth:** Bearer Token (any authenticated user)

### Query Parameters

| Param   | Type   | Required | Description                     |
| ------- | ------ | -------- | ------------------------------- |
| `limit` | number | no       | Number of sessions (default: 7) |

### Response (200 OK)

```json
{
  "success": true,
  "message": "Score trend fetched successfully",
  "data": [
    { "date": "2026-07-18", "avgScore": 5.5 },
    { "date": "2026-07-19", "avgScore": 6.9 },
    { "date": "2026-07-20", "avgScore": 7.3 },
    { "date": "2026-07-21", "avgScore": 9.1 },
    { "date": "2026-07-22", "avgScore": 4.8 },
    { "date": "2026-07-23", "avgScore": 6.2 },
    { "date": "2026-07-24", "avgScore": 8.5 }
  ]
}
```

---

## Summary

| #   | Method | Route                                          | Description                     |
| --- | ------ | ---------------------------------------------- | ------------------------------- |
| 1   | `POST` | `/theory/session/start`                        | Start a new practice session    |
| 2   | `GET`  | `/theory/session/:sessionId/questions`         | Get questions for session       |
| 3   | `POST` | `/theory/session/:sessionId/answer`            | Queue answer evaluation         |
| 4   | `GET`  | `/theory/session/:sessionId/answers/:answerId` | Get answer evaluation status    |
| 5   | `POST` | `/theory/session/:sessionId/complete`          | Complete session                |
| 6   | `GET`  | `/theory/session/:sessionId`                   | Get session detail with answers |
| 7   | `GET`  | `/theory/sessions`                             | Get session history (paginated) |
| 8   | `GET`  | `/theory/weak-areas`                           | Get topics below 70% score      |
| 9   | `GET`  | `/theory/score-trend`                          | Get score trend for chart       |
