import { createEnvelope, parseEnvelope, PoisonMessageError } from './envelope';
import {
  extractFilePaths,
  extractStackFrames,
  fingerprintMessage,
  normalizeMessage,
} from './fingerprint';

const PROJECT = '3f2b8c1e-6a4d-4e0b-9b1a-2c3d4e5f6a7b';

describe('stack frames', () => {
  it('reads paths and lines from Node, Python and Java traces, without libraries', () => {
    const stack = [
      'at f (/app/src/a.ts:12:3)',
      'at g (node_modules/x/b.js:1:1)',
      'File "app/c.py", line 58, in h',
      'at com.acme.D.run(D.java:91)',
    ].join('\n');
    expect(extractStackFrames(stack)).toEqual([
      { path: 'src/a.ts', line: 12 },
      { path: 'app/c.py', line: 58 },
      { path: 'com/acme/D.java', line: 91 },
    ]);
  });

  it('stays fast on long, hostile text', () => {
    const started = Date.now();
    for (const unit of ['a', 'a/', 'a.', 'a.ts', '", line 1'])
      extractStackFrames(unit.repeat(5000 / unit.length));
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe('fingerprints', () => {
  it('groups the same error with different ids, numbers and urls', () => {
    const a = fingerprintMessage(
      'api',
      'Order 123 failed for a@b.co at https://x.io/1',
    );
    const b = fingerprintMessage(
      'api',
      'Order 99 failed for c@d.co at https://y.io/2',
    );
    expect(a).toBe(b);
  });

  it('separates services and source lines', () => {
    expect(fingerprintMessage('a', 'boom')).not.toBe(
      fingerprintMessage('b', 'boom'),
    );
    expect(fingerprintMessage('a', 'boom (x.ts:1)')).not.toBe(
      fingerprintMessage('a', 'boom (x.ts:2)'),
    );
  });

  it('uses only the first line', () => {
    expect(normalizeMessage('boom\n at x')).toBe('boom');
  });

  it('extracts source paths and skips dependencies', () => {
    expect(
      extractFilePaths(
        'at f (./src/a.ts:1:2) at g (node_modules/lib/b.js:3:4)',
      ),
    ).toEqual(['src/a.ts']);
  });
});

describe('envelope', () => {
  const payload = {
    projectId: PROJECT,
    incidentId: PROJECT,
    requestedBy: 'user',
  };

  it('round-trips through JSON and applies defaults', () => {
    const sent = createEnvelope('incident.rca_requested', payload, {
      source: 'test',
    });
    const got = parseEnvelope(
      'incident.rca_requested',
      JSON.parse(JSON.stringify(sent)),
    );
    expect(got.id).toBe(sent.id);
    expect(got.payload.force).toBe(false);
  });

  it.each([null, 'text', {}, { id: 'x' }])('rejects %p as poison', (raw) => {
    expect(() => parseEnvelope('incident.rca_requested', raw)).toThrow(
      PoisonMessageError,
    );
  });

  it('rejects a valid envelope of the wrong type or with a bad payload', () => {
    const env = createEnvelope('incident.rca_requested', payload, {
      source: 'test',
    });
    expect(() => parseEnvelope('log.received', env)).toThrow(
      PoisonMessageError,
    );
    expect(() =>
      parseEnvelope('incident.rca_requested', { ...env, payload: {} }),
    ).toThrow(PoisonMessageError);
  });
});
