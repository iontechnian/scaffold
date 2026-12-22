/** A failed request: the server's error code, message and recovery hint (a ScaffoldError's), or the CLI's own. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly hint?: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
