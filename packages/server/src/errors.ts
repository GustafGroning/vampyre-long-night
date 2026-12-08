import type { ApiErrorCode } from './api.js';

/** Fel som når klienten som `{ error: { code, message } }` med HTTP-status. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
  ) {
    super(message);
  }
}
