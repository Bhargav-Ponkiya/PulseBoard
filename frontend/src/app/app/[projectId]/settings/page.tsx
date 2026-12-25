'use client';

import { Bell, Github, KeyRound, Plus, Send, SlidersHorizontal, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { PageHeader } from '@/components/app-shell';
import { McpSection } from '@/components/mcp-section';
import { useProject } from '@/components/project-context';
import { commitsSnippet, curlSnippet, nodeSnippet } from '@/components/snippets';
import { Button, Card, CardHeader, CodeBlock, CopyButton, EmptyState, ErrorState, Field, Input, Notice, Skeleton } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { ago, cn } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Channel, ChannelType, RevealedSecret } from '@/lib/types';
import { useApi } from '@/lib/use-api';

function errorText(e: unknown, fallback: string): string {
  return e instanceof ApiError ? e.message : fallback;
}

function SectionCard({ icon, title, description, children }: { icon: ReactNode; title: string; description: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader
        title={
          <span className="inline-flex items-center gap-2">
            <span className="text-ink-3">{icon}</span>
            {title}
          </span>
        }
        description={description}
      />
      <div className="space-y-4 p-5">{children}</div>
    </Card>
  );
}

function ApiKeySection({ readOnly }: { readOnly: boolean }) {
  const { project, reloadProject } = useProject();
  const [revealed, setRevealed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<'curl' | 'node' | 'commits'>('curl');
  const key = revealed ?? `${project.apiKeyPrefix ?? 'pb_live_'}••••••••••••`;
  const snippet = lang === 'curl' ? curlSnippet(key) : lang === 'node' ? nodeSnippet(key) : commitsSnippet(key);

  return (
    <SectionCard icon={<KeyRound className="h-4 w-4" />} title="Send logs" description="Each project has one API key. Only a hash is stored, so a key is shown once when created.">
      {revealed && (
        <Notice tone="ok">
          <p className="font-medium text-ink">Copy your new API key now. It will not be shown again.</p>
          <div className="mt-2 flex items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2">
            <code className="min-w-0 flex-1 break-all text-xs text-ink">{revealed}</code>
            <CopyButton value={revealed} />
          </div>
        </Notice>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="eyebrow">Current key</p>
          <p className="mt-1 font-mono text-sm text-ink">{project.apiKeyPrefix ? `${project.apiKeyPrefix}…` : 'No key yet'}</p>
          {project.apiKeyCreatedAt && <p className="text-xs text-ink-3">created {ago(project.apiKeyCreatedAt)}</p>}
        </div>
        {!readOnly && (
          <Button
            loading={busy}
            onClick={async () => {
              if (project.apiKeyPrefix && !window.confirm('Rotate the API key? The current key stops working immediately.')) return;
              setBusy(true);
              setError(null);
              try {
                const secret = await api<RevealedSecret>(`/projects/${project.id}/api-key`, { method: 'POST' });
                setRevealed(secret.value);
                await reloadProject();
              } catch (e) {
                setError(errorText(e, 'Could not rotate the key.'));
              } finally {
                setBusy(false);
              }
            }}
          >
            {project.apiKeyPrefix ? 'Rotate key' : 'Create key'}
          </Button>
        )}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
      <div>
        <div role="tablist" aria-label="Snippet language" className="mb-2 inline-flex rounded-lg border border-line p-1">
          {(['curl', 'node', 'commits'] as const).map((l) => (
            <button key={l} role="tab" aria-selected={lang === l} onClick={() => setLang(l)} className={cn('rounded-md px-2.5 py-1 text-xs', lang === l ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink')}>
              {l === 'curl' ? 'curl' : l === 'node' ? 'Node.js' : 'Commits from CI'}
            </button>
          ))}
        </div>
        <CodeBlock code={snippet} label={lang === 'node' ? 'javascript' : 'shell'} />
        <p className="mt-2 text-xs text-ink-3">Default limits: 100 lines per request, 600 requests per minute and 2,000 requests per day per project. Include a stack trace in metadata.stack so incidents can point at files.</p>
      </div>
    </SectionCard>
  );
}

function GithubSection({ readOnly }: { readOnly: boolean }) {
  const { project, reloadProject } = useProject();
  const [repo, setRepo] = useState(project.githubRepo ?? '');
  const [webhook, setWebhook] = useState<{ url: string; secret: RevealedSecret } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <SectionCard icon={<Github className="h-4 w-4" />} title="GitHub" description="Commits are what incidents get correlated with. A push webhook sends them as they happen.">
      <form
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy('repo');
          setError(null);
          try {
            await api(`/projects/${project.id}`, { method: 'PATCH', body: { githubRepo: repo.trim() || null } });
            await reloadProject();
          } catch (err) {
            setError(errorText(err, 'Could not save the repository.'));
          } finally {
            setBusy(null);
          }
        }}
      >
        <div className="flex-1">
          <Field label="Repository" htmlFor="gh-repo" hint="owner/repository. Used to link commits; public repositories are also read via the GitHub API as a fallback.">
            <Input id="gh-repo" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="acme/checkout" disabled={readOnly} />
          </Field>
        </div>
        {!readOnly && (
          <Button type="submit" loading={busy === 'repo'} className="h-10 sm:mb-[22px]">
            Save
          </Button>
        )}
      </form>
      <div className="rounded-lg border border-line p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-ink">Push webhook</p>
            <p className="text-xs text-ink-3">{project.webhookConfigured ? (project.lastPushAt ? `Last push received ${ago(project.lastPushAt)}` : 'Configured, no push received yet') : 'Not configured'}</p>
          </div>
          {!readOnly && (
            <Button
              loading={busy === 'hook'}
              onClick={async () => {
                if (project.webhookConfigured && !window.confirm('Create a new webhook secret? GitHub deliveries with the old secret will be rejected.')) return;
                setBusy('hook');
                setError(null);
                try {
                  setWebhook(await api(`/projects/${project.id}/github-webhook`, { method: 'POST' }));
                  await reloadProject();
                } catch (err) {
                  setError(errorText(err, 'Could not create the webhook secret.'));
                } finally {
                  setBusy(null);
                }
              }}
            >
              {project.webhookConfigured ? 'New secret' : 'Set up webhook'}
            </Button>
          )}
        </div>
        {webhook && (
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-sm text-ink-2">
            <li>
              In GitHub, open the repository, then <span className="text-ink">Settings → Webhooks → Add webhook</span>.
            </li>
            <li>
              Payload URL:
              <div className="mt-1 flex items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2">
                <code className="min-w-0 flex-1 break-all text-xs text-ink">{webhook.url}</code>
                <CopyButton value={webhook.url} />
              </div>
            </li>
            <li>
              Content type: <code className="text-ink">application/json</code>. Secret (shown once):
              <div className="mt-1 flex items-center gap-2 rounded-md border border-line bg-canvas px-3 py-2">
                <code className="min-w-0 flex-1 break-all text-xs text-ink">{webhook.secret.value}</code>
                <CopyButton value={webhook.secret.value} />
              </div>
            </li>
            <li>Choose “Just the push event” and save. GitHub sends a ping, which PulseBoard verifies with the secret.</li>
          </ol>
        )}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}
    </SectionCard>
  );
}

function AlertRuleSection({ readOnly }: { readOnly: boolean }) {
  const { project, reloadProject } = useProject();
  const [threshold, setThreshold] = useState(project.alertErrorThreshold);
  const [windowSeconds, setWindowSeconds] = useState(project.alertWindowSeconds);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  return (
    <SectionCard icon={<SlidersHorizontal className="h-4 w-4" />} title="Alert rule" description="When a service logs this many errors within the window, one incident opens. Further alerts for it are suppressed and counted.">
      <form
        className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          setMessage(null);
          try {
            await api(`/projects/${project.id}`, { method: 'PATCH', body: { alertErrorThreshold: threshold, alertWindowSeconds: windowSeconds } });
            await reloadProject();
            setMessage({ tone: 'ok', text: 'Saved. The ingestor picks up the change within a minute.' });
          } catch (err) {
            setMessage({ tone: 'bad', text: errorText(err, 'Could not save the rule.') });
          } finally {
            setSaving(false);
          }
        }}
      >
        <Field label="Errors" htmlFor="rule-threshold">
          <Input id="rule-threshold" type="number" min={1} max={1000} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} disabled={readOnly} />
        </Field>
        <Field label="Window (seconds)" htmlFor="rule-window">
          <Input id="rule-window" type="number" min={10} max={3600} value={windowSeconds} onChange={(e) => setWindowSeconds(Number(e.target.value))} disabled={readOnly} />
        </Field>
        {!readOnly && (
          <Button type="submit" loading={saving} className="h-10">
            Save rule
          </Button>
        )}
      </form>
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </SectionCard>
  );
}

