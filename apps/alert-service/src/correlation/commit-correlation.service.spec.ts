import { Repository } from 'typeorm';
import { Commit, EvidenceItem, Project } from '@app/database';
import { CommitCorrelationService } from './commit-correlation.service';
import { GithubClient } from './github.client';

const startedAt = new Date('2026-01-01T12:00:00Z');
const file = { filename: 'src/cart/totals.ts', status: 'modified' };

function setup(patch: string | null) {
  const commit = {
    id: 'id',
    sha: 'a'.repeat(40),
    message: 'cart: change totals',
    author: 'dev',
    authorAvatarUrl: null,
    url: 'https://example.test',
    committedAt: new Date('2026-01-01T11:50:00Z'),
    files: [{ ...file, additions: 0, deletions: 0, patch }],
    additions: 0,
    deletions: 0,
  };
  const update = jest.fn();
  const getCommit = jest.fn().mockResolvedValue({
    files: [
      {
        ...file,
        additions: 1,
        deletions: 1,
        patch: '@@ -3 +3 @@\n-old line\n+new line',
      },
    ],
    additions: 1,
    deletions: 1,
  });
  const service = new CommitCorrelationService(
    {
      find: jest.fn().mockResolvedValue([commit]),
      update,
    } as unknown as Repository<Commit>,
    { getCommit } as unknown as GithubClient,
  );
  return { service, getCommit, update };
}

const project = { id: 'p', githubRepo: 'acme/shop', isDemo: false } as Project;

describe('CommitCorrelationService', () => {
  it('fetches the diff of a commit that arrived by webhook, which has none', async () => {
    const { service, getCommit, update } = setup(null);
    const [suspect] = await service.correlate(project, startedAt, []);
    expect(getCommit).toHaveBeenCalledWith('acme/shop', 'a'.repeat(40));
    expect(update).toHaveBeenCalledTimes(1);
    expect(suspect.diffExcerpt).toContain('+new line');
  });

  it('does not refetch a diff it already has', async () => {
    const { service, getCommit } = setup('+stored');
    const [suspect] = await service.correlate(project, startedAt, []);
    expect(getCommit).not.toHaveBeenCalled();
    expect(suspect.diffExcerpt).toContain('+stored');
  });

  it('ranks on the fetched diff and marks the likely cause', async () => {
    const { service } = setup(null);
    const evidence = [
      {
        message: 'boom',
        stack: 'at f (src/cart/totals.ts:3:1)',
        firstSeen: startedAt.toISOString(),
      } as EvidenceItem,
    ];
    const [suspect] = await service.correlate(project, startedAt, evidence);
    expect(suspect.likely).toBe(true);
    expect(suspect.reasons.join()).toContain('at line 3');
  });

  it('keeps ranking when GitHub cannot be read', async () => {
    const { service, getCommit, update } = setup(null);
    getCommit.mockResolvedValue(null);
    const suspects = await service.correlate(project, startedAt, []);
    expect(suspects).toHaveLength(1);
    expect(suspects[0]).toMatchObject({ likely: false, diffExcerpt: null });
    expect(update).not.toHaveBeenCalled();
  });

  it('keeps the files a cut-off GitHub answer leaves out, and asks once', async () => {
    const { service, getCommit, update } = setup(null);
    getCommit.mockResolvedValue({
      files: [
        {
          ...file,
          filename: 'logo.png',
          additions: 0,
          deletions: 0,
          patch: '',
        },
      ],
      additions: 0,
      deletions: 0,
    });
    const [suspect] = await service.correlate(project, startedAt, []);
    expect(suspect.files.map((f) => f.filename)).toEqual([
      'logo.png',
      'src/cart/totals.ts',
    ]);
    expect(update).toHaveBeenCalledTimes(1);

    const again = setup('');
    await again.service.correlate(project, startedAt, []);
    expect(again.getCommit).not.toHaveBeenCalled();
  });
});
