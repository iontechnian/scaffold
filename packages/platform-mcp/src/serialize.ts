/** Drop nulls to keep responses compact; agents treat a missing field as empty. */
export function serialize(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (v === null ? undefined : v));
}
