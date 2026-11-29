import { jsonError } from "./http";

export function handle(action: () => Promise<Response>): Promise<Response> {
  return action().catch((error: unknown) => jsonError(error));
}

export function publicUser(user: { id: string; email: string; displayName: string }) {
  return { id: user.id, email: user.email, displayName: user.displayName };
}
