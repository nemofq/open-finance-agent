"use client";

import { useJson } from "@/components/shared/use-json";
import { CheckboxGroup, StatusLine } from "@/components/shared/field-row";
import type { AccountChoice } from "@/lib/providers/robinhood/accounts";

export function RobinhoodAccountPicker({ value, onChange }: {
  value: string[];
  onChange: (value: string[]) => void;
}) {
  const { data, error, loading } = useJson<{ signedIn: boolean; accounts: AccountChoice[] }>(
    "/api/settings/robinhood/accounts",
  );
  if (error) return <StatusLine ok={false}>{error}</StatusLine>;
  if (loading) return <p className="text-sm text-muted-foreground">Loading Robinhood accounts…</p>;
  if (!data?.signedIn) return null;
  if (!data.accounts.length) return <p className="text-sm text-muted-foreground">Robinhood did not list any accounts.</p>;

  return (
    <CheckboxGroup
      legend="Accounts the agent can read"
      options={data.accounts.map(({ value, lastFour, type }) => ({ value, label: `${type} · ••••${lastFour}` }))}
      value={value}
      help="Choose the accounts available to this app. Robinhood’s sign-in permissions still cover all accounts."
      onChange={onChange}
    />
  );
}
