/**
 * Where AI features may run. Reports and embeddings use Gemini's free tier, and
 * Google's terms (https://ai.google.dev/gemini-api/terms) limit it twice:
 *  - an app may be offered only in Google's available regions, and
 *  - users in the EEA, Switzerland and the UK need a paid plan.
 * Everyone else gets the code-ranked evidence and saved demo reports. An
 * unknown country counts as not allowed.
 */
const codes = (list: string): ReadonlySet<string> =>
  new Set(list.trim().split(/\s+/));

/**
 * EEA, Switzerland and the UK, plus their territories with an own country code
 * that belong to the EU or are close enough to be treated the same.
 */
const PAID_ONLY_COUNTRIES = codes(`
  AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE
  IS LI NO CH GB
  AX GF GP MF MQ RE YT GG GI IM JE SJ
`);

/** Google's available regions (https://ai.google.dev/gemini-api/docs/available-regions), minus the list above. */
const LIVE_COUNTRIES = codes(`
  AD AE AG AI AL AM AO AQ AR AS AU AW AZ BA BB BD BF BH BI BJ BL BM BN BO BQ BR BS BT BW BZ CA CC CD CF CG CI CK CL CM
  CO CR CV CW CX DJ DM DO DZ EC EG EH ER ET FJ FK FM FO GA GD GE GH GL GM GN GQ GS GT GU GW GY HM HN HT ID IL IN IO
  IQ JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LK LR LS LY MA MC MD ME MG MH MK ML MN MP MR MS MU MV MW MX MY
  MZ NA NC NE NF NG NI NP NR NU NZ OM PA PE PG PH PK PM PN PR PS PW PY QA RS RW SA SB SC SD SG SH SL SM SN SO SR SS
  ST SV SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE ZA ZM ZW
`);

export type RegionReason = 'allowed' | 'paid_only' | 'unavailable' | 'unknown';

export interface RegionVerdict {
  /** ISO 3166-1 alpha-2 code, or null when it could not be determined. */
  country: string | null;
  /** Whether a model may be called on this person's behalf. */
  live: boolean;
  reason: RegionReason;
}

/** Normalises a country code; null for anything that is not one (XX and T1 are CDN placeholders). */
export function parseCountry(value: unknown): string | null {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{2}$/.test(code) && code !== 'XX' ? code : null;
}

/** Decides whether AI may run for someone in this country. */
export function regionVerdict(value: unknown): RegionVerdict {
  const country = parseCountry(value);
  if (!country) return { country, live: false, reason: 'unknown' };
  if (PAID_ONLY_COUNTRIES.has(country))
    return { country, live: false, reason: 'paid_only' };
  if (LIVE_COUNTRIES.has(country))
    return { country, live: true, reason: 'allowed' };
  return { country, live: false, reason: 'unavailable' };
}

const WHY: Record<Exclude<RegionReason, 'allowed'>, string> = {
  paid_only:
    'AI is off in your region: Google’s free AI plan can’t serve the EEA, UK or Switzerland.',
  unavailable:
    'AI is off in your region: Google’s AI service isn’t offered there.',
  unknown:
    'AI is off: we couldn’t tell your country, and Google’s free AI plan isn’t allowed everywhere.',
};

/** The one plain line that says why AI is off, or null when it is on. */
export function regionNotice(verdict: RegionVerdict): string | null {
  return verdict.live || verdict.reason === 'allowed'
    ? null
    : WHY[verdict.reason];
}