function ChannelsSection({ readOnly }: { readOnly: boolean }) {
  const { project } = useProject();
  const { data, error, reload } = useApi<Channel[]>(`/projects/${project.id}/channels`);
  const [name, setName] = useState('');
  const [type, setType] = useState<ChannelType>('discord');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string): Promise<void> => {
    setBusy(key);
    setMessage(null);
    try {
      await fn();
      await reload();
      if (ok) setMessage({ tone: 'ok', text: ok });
    } catch (err) {
      setMessage({ tone: 'bad', text: errorText(err, 'The action failed.') });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionCard icon={<Bell className="h-4 w-4" />} title="Alert channels" description="Where incidents are announced: Discord, Slack or any webhook. One message per incident, with its suspect commit and report link.">
      {error && !data ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : !data ? (
        <Skeleton className="h-10" />
      ) : data.length === 0 ? (
        <EmptyState title="No channels yet">Incidents still appear here; add a channel to be notified.</EmptyState>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line">
          {data.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm text-ink">
                  {c.name} <span className="ml-1 rounded bg-raised px-1.5 py-0.5 text-2xs uppercase text-ink-3">{c.type}</span>
                  {!c.isActive && <span className="ml-1 text-2xs uppercase text-ink-3">paused</span>}
                </p>
                <p className="text-xs text-ink-3">
                  {c.webhookHost} · {c.lastDeliveryAt ? `last delivery ${ago(c.lastDeliveryAt)} (${c.lastDeliveryError ? `failed: ${c.lastDeliveryError}` : `HTTP ${c.lastDeliveryStatus}`})` : 'no deliveries yet'}
                </p>
              </div>
              {!readOnly && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" loading={busy === `test-${c.id}`} onClick={() => run(`test-${c.id}`, () => api(`/projects/${project.id}/channels/${c.id}/test`, { method: 'POST' }), `Test message sent to ${c.name}.`)}>
                    {busy !== `test-${c.id}` && <Send className="h-3.5 w-3.5" aria-hidden />} Test
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => run(`toggle-${c.id}`, () => api(`/projects/${project.id}/channels/${c.id}`, { method: 'PATCH', body: { isActive: !c.isActive } }))}>
                    {c.isActive ? 'Pause' : 'Resume'}
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Delete ${c.name}`} onClick={() => window.confirm(`Delete the channel "${c.name}"?`) && run(`del-${c.id}`, () => api(`/projects/${project.id}/channels/${c.id}`, { method: 'DELETE' }))}>
                    <Trash2 className="h-4 w-4 text-bad" aria-hidden />
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form
          className="grid gap-3 sm:grid-cols-[1fr_140px_2fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              'add',
              async () => {
                await api(`/projects/${project.id}/channels`, { method: 'POST', body: { name, type, webhookUrl: url } });
                setName('');
                setUrl('');
              },
              'Channel added. Use Test to check delivery.',
            );
          }}
        >
          <Field label="Name" htmlFor="ch-name">
            <Input id="ch-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="#incidents" maxLength={100} />
          </Field>
          <Field label="Type" htmlFor="ch-type">
            <select id="ch-type" value={type} onChange={(e) => setType(e.target.value as ChannelType)} className="h-10 w-full rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink focus:border-signal/70 focus:outline-none">
              <option value="discord">Discord</option>
              <option value="slack">Slack</option>
              <option value="webhook">Webhook</option>
            </select>
          </Field>
          <Field label="Webhook URL" htmlFor="ch-url">
            <Input id="ch-url" required type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://discord.com/api/webhooks/…" />
          </Field>
          <Button type="submit" loading={busy === 'add'} className="h-10">
            {busy !== 'add' && <Plus className="h-4 w-4" aria-hidden />} Add
          </Button>
        </form>
      )}
      {message && <Notice tone={message.tone}>{message.text}</Notice>}
    </SectionCard>
  );
}

function DangerZone() {
  const { project } = useProject();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="border-bad/30">
      <CardHeader title="Delete project" description="Removes the project, its monitors, channels, incidents and commits. Logs expire on their own within 14 days." />
      <div className="flex flex-wrap items-center gap-3 p-5">
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            const typed = window.prompt(`This cannot be undone. Type the project name (${project.name}) to delete it.`);
            if (typed !== project.name) return;
            setBusy(true);
            try {
              await api(`/projects/${project.id}`, { method: 'DELETE' });
              router.replace('/app');
            } catch (e) {
              setError(errorText(e, 'Could not delete the project.'));
              setBusy(false);
            }
          }}
        >
          Delete this project
        </Button>
        {error && <Notice tone="bad">{error}</Notice>}
      </div>
    </Card>
  );
}

export default function SettingsPage() {
  const readOnly = useSession((s) => Boolean(s.user?.isDemo));
  return (
    <>
      <PageHeader title="Settings" description={readOnly ? 'Read-only in the demo. Create your own workspace to connect a real service.' : 'Connect your service, your repository and where alerts go.'} />
      <div className="space-y-6">
        {readOnly && <McpSection demo />}
        <ApiKeySection readOnly={readOnly} />
        {!readOnly && <McpSection demo={false} />}
        <GithubSection readOnly={readOnly} />
        <AlertRuleSection readOnly={readOnly} />
        <ChannelsSection readOnly={readOnly} />
        {!readOnly && <DangerZone />}
      </div>
    </>
  );
}
