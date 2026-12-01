"use client";

import { CheckboxGroup, FieldHelp, StatusLine } from "@/components/shared/field-row";
import { useJson } from "@/components/shared/use-json";
import type { ModuleOptions, SettingsField } from "@/lib/tools/contracts";

export interface ModuleOptionsFieldProps {
  moduleId: string;
  field: SettingsField;
  value: string[];
  onChange: (next: string[]) => void;
  /** Changes when the module's sign-in does, so the options are listed again. */
  refreshKey?: unknown;
}

/**
 * A `multiselect` whose options the module lists at runtime (`optionsFromModule`), such as the
 * accounts a signed-in server reports. A saved choice the module no longer lists is said so,
 * rather than kept silently: it no longer grants anything.
 */
export function ModuleOptionsField({ moduleId, field, value, onChange, refreshKey }: ModuleOptionsFieldProps) {
  const url = `/api/settings/modules/${encodeURIComponent(moduleId)}/options/${encodeURIComponent(field.key)}`;
  const { data, error, loading } = useJson<ModuleOptions>(url, { refreshKey });

  if (error) return <StatusLine ok={false}>{`${field.label}: ${error}`}</StatusLine>;
  if (loading && !data) return <p className="text-sm text-muted-foreground">Loading {field.label.toLowerCase()}…</p>;
  if (!data || data.options.length === 0) {
    return (
      <div className="space-y-1.5">
        <p className="text-sm font-medium">{field.label}</p>
        <p className="text-sm text-muted-foreground">{data?.message ?? "Nothing to choose yet."}</p>
      </div>
    );
  }

  const listed = new Set(data.options.map((option) => option.value));
  const stale = value.filter((choice) => !listed.has(choice)).length;
  return (
    <div className="space-y-1.5">
      <CheckboxGroup
        legend={field.label}
        options={data.options}
        value={value.filter((choice) => listed.has(choice))}
        help={field.help}
        helpUrl={field.helpUrl}
        onChange={onChange}
      />
      {stale > 0 ? (
        <FieldHelp help={`${stale} earlier choice${stale === 1 ? " is" : "s are"} no longer listed and grant${stale === 1 ? "s" : ""} nothing; tick the ones you want again and save.`} />
      ) : null}
      {data.message ? <FieldHelp help={data.message} /> : null}
    </div>
  );
}
