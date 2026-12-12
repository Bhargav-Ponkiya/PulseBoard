'use client';

import { ArrowRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MinimalLayout } from '@/components/minimal-layout';
import { curlSnippet } from '@/components/snippets';
import { Button, ButtonLink, Card, CodeBlock, CopyButton, Field, Input, Notice } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { Project, RevealedSecret } from '@/lib/types';

export default function NewProjectPage() {
  const router = useRouter();
  const isDemo = useSession((s) => Boolean(s.user?.isDemo));
  const [name, setName] = useState('');
  const [repo, setRepo] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ project: Project; apiKey: RevealedSecret } | null>(null);

  if (isDemo) {
    return (
      <MinimalLayout>
        <Notice tone="info">The demo is read-only. Create a free account to add your own project.</Notice>
        <ButtonLink href="/register" variant="primary" className="mt-4 w-full">
          Create an account
        </ButtonLink>
      </MinimalLayout>
    );
  }

  if (created) {
    return (
      <MinimalLayout wide>
        <p className="eyebrow">Step 2 of 2</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">Send your first log</h1>
        <p className="mt-2 text-sm text-ink-2">This is your project’s API key. Only a hash is stored, so copy it now.</p>
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-ok/30 bg-ok/5 px-3 py-2.5">
          <code className="min-w-0 flex-1 break-all text-xs text-ink">{created.apiKey.value}</code>
          <CopyButton value={created.apiKey.value} />
        </div>
        <CodeBlock className="mt-6" label="shell" code={curlSnippet(created.apiKey.value)} />
        <p className="mt-3 text-xs text-ink-3">Run it, and the log appears on the dashboard within a second. Node.js snippets and the GitHub webhook are in Settings.</p>
        <Button variant="primary" className="mt-6" onClick={() => router.push(`/app/${created.project.id}`)}>
          Open the dashboard <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </MinimalLayout>
    );
  }

  return (
    <MinimalLayout>
      <p className="eyebrow">Step 1 of 2</p>
      <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight">Create a project</h1>
      <p className="mt-2 text-sm text-ink-2">A project is one application: its services, logs, checks and incidents.</p>
      <Card as="div" className="mt-6 p-5">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            setError(null);
            try {
              setCreated(await api('/projects', { method: 'POST', body: { name: name.trim(), ...(repo.trim() ? { githubRepo: repo.trim() } : {}) } }));
            } catch (err) {
              setError(err instanceof ApiError ? err.message : 'Could not create the project.');
            } finally {
              setSaving(false);
            }
          }}
        >
          <Field label="Project name" htmlFor="p-name">
            <Input id="p-name" required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Shop" maxLength={100} />
          </Field>
          <Field label="GitHub repository" htmlFor="p-repo" hint="Optional, owner/repository. Lets incidents point at commits.">
            <Input id="p-repo" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="acme/shop" />
          </Field>
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" variant="primary" loading={saving} className="w-full">
            Create project
          </Button>
        </form>
      </Card>
    </MinimalLayout>
  );
}
