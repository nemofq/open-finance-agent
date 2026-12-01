"use client";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import type { McpToolInfo } from "@/lib/mcp/types";

export interface ToolAllowlistProps {
  tools: McpToolInfo[];
  /** Selected tool names. Empty means "no restriction" — every tool stays available. */
  value: string[];
  onChange: (next: string[]) => void;
  /**
   * A data connection's list: a tool that declares it changes something is never offered, so it is
   * shown unselectable and left out of the counts.
   */
  readsOnly?: boolean;
}

/** Checkbox list narrowing which of a server's tools the agent may call. */
export function ToolAllowlist({ tools, value, onChange, readsOnly = false }: ToolAllowlistProps) {
  const toggle = (name: string, checked: boolean) =>
    onChange(checked ? [...value, name] : value.filter((item) => item !== name));
  const withheld = (tool: McpToolInfo) => readsOnly && tool.writes === true;
  const offered = tools.filter((tool) => !withheld(tool));
  const selected = value.filter((name) => offered.some((tool) => tool.name === name));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {selected.length === 0
            ? `All ${offered.length} tools available to the agent.`
            : `${selected.length} of ${offered.length} tools allowed.`}
          {offered.length < tools.length
            ? ` ${tools.length - offered.length} that change data are never offered from a data connection.`
            : null}
        </p>
        <div className="flex gap-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => onChange(offered.map((tool) => tool.name))}
          >
            Select all
          </Button>
          <Button type="button" variant="ghost" size="xs" onClick={() => onChange([])}>
            Clear
          </Button>
        </div>
      </div>
      <ul className="max-h-64 space-y-1.5 overflow-y-auto rounded-lg border p-2.5">
        {tools.map((tool) => (
          <li key={tool.name}>
            <label className={withheld(tool) ? "flex items-start gap-2 opacity-60" : "flex cursor-pointer items-start gap-2"}>
              <Checkbox
                className="mt-0.5"
                checked={!withheld(tool) && value.includes(tool.name)}
                disabled={withheld(tool)}
                onCheckedChange={(checked) => toggle(tool.name, checked)}
              />
              <span className="min-w-0">
                <span className="block truncate font-mono text-xs">{tool.name}</span>
                {withheld(tool) ? (
                  <span className="block text-xs text-muted-foreground">Changes data, so never offered.</span>
                ) : null}
                {tool.description ? (
                  <span className="block text-xs text-muted-foreground">{tool.description}</span>
                ) : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
