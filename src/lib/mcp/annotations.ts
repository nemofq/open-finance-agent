/**
 * What an MCP tool says about itself through its annotations. Browser-safe: the settings page
 * reads it too, to show which tools a data connection never offers.
 */

/** The MCP tool annotations this layer reads; a server may send none. */
export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
}

/**
 * Whether a tool says it changes something: not read-only, or destructive. A tool that sends no
 * annotations says nothing either way. MCP's defaults would count it as a write, but most data
 * servers never annotate, so only a declared write is held back.
 */
export function declaresWrite(tool: { annotations?: ToolAnnotations }): boolean {
  return tool.annotations?.readOnlyHint === false || tool.annotations?.destructiveHint === true;
}
