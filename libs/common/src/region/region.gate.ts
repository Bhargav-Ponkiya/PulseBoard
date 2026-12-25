import { HttpException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { regionNotice, RegionVerdict, regionVerdict } from './region';

/** HTTP 451 Unavailable For Legal Reasons. */
const UNAVAILABLE_FOR_LEGAL_REASONS = 451;

/** Country vouched for by the website's proxy; set by visitorMiddleware, never by the browser. */
export interface VisitorRequest extends Request {
  visitorCountry?: string | null;
}

/** Applies the region rules, unless REGION_GATE=false (paid Gemini plan, or local development). */
@Injectable()
export class RegionGate {
  constructor(private readonly config: ConfigService) {}

  /** Verdict for a country that was already verified; null means unknown. */
  verdict(country: string | null | undefined): RegionVerdict {
    const verdict = regionVerdict(country);
    return this.config.get<boolean>('REGION_GATE') === false
      ? { ...verdict, live: true, reason: 'allowed' }
      : verdict;
  }

  /** Verdict for the person behind this request. */
  forRequest(req: VisitorRequest): RegionVerdict {
    return this.verdict(req.visitorCountry);
  }

  /** Throws a 451 with the plain explanation when AI is off for this person. */
  require(verdict: RegionVerdict): void {
    const notice = regionNotice(verdict);
    if (notice) throw new HttpException(notice, UNAVAILABLE_FOR_LEGAL_REASONS);
  }
}
