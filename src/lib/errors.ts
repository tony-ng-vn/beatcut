// Pure, so workers can import it too.
export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
