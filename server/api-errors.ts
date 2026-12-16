export class MissingConfigurationError extends Error {
  constructor(readonly variables: string[]) {
    super(`Missing required environment variable(s): ${variables.join(', ')}`);
    this.name = 'MissingConfigurationError';
  }
}

export class SupabaseCallError extends Error {
  constructor(
    readonly operation: string,
    readonly code: string,
    readonly supabaseMessage: string,
  ) {
    super(supabaseMessage);
    this.name = 'SupabaseCallError';
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function redactSecrets(message: string, secrets: readonly (string | undefined)[]): string {
  return secrets.reduce<string>(
    (safeMessage, secret) => secret ? safeMessage.split(secret).join('[redacted]') : safeMessage,
    message,
  );
}
