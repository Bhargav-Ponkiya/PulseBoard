import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { Commit, EvidenceItem, Project, SuspectCommit } from '@app/database';
import { CORRELATION_LOOKBACK_HOURS, scoreCommits } from './commit-correlation';
import { GithubClient } from './github.client';

const DIFF_EXCERPT_LINES = 30;

/** Finds the commits most likely to have caused an incident. */
@Injectable()
export class CommitCorrelationService {
  constructor(
    @InjectRepository(Commit) private readonly commits: Repository<Commit>,
    private readonly github: GithubClient,
  ) {}

  /**
   * Loads commits from the lookback window (pulling them from GitHub when the
   * project has a repository but no webhook data), scores them against the
   * evidence, and enriches the top candidates with their diffs.
   */
  async correlate(
    project: Project,
    startedAt: Date,
    evidence: EvidenceItem[],
  ): Promise<SuspectCommit[]> {
    const since = new Date(
      startedAt.getTime() - CORRELATION_LOOKBACK_HOURS * 3600_000,
    );
    let candidates = await this.commits.find({
      where: { projectId: project.id, committedAt: Between(since, startedAt) },
      order: { committedAt: 'DESC' },
      take: 50,
    });

    if (candidates.length === 0 && project.githubRepo && !project.isDemo) {
      const fetched = await this.github.listCommits(
        project.githubRepo,
        since,
        startedAt,
      );
      if (fetched.length > 0) {
        await this.commits
          .createQueryBuilder()
          .insert()
          .values(
            fetched.map((c) => ({
              ...c,
              projectId: project.id,
              branch: null,
              source: 'api' as const,
            })),
          )
          .orIgnore()
          .execute();
        candidates = await this.commits.find({
          where: {
            projectId: project.id,
            committedAt: Between(since, startedAt),
          },
          order: { committedAt: 'DESC' },
          take: 50,
        });
      }
    }

    const ranked = scoreCommits(
      startedAt,
      candidates,
      evidence.map((e) => ({ message: e.message, stack: e.stack })),
    );

    const result: SuspectCommit[] = [];
    for (const [index, item] of ranked.entries()) {
      let commit = item.commit;
      // Push webhooks list the changed files but never their diffs.
      const hasDiff = commit.files.some((f) => f.patch);
      if (!hasDiff && project.githubRepo && !project.isDemo) {
        const detail = await this.github.getCommit(
          project.githubRepo,
          commit.sha,
        );
        if (detail) {
          await this.commits.update(
            { id: commit.id },
            {
              files: detail.files,
              additions: detail.additions,
              deletions: detail.deletions,
            },
          );
          commit = {
            ...commit,
            files: detail.files,
            additions: detail.additions,
            deletions: detail.deletions,
          };
        }
      }
      result.push({
        ref: `C${index + 1}`,
        sha: commit.sha,
        message: commit.message,
        author: commit.author,
        authorAvatarUrl: commit.authorAvatarUrl,
        url: commit.url,
        committedAt: commit.committedAt.toISOString(),
        minutesBeforeIncident: item.minutesBeforeIncident,
        score: item.score,
        reasons: item.reasons,
        files: commit.files.map((f) => ({
          filename: f.filename,
          additions: f.additions,
          deletions: f.deletions,
          status: f.status,
        })),
        diffExcerpt: diffExcerpt(commit),
      });
    }
    return result;
  }
}

/** First lines of the patches, prioritising files that changed the most. */
function diffExcerpt(commit: Commit): string | null {
  const withPatch = commit.files.filter((f) => f.patch);
  if (withPatch.length === 0) return null;
  withPatch.sort(
    (a, b) => b.additions + b.deletions - (a.additions + a.deletions),
  );
  const lines: string[] = [];
  for (const file of withPatch) {
    lines.push(`--- ${file.filename}`);
    lines.push(...(file.patch ?? '').split('\n'));
    if (lines.length >= DIFF_EXCERPT_LINES) break;
  }
  return lines.slice(0, DIFF_EXCERPT_LINES).join('\n');
}
