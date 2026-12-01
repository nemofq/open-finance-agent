"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { deleteJson, postJson } from "@/components/shared/http-client";
import { useJson } from "@/components/shared/use-json";
import { PendingButton } from "@/components/shared/pending-button";
import { errorMessage } from "@/lib/utils";

type SignInStatus = { signedIn: boolean };
type SignInStart = { status: "signed-in" } | { status: "redirect"; authorizationUrl: string };

export interface SignInControlProps {
  /** The sign-in route of a module or an MCP server: GET status, POST start, DELETE sign out. */
  url: string;
  /** What the person signs in to, for the messages. */
  name: string;
  /**
   * Show the control only once it matters: the server asked for a sign-in, or one is on file. An
   * MCP server added with a key in its headers never shows it.
   */
  onlyWhenNeeded?: boolean;
  /** The server just answered that it needs a sign-in. */
  needed?: boolean;
  /** Called after a sign-in or sign-out changes what the connection can do. */
  onChange?: () => void;
}

/**
 * Sign in to a server that uses OAuth. The browser goes to the provider's own sign-in page and
 * comes back to this settings page, which `useSignInOutcome` tells the person about.
 */
export function SignInControl({ url, name, onlyWhenNeeded = false, needed = false, onChange }: SignInControlProps) {
  // Read again when the server newly asks for a sign-in: a stored one may have just stopped working.
  const status = useJson<SignInStatus>(url, { refreshKey: needed });
  const [pending, setPending] = useState(false);
  const signedIn = status.data?.signedIn ?? (status.error ? false : null);
  const refresh = () => status.reload();

  const signIn = async () => {
    setPending(true);
    try {
      const result = await postJson<SignInStart>(url, { returnTo: window.location.pathname });
      if (result.status === "redirect") {
        window.location.assign(result.authorizationUrl);
        return;
      }
      toast.success(`Signed in to ${name}`);
      await refresh();
      onChange?.();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setPending(false);
  };

  const signOut = async () => {
    setPending(true);
    try {
      await deleteJson(url);
      toast.success(`Signed out of ${name}`);
      await refresh();
      onChange?.();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setPending(false);
  };

  if (signedIn === null) return null;
  if (onlyWhenNeeded && !signedIn && !needed) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2.5">
      <div className="flex min-w-0 items-center gap-2 text-sm">
        {signedIn ? <Badge variant="secondary">Signed in</Badge> : <Badge variant="outline">Not signed in</Badge>}
        <span className="text-xs text-muted-foreground">
          {signedIn ? `Tokens for ${name} are kept on this machine.` : `Sign in on ${name}'s own page; no password passes through this app.`}
        </span>
      </div>
      {signedIn ? (
        <PendingButton type="button" variant="ghost" size="sm" onClick={signOut} pending={pending}>
          Sign out
        </PendingButton>
      ) : (
        <PendingButton type="button" size="sm" onClick={signIn} pending={pending}>
          Sign in
        </PendingButton>
      )}
    </div>
  );
}

/**
 * The outcome a provider's callback sent the browser back with (`?signIn=ok&name=…` or
 * `?signIn=error&message=…`), shown once and then dropped from the address bar.
 */
export function useSignInOutcome(): void {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("signIn");
    if (!outcome) return;
    if (outcome === "ok") toast.success(`Signed in to ${params.get("name") ?? "the server"}`);
    else toast.error(params.get("message") ?? "Sign-in failed");
    for (const key of ["signIn", "name", "message"]) params.delete(key);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, []);
}
