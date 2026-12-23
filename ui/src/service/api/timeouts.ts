// Above the server's own limit (two provider attempts of 45 s), so the browser does not give
// up on work that is still running and will be charged.
export const MODEL_REQUEST_TIMEOUT_MS = 100_000;
export const UPLOAD_TIMEOUT_MS = 120_000;
