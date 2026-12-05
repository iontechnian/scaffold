import { ApiError, AuthRequired } from "./api";

/**
 * What a dialog shows for a failed request (SCAFF-13): null for an expired or missing session, after
 * calling `onAuthRequired` so the app asks for sign-in; otherwise the server's message with its hint.
 * Without `onAuthRequired` an expired session is shown like any other failure.
 */
export function failureMessage(e: unknown, onAuthRequired?: () => void): string | null {
  if (e instanceof AuthRequired && onAuthRequired) {
    onAuthRequired();
    return null;
  }
  if (e instanceof ApiError && e.hint) return `${e.message} ${e.hint}`;
  return String((e as Error)?.message ?? e);
}
