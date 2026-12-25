'use client';

import { MCP_DEMO_COMMAND } from './snippets';
import { CodeBlock } from './ui';

/** The one command that connects Claude Code to the public demo. */
export function McpDemoCommand() {
  return <CodeBlock code={MCP_DEMO_COMMAND} label="terminal" />;
}
