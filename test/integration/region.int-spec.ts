import {
  createWorkspace,
  http,
  listIncidents,
  resetInfrastructure,
  Runtime,
  sendErrors,
  visitorFrom,
  waitFor,
  Workspace,
} from './harness';

jest.setTimeout(200_000);

const ERROR = 'Order write failed: pool exhausted';

/** Background jobs have no visitor, so they follow the project owner's country. */
describe('region gate on real infrastructure', () => {
  const runtime = new Runtime();

  beforeAll(async () => {
    await resetInfrastructure();
    await runtime.start();
  });
  afterAll(() => runtime.stop());

  const incidentOf = async (ws: Workspace) => {
    await sendErrors(ws, 'orders', Array<string>(6).fill(ERROR));
    const incident = await waitFor('finished incident', async () => {
      const [i] = await listIncidents(ws);
      return i && i.rcaStatus !== 'pending' ? i : null;
    });
    const detail = await http<{
      evidence: unknown[];
      rcaError: string | null;
    }>('GET', `/projects/${ws.projectId}/incidents/${incident.id}`, {
      token: ws.token,
    });
    return { ...incident, ...detail.body };
  };
  const embedded = async (ws: Workspace) =>
    (
      await http<Array<{ embedded: boolean }>>(
        'GET',
        `/projects/${ws.projectId}/logs/errors`,
        { token: ws.token },
      )
    ).body[0].embedded;

  it('runs reports, embeddings and search for an allowed owner', async () => {
    const ws = await createWorkspace('india');
    expect((await incidentOf(ws)).rcaStatus).toBe('ready');
    await waitFor('embedding', () => embedded(ws));
    const search = await http(
      'GET',
      `/projects/${ws.projectId}/logs/similar?q=pool`,
      { token: ws.token, headers: visitorFrom('IN') },
    );
    expect(search.status).toBe(200);
  });

  it.each([
    ['restricted', visitorFrom('DE'), 'EEA, UK or Switzerland'],
    ['unknown', {}, 'couldn’t tell your country'],
    [
      'forged',
      { 'x-visitor-country': 'IN', 'x-proxy-secret': 'guess' },
      'couldn’t tell your country',
    ],
  ])('keeps AI off for a %s owner', async (name, headers, why) => {
    const ws = await createWorkspace(`owner-${name}`, headers);
    const incident = await incidentOf(ws);
    expect(incident.rcaStatus).toBe('skipped');
    expect(incident.rcaError).toContain(why);
    expect(incident.evidence.length).toBeGreaterThan(0);
    expect(await embedded(ws)).toBe(false);
    const options = { token: ws.token, headers };
    const base = `/projects/${ws.projectId}`;
    for (const result of [
      await http('GET', `${base}/logs/similar?q=pool`, options),
      await http('POST', `${base}/incidents/${incident.id}/rca`, options),
    ]) {
      expect(result.status).toBe(451);
      expect(result.error?.code).toBe('REGION_RESTRICTED');
      expect(result.error?.message).toContain(why);
    }
    const [after] = await listIncidents(ws);
    expect(after.rcaStatus).toBe('skipped');
  });

  it('follows the owner when a later sign-in comes from elsewhere', async () => {
    const ws = await createWorkspace('mover');
    const login = await http('POST', '/auth/login', {
      headers: visitorFrom('FR'),
      body: { email: 'mover@example.test', password: 'integration-pass-1' },
    });
    expect(login.status).toBe(200);
    expect((await incidentOf(ws)).rcaStatus).toBe('skipped');
  });
});
