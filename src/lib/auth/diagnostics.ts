/** Empty permitted reads are successful requests, not proof of private-data access. */
export function probeSucceeded(result: { data: unknown; error: unknown }): boolean {
  return result.error == null && Array.isArray(result.data);
}