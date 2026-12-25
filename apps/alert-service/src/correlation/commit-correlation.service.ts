import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, Repository } from 'typeorm';
import { Commit, EvidenceItem, Project, SuspectCommit } from '@app/database';
import {
  CORRELATION_LOOKBACK_HOURS,
  MAX_DIFF_REQUESTS,
  scoreCommits,
} from './commit-correlation';
import { GithubClient } from './github.client';
import { toSuspectCommit } from './suspect-commit';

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
   * evidence, and marks the likely cause if there is one. Diffs are fetched
   * before the final ranking, because the ranking reads them.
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

    const errors = evidence.map((e) => ({
      message: e.message,
      stack: e.stack,
      began: new Date(e.began ?? e.firstSeen),
    }));
    const complete = await this.withDiffs(
      project,
      candidates,
      scoreCommits(startedAt, candidates, errors, MAX_DIFF_REQUESTS).map(
        (s) => s.commit,
      ),
    );

    return scoreCommits(startedAt, complete, errors).map(toSuspectCommit);
  }

  /**
   * Returns the candidates with the diffs of the promising ones filled in from
   * GitHub. Push webhooks list the changed files but never their diffs, and
   * GitHub's commit list has neither.
   */
  private async withDiffs(
    project: Project,
    candidates: Commit[],
    promising: Commit[],
  ): Promise<Commit[]> {
    const repo = project.githubRepo;
    if (!repo || project.isDemo) return candidates;
    const fetched = new Map<string, Commit>();
    await Promise.all(
      promising
        .filter((c) => !c.files.some((f) => f.patch !== null))
        .map(async (commit) => {
          const detail = await this.github.getCommit(repo, commit.sha);
          if (!detail) return;
          const { additions, deletions } = detail;
          // GitHub's answer is cut at MAX_LISTED_FILES; the webhook may know more.
          const read = new Set(detail.files.map((f) => f.filename));
          const files = [
            ...detail.files,
            ...commit.files.filter((f) => !read.has(f.filename)),
          ];
          await this.commits.update(
            { id: commit.id },
            { files, additions, deletions },
          );
          fetched.set(commit.id, { ...commit, files, additions, deletions });
        }),
    );
    return candidates.map((c) => fetched.get(c.id) ?? c);
  }
}
