import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CommitFile } from '@app/database';
import { errorMessage } from '@app/common';
import { MAX_LISTED_FILES, MAX_PATCH_LINES } from './commit-diff';

export interface GithubCommit {
  sha: string;
  message: string;
  author: string;
  authorAvatarUrl: string | null;
  url: string;
  committedAt: Date;
  files: CommitFile[];
  additions: number;
  deletions: number;
}

interface ApiCommit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null };
  author: { login: string; avatar_url: string } | null;
  stats?: { additions: number; deletions: number };
  files?: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }>;
}

/**
 * Minimal GitHub REST client (fetch, no SDK). Works without a token for public
 * repositories (60 requests/hour); set GITHUB_TOKEN for private repositories or
 * a higher limit. Every method returns an empty result instead of throwing.
 */
@Injectable()
export class GithubClient {
  private readonly logger = new Logger(GithubClient.name);

  constructor(private readonly config: ConfigService) {}

  /** Lists commits on the default branch since `since` (newest first, max 20). */
  async listCommits(
    repo: string,
    since: Date,
    until: Date,
  ): Promise<GithubCommit[]> {
    const params = new URLSearchParams({
      since: since.toISOString(),
      until: until.toISOString(),
      per_page: '20',
    });
    const rows = await this.request<ApiCommit[]>(
      `/repos/${repo}/commits?${params.toString()}`,
    );
    return (rows ?? []).map((row) => this.map(row));
  }

  /** Fetches one commit with its changed files and patches. */
  async getCommit(repo: string, sha: string): Promise<GithubCommit | null> {
    const row = await this.request<ApiCommit>(`/repos/${repo}/commits/${sha}`);
    return row ? this.map(row) : null;
  }

  private map(row: ApiCommit): GithubCommit {
    const files: CommitFile[] = (row.files ?? [])
      .slice(0, MAX_LISTED_FILES)
      .map((f) => ({
        filename: f.filename,
        status: f.status,
        additions: f.additions,
        deletions: f.deletions,
        patch: f.patch
          ? f.patch.split('\n').slice(0, MAX_PATCH_LINES).join('\n')
          : // Read, but without a text diff (an image, a huge file): don't ask again.
            '',
      }));
    return {
      sha: row.sha,
      message: row.commit.message.slice(0, 1000),
      author: row.author?.login ?? row.commit.author?.name ?? 'unknown',
      authorAvatarUrl: row.author?.avatar_url ?? null,
      url: row.html_url,
      committedAt: new Date(row.commit.author?.date ?? Date.now()),
      files,
      additions:
        row.stats?.additions ?? files.reduce((s, f) => s + f.additions, 0),
      deletions:
        row.stats?.deletions ?? files.reduce((s, f) => s + f.deletions, 0),
    };
  }

  private async request<T>(path: string): Promise<T | null> {
    const token = this.config.get<string>('GITHUB_TOKEN');
    try {
      const response = await fetch(`https://api.github.com${path}`, {
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'PulseBoard',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) {
        this.logger.warn(`GitHub ${path} returned ${response.status}`);
        return null;
      }
      return (await response.json()) as T;
    } catch (error) {
      this.logger.warn(`GitHub request failed: ${errorMessage(error)}`);
      return null;
    }
  }
}
