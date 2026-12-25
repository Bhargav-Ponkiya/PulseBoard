import { alertGateKeys } from '@app/common';
import { createHmac, randomUUID } from 'crypto';
import Redis from 'ioredis';
import {
  errorKeys,
  triggerIdFor,
} from '../../apps/ingestor-service/src/signals/error-rate.evaluator';
import {
  API,
  createWorkspace,
  http,
  IncidentView,
  listIncidents,
  publishRaw,
  queueDepth,
  resetInfrastructure,
  Runtime,
  sendErrors,
  urls,
  waitFor,
  Workspace,
} from './harness';

jest.setTimeout(200_000);

const ERROR =
  "TypeError: Cannot read properties of undefined (reading 'price')";
const STACK = 'at computeTotals (src/cart/totals.ts:48:31)';

describe('incident pipeline on real infrastructure', () => {
  const runtime = new Runtime();
  let owner: Workspace;
  let stranger: Workspace;

  beforeAll(async () => {
    await resetInfrastructure();
    await runtime.start();
    owner = await createWorkspace('owner');
    stranger = await createWorkspace('stranger');
  });
  afterAll(() => runtime.stop());

  const incidentFor = (service: string, status?: string) => async () =>
    (await listIncidents(owner)).find(
      (i) => i.service === service && (!status || i.status === status),
    );
  const ready = (service: string): Promise<IncidentView> =>
    waitFor(`RCA for ${service}`, async () => {
      const incident = await incidentFor(service)();
      return incident?.rcaStatus === 'ready' ? incident : null;
    });

  it('links a signed GitHub push to the incident it caused', async () => {
    const hook = await http<{ secret: { value: string } }>(
      'POST',
      `/projects/${owner.projectId}/github-webhook`,
      { token: owner.token },
    );
    const sha = 'c'.repeat(40);
    const raw = JSON.stringify({
      ref: 'refs/heads/main',
      repository: { full_name: 'acme/shop' },
      commits: [
        {
          id: sha,
          message: 'change price lookup',
          timestamp: new Date(Date.now() - 120000).toISOString(),
          url: 'https://github.com/acme/shop/commit/c',
          author: { username: 'dev' },
          modified: ['src/cart/totals.ts'],
        },
      ],
    });
    const push = (signature: string) =>
      http<{ stored: number }>('POST', `/webhooks/github/${owner.projectId}`, {
        raw,
        headers: {
          'X-GitHub-Event': 'push',
          'X-Hub-Signature-256': signature,
        },
      });
    expect((await push('sha256=' + '0'.repeat(64))).status).toBe(401);
    const signature = `sha256=${createHmac('sha256', hook.body.secret.value).update(raw).digest('hex')}`;
    expect((await push(signature)).body.stored).toBe(1);

    const sent = await sendErrors(
      owner,
      'checkout',
      Array<string>(8).fill(ERROR),
      STACK,
    );
    expect(sent.status).toBe(202);

    const incident = await ready('checkout');
    expect(incident.topSuspect?.sha).toBe(sha);
    await waitFor('suppressed count', async () => {
      const i = await incidentFor('checkout')();
      return i?.suppressedCount === 3 && i.errorCount === 8; // 8 errors, threshold 5: 1 alert + 3 duplicates
    });
    expect(await listIncidents(owner)).toHaveLength(1);
  });

  it('blames nobody for a full disk, although a commit was just pushed', async () => {
    await sendErrors(
      owner,
      'uploads',
      Array<string>(6).fill('Error: ENOSPC: no space left on device, write'),
      'at saveUpload (src/uploads/save.ts:37:5)',
    );
    const incident = await ready('uploads');
    expect(incident.topSuspect).toBeNull();
    const { body } = await http<{
      suspectCommits: Array<{ message: string; likely: boolean }>;
      rca: { suspectCommitSha: string | null };
      timeline: Array<{ message: string }>;
    }>('GET', `/projects/${owner.projectId}/incidents/${incident.id}`, {
      token: owner.token,
    });
    expect(body.suspectCommits).toMatchObject([
      { message: 'change price lookup', likely: false },
    ]);
    expect(body.rca.suspectCommitSha).toBeNull();
    expect(body.timeline.map((e) => e.message)).toContain(
      'No likely culprit among recent commits',
    );
  });

  it('does not open an incident below the threshold', async () => {
    await sendErrors(owner, 'quiet', Array<string>(4).fill('boom'));
    await waitFor('logs stored', async () => {
      const logs = await http<{ items: unknown[] }>(
        'GET',
        `/projects/${owner.projectId}/logs?service=quiet`,
        { token: owner.token },
      );
      return logs.body.items.length === 4;
    });
    expect(await incidentFor('quiet')()).toBeUndefined();
  });

  it('walks open → acknowledged → resolved and recognises a repeat', async () => {
    const first = await ready('checkout');
    const path = `/projects/${owner.projectId}/incidents/${first.id}`;
    await http('POST', `${path}/acknowledge`, { token: owner.token });
    await waitFor('acknowledged', incidentFor('checkout', 'acknowledged'));
    await http('POST', `${path}/resolve`, { token: owner.token });
    await waitFor('resolved', incidentFor('checkout', 'resolved'));

    await sendErrors(owner, 'checkout', Array<string>(8).fill(ERROR), STACK);
    const second = await waitFor('second incident', async () => {
      const i = await incidentFor('checkout', 'open')();
      return i?.rcaStatus === 'ready' ? i : null;
    });
    expect(second.id).not.toBe(first.id);
    const detail = await http<{ similarIncidents: Array<{ title: string }> }>(
      'GET',
      `/projects/${owner.projectId}/incidents/${second.id}`,
      { token: owner.token },
    );
    expect(detail.body.similarIncidents.length).toBeGreaterThan(0);
  });

  it('processes a redelivered message once', async () => {
    const event = {
      id: randomUUID(),
      type: 'log.received',
      version: 1,
      occurredAt: new Date().toISOString(),
      correlationId: 'duplicate-test',
      source: 'test',
      payload: {
        projectId: owner.projectId,
        logs: Array.from({ length: 3 }, () => ({
          service: 'dup',
          level: 'error',
          message: 'duplicate me',
          timestamp: new Date().toISOString(),
        })),
      },
    };
    // Counted twice this would be 6 errors, which crosses the threshold of 5.
    await publishRaw('pulse.telemetry', 'log.received', [event, event]);
    await waitFor(
      'queue drained',
      async () => (await queueDepth('ingestor.logs')) === 0,
    );
    const logs = await waitFor('logs', async () => {
      const r = await http<{ items: unknown[] }>(
        'GET',
        `/projects/${owner.projectId}/logs?service=dup`,
        { token: owner.token },
      );
      return r.body.items.length > 0 ? r.body.items : null;
    });
    expect(logs).toHaveLength(3);
    expect(await incidentFor('dup')()).toBeUndefined();
  });

  it('still opens the incident if a crash hit between claiming and publishing', async () => {
    const service = 'half-done';
    const eventId = randomUUID();
    const now = new Date().toISOString();
    // State left behind: errors counted, gate claimed, trigger never published.
    const redis = new Redis(urls.redis);
    const bucket = Math.floor(Date.now() / 1000 / 60);
    await redis.set(errorKeys.evaluated(eventId, service), 'counted');
    await redis.set(errorKeys.bucket(owner.projectId, service, bucket), 5);
    await redis.set(
      alertGateKeys(owner.projectId, service).active,
      triggerIdFor(eventId, service),
    );
    await redis.quit();
    await publishRaw('pulse.telemetry', 'log.received', [
      {
        id: eventId,
        type: 'log.received',
        version: 1,
        occurredAt: now,
        correlationId: 'resume-test',
        source: 'test',
        payload: {
          projectId: owner.projectId,
          logs: Array.from({ length: 5 }, () => ({
            service,
            level: 'error',
            message: 'half done',
            timestamp: now,
          })),
        },
      },
    ]);
    await ready(service);
  });

  it('parks an invalid message in the dead-letter queue', async () => {
    const before = await queueDepth('dlq.general');
    await publishRaw('pulse.telemetry', 'log.received', [{ nonsense: true }]);
    await waitFor(
      'dead letter',
      async () => (await queueDepth('dlq.general')) === before + 1,
    );
  });

  it('isolates tenants and rejects bad credentials', async () => {
    const [incident] = await listIncidents(owner);
    for (const path of ['', '/logs', '/incidents', `/incidents/${incident.id}`])
      expect(
        (
          await http('GET', `/projects/${owner.projectId}${path}`, {
            token: stranger.token,
          })
        ).status,
      ).toBe(404);
    expect((await http('GET', `/projects/${owner.projectId}`)).status).toBe(
      401,
    );
    expect(
      (
        await sendErrors(
          { ...owner, apiKey: `pb_live_${'x'.repeat(32)}` },
          's',
          ['m'],
        )
      ).status,
    ).toBe(401);
    expect((await http('GET', '/internal/monitors/active')).status).toBe(401);
  });

  it('loses nothing and repeats nothing when killed mid-flow', async () => {
    const accepted: string[] = [];
    let killed = false;
    const sender = (async () => {
      for (let i = 0; i < 400 && !killed; i++) {
        const message = `crash-test job-${String.fromCharCode(97 + (i % 26))}${i}x failed`;
        const r = await sendErrors(owner, 'crashy', [message]).catch(
          () => null,
        );
        if (r?.status === 202) accepted.push(message);
      }
    })();
    await waitFor('traffic', () => Promise.resolve(accepted.length >= 40));
    await runtime.stop('SIGKILL');
    killed = true;
    await sender;
    await runtime.start();

    // Unacked messages return only when the broker notices the dead connection
    // (up to two missed 30 s heartbeats), hence the longer wait.
    const stored = await waitFor(
      'every accepted log',
      async () => {
        const r = await http<{ items: Array<{ message: string }> }>(
          'GET',
          `/projects/${owner.projectId}/logs?service=crashy&limit=200`,
          { token: owner.token },
        );
        const messages = r.body.items.map((l) => l.message);
        return accepted.every((m) => messages.includes(m)) ? messages : null;
      },
      90_000,
    );
    expect(new Set(stored).size).toBe(stored.length);
    await ready('crashy');
    const incidents = (await listIncidents(owner)).filter(
      (i) => i.service === 'crashy',
    );
    expect(incidents).toHaveLength(1);
  });

  // Windows cannot deliver SIGTERM to a child process.
  (process.platform === 'win32' ? it.skip : it)(
    'exits cleanly on SIGTERM while a dashboard is streaming',
    async () => {
      const live = `/projects/${owner.projectId}/live`;
      const { token } = (
        await http<{ token: string }>('GET', `${live}/token`, {
          token: owner.token,
        })
      ).body;
      const stream = await fetch(`${API}${live}/stream?token=${token}`);
      const reader = stream.body!.getReader();
      expect((await reader.read()).done).toBe(false);

      const started = Date.now();
      expect(await runtime.stop('SIGTERM')).toBe(0);
      expect(Date.now() - started).toBeLessThan(10_000);
    },
  );
});
