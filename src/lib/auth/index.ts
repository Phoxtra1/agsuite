import { supabase, checkSupabaseAuthService } from "@/integrations/supabase/client";

export type AuthResult<T> = { data: T } | { error: string };

export async function getSession() {
  const { data: { session } } = await supabase.auth.getSession();
  return session;
}

export async function getUser() {
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function register(email: string, password: string, name?: string) {
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { name } },
  });
  if (error) throw error;
  return data;
}

export async function login(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

type AuthErrorDetails = {
  message: string;
  code: string;
  name: string;
  status: number | undefined;
};

function getAuthErrorDetails(err: unknown): AuthErrorDetails {
  const value = err && typeof err === "object" ? err as Record<string, unknown> : {};
  const message = typeof value.message === "string"
    ? value.message
    : typeof err === "string" ? err : "";
  return {
    message,
    code: typeof value.code === "string" ? value.code.toLowerCase() : "",
    name: typeof value.name === "string" ? value.name.toLowerCase() : "",
    status: typeof value.status === "number" ? value.status : undefined,
  };
}

export type AuthErrorCategory =
  | "invalid-credentials"
  | "email-not-confirmed"
  | "weak-password"
  | "rate-limited"
  | "server-unavailable"
  | "network"
  | "other";

/**
 * Prefer Supabase's structured error code/name/status over browser-specific
 * message text. This keeps an incorrect password separate from fetch failures.
 */
export function classifyAuthError(err: unknown): AuthErrorCategory {
  const { message, code, name, status } = getAuthErrorDetails(err);
  const lower = message.toLowerCase();

  if (
    code === "weak_password" ||
    lower.includes("known to be weak") ||
    lower.includes("easy to guess")
  ) return "weak-password";

  if (
    status === 429 ||
    code.includes("rate_limit") ||
    code.includes("too_many_requests") ||
    lower.includes("too many requests") ||
    lower.includes("rate limit")
  ) return "rate-limited";

  if (status !== undefined && status >= 500) return "server-unavailable";

  if (
    code === "invalid_credentials" ||
    code === "user_not_found" ||
    lower.includes("invalid login credentials") ||
    lower.includes("invalid email or password") ||
    lower.includes("invalid credentials") ||
    lower.includes("invalid password")
  ) return "invalid-credentials";

  if (
    code === "email_not_confirmed" ||
    lower.includes("email not confirmed") ||
    lower.includes("unverified")
  ) return "email-not-confirmed";

  if (
    status === 0 ||
    name === "authretryablefetcherror" ||
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network error") ||
    lower.includes("load failed") ||
    lower.includes("connection refused") ||
    lower.includes("fetch failed")
  ) return "network";

  return "other";
}

export function isAlreadyRegisteredError(err: unknown): boolean {
  const { message, code, status } = getAuthErrorDetails(err);
  const msg = message.toLowerCase();
  return (
    status === 409 ||
    code === "user_already_exists" ||
    msg.includes("already registered") ||
    msg.includes("user already registered") ||
    msg.includes("already exists") ||
    msg.includes("user_already_exists") ||
    msg.includes("409")
  );
}

export function formatAuthError(err: unknown): string {
  const { message, status } = getAuthErrorDetails(err);

  if (isAlreadyRegisteredError(err)) {
    return "This email is already registered. Please switch to Sign In.";
  }

  switch (classifyAuthError(err)) {
    case "weak-password":
      return "This password is too common or has appeared in a data breach. Choose a different, unique password, preferably a long passphrase. Do not reuse your System Manager Code.";
    case "invalid-credentials":
      // Supabase intentionally uses one response for unknown email and wrong password.
      return "Incorrect email or password. Check your details and try again.";
    case "email-not-confirmed":
      return "Please confirm your email address before signing in.";
    case "rate-limited":
      return "Too many sign-in attempts. Please wait a few minutes before trying again.";
    case "server-unavailable":
      return `The Amineva authentication service returned a server error${status ? ` (HTTP ${status})` : ""}. Please try again shortly.`;
    case "network":
      return "The sign-in request did not receive a response. Check your internet connection and try again. If your internet is working, the authentication service may be temporarily unavailable.";
    default:
      return message || "An unexpected error occurred. Please try again.";
  }
}

/**
 * Adds a live Auth health check only for fetch-level failures. Browser fetch
 * errors do not reveal whether the user's network or the remote service failed.
 */
export async function getAuthFailureMessage(err: unknown): Promise<string> {
  if (classifyAuthError(err) !== "network") return formatAuthError(err);

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "Your device appears to be offline. Check your internet connection, then try signing in again.";
  }

  const reachability = await checkSupabaseAuthService();

  if (reachability === "server-error") {
    return "The Amineva authentication service is responding with a server error. The backend is temporarily unavailable; please try again shortly.";
  }

  if (reachability === "unreachable") {
    return "Your device reports an active network connection, but AG Suite cannot reach the Amineva authentication service. The Auth service may be temporarily unavailable, or your network may be blocking its connection. Check whether other websites load; if they do, report this as an authentication-service connection issue.";
  }

  return "The Amineva authentication service is responding, but the sign-in request was interrupted before it received a response. Your connection may have dropped briefly, or your browser/network may have blocked that request. Check your connection and try again.";
}
