// Existing demo Cards use readable IDs. Only the mock transport maps those
// aliases to UUIDs so its HTTP payloads still follow the production contract.
const aliases = new Map<string, string>()
export function mockDueDateId(id: string): string {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return id
  let mapped = aliases.get(id)
  if (!mapped) { mapped = crypto.randomUUID(); aliases.set(id, mapped) }
  return mapped
}
