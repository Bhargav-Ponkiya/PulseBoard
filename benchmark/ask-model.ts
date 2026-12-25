import { ConfigService } from '@nestjs/config';
import { config as loadSettings } from 'dotenv';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import Redis from 'ioredis';
import { join } from 'path';
import { setTimeout as sleep } from 'timers/promises';
import { AiService } from '@app/ai';
import { RegionGate, regionNotice } from '@app/common';
import { rankCase } from './evaluate';
import { ALL_CASES } from './cases';
import { questionId, reportInput, SavedAnswers } from './reports';

export const ANSWERS_FILE = join(__dirname, 'ai-answers.json');
/** The model PulseBoard asks first in production. */
const MODEL = 'gemini-flash-lite-latest';
/** Free Gemini models allow few requests a minute. */
const PAUSE_MS = 6000;

/** Stands in for Redis, which only holds the daily limits here: a run is one call per case. */
const noLimits = {
  multi: () => {
    const chain = {
      incr: () => chain,
      expire: () => chain,
      exec: () => Promise.resolve([[null, 1]]),
    };
    return chain;
  },
} as unknown as Redis;

/**
 * Asks the real model for a report on every case whose saved answer is missing
 * or out of date, and saves it: `npm run benchmark:ai -- --country=IN`, with the
 * country you are in, because Gemini's free plan isn't allowed everywhere.
 * Add --all to ask again for every case.
 */
async function main(): Promise<void> {
  const country = process.argv
    .find((a) => a.startsWith('--country='))
    ?.slice('--country='.length);
  loadSettings({ quiet: true });
  // One model, no fallback: the published numbers have to be about one thing.
  const settings: Record<string, unknown> = {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_RCA_MODELS: MODEL,
    AI_RCA_DAILY_LIMIT: 1000,
  };
  const config = {
    get: (key: string, fallback?: unknown) => settings[key] ?? fallback,
  } as unknown as ConfigService;
  const region = new RegionGate(config).verdict(country);
  if (!region.live)
    throw new Error(`${regionNotice(region)} Pass --country=XX.`);
  const ai = new AiService(config, noLimits);

  const saved: SavedAnswers = existsSync(ANSWERS_FILE)
    ? (JSON.parse(readFileSync(ANSWERS_FILE, 'utf8')) as SavedAnswers)
    : { model: '', writtenOn: '', answers: {} };
  if (process.argv.includes('--all')) saved.answers = {};

  for (const item of ALL_CASES) {
    const input = reportInput(rankCase(item));
    const asked = questionId(input);
    if (saved.answers[item.id]?.asked === asked) continue;
    const ask = () => ai.generateRca(input, { demo: false, region });
    let result = await ask();
    // Free models are refused at busy times; that says nothing about accuracy.
    for (let retry = 1; result.status === 'failed' && retry <= 5; retry++) {
      await sleep(retry * 20_000);
      result = await ask();
    }
    if (result.status !== 'ready')
      throw new Error(
        `${item.id}: ${result.status === 'failed' ? result.error : result.reason}`,
      );
    saved.model = result.model;
    saved.writtenOn = new Date().toISOString().slice(0, 10);
    saved.answers[item.id] = { asked, report: result.unchecked };
    writeFileSync(ANSWERS_FILE, `${JSON.stringify(saved, null, 2)}\n`);
    console.log(`${item.id} answered in ${result.latencyMs} ms`);
    await sleep(PAUSE_MS);
  }
  console.log('Saved. Now run: npm run benchmark -- --write');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
