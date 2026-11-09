/** The current time as an ISO-8601 string. Injected so tests can pin time if they need to. */
export interface Clock {
  now(): string;
}

export const systemClock: Clock = { now: () => new Date().toISOString() };
