'use client';

import { Bot, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useProject } from '@/components/project-context';
import { MCP_DEMO_COMMAND, mcpCommand } from '@/components/snippets';
import { Button, Card, CardHeader, CodeBlock, ErrorState, Field, Input, Notice, Skeleton } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ago } from '@/lib/format';
import type { McpToken, RevealedSecret } from '@/lib/types';
import { useApi } from '@/lib/use-api';

/** What happens after the command, for the demo and for real projects. */
function NextSteps({ demo = false }: { demo?: boolean }) {
  return (
    <p className="text-xs leading-relaxed text-ink-3">
      Run it in {demo ? 'any' : 'your project’s'} folder, start Claude Code and ask <span className="text-ink-2">“What broke in production?”</span> If PulseBoard was asleep, the first connection can fail: open <code className="text-ink-2">/mcp</code> in Claude Code and reconnect.
    </p>
  );
}

function Tokens() {
  const { project } = useProject();
  const path = `/projects/${project.id}/mcp-tokens`;
  const { data, error, reload } = useApi<McpToken[]>(path);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ id: string; value: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const run = async (key: string, action: () => Promise<void>): Promise<void> => {
    setBusy(key);
    setFailure(null);
    try {
      await action();
      await reload();
    } catch (e) {
      setFailure(e instanceof ApiError ? e.message : 'The action failed.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void run('create', async () => {
            const result = await api<{ token: McpToken; secret: RevealedSecret }>(path, { method: 'POST', body: { name: name.trim() } });
            setCreated({ id: result.token.id, value: result.secret.value });
            setName('');
          });
        }}
      >
        <div className="flex-1">
          <Field label="Token name" htmlFor="mcp-name">
            <Input id="mcp-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="My laptop" maxLength={60} />
          </Field>
        </div>
        <Button type="submit" variant="primary" loading={busy === 'create'} className="h-10">
          {busy !== 'create' && <Plus className="h-4 w-4" aria-hidden />} Create token
        </Button>
      </form>
      {created && (
        <Notice tone="ok" className="space-y-3">
          <p className="font-medium text-ink">Copy this command now. The token in it will not be shown again.</p>
          <CodeBlock code={mcpCommand(created.value)} label="terminal" />
          <NextSteps />
        </Notice>
      )}
      {failure && <Notice tone="bad">{failure}</Notice>}
      {error && !data ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="h-10" />
      ) : (
        data.length > 0 && (
          <ul aria-label="MCP tokens" className="divide-y divide-line rounded-lg border border-line">
            {data.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm text-ink [overflow-wrap:anywhere]">{t.name}</p>
                  <p className="text-xs text-ink-3">
                    <span className="font-mono">{t.tokenPrefix}…</span> · created {ago(t.createdAt)} · {t.lastUsedAt ? `last used ${ago(t.lastUsedAt)}` : 'not used yet'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Revoke ${t.name}`}
                  loading={busy === t.id}
                  onClick={() => {
                    if (!window.confirm(`Revoke "${t.name}"? It stops working immediately.`)) return;
                    void run(t.id, async () => {
                      await api(`${path}/${t.id}`, { method: 'DELETE' });
                      if (created?.id === t.id) setCreated(null);
                    });
                  }}
                >
                  {busy !== t.id && <Trash2 className="h-3.5 w-3.5 text-bad" aria-hidden />} Revoke
                </Button>
              </li>
            ))}
          </ul>
        )
      )}
    </>
  );
}

/** Settings section that connects Claude Code (or another MCP client) to this project. */
export function McpSection({ demo }: { demo: boolean }) {
  return (
    <Card>
      <div id="claude-code" className="scroll-mt-24">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Bot className="h-4 w-4 text-ink-3" aria-hidden />
              Ask from Claude Code
            </span>
          }
          description={
            demo
              ? 'Try it with this sample shop. No account or token needed: it is read-only and makes no AI calls on our side.'
              : 'A token lets Claude Code read this project’s incidents, errors and commits over MCP. It is read-only, works for this project alone, and stops when you revoke it.'
          }
        />
      </div>
      <div className="space-y-4 p-5">
        {demo ? (
          <>
            <CodeBlock code={MCP_DEMO_COMMAND} label="terminal" />
            <NextSteps demo />
          </>
        ) : (
          <Tokens />
        )}
      </div>
    </Card>
  );
}
