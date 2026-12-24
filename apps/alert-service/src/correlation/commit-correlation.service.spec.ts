import { Repository } from 'typeorm';
import { Commit, Project } from '@app/database';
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
      { ...file, additions: 1, deletions: 1, patch: '-old line\n+new line' },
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
});
