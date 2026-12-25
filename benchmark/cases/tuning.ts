import { BenchmarkCase, commit, error } from '../types';

/** Incidents the ranking may be tuned on. */
export const TUNING_CASES: BenchmarkCase[] = [
  {
    id: 'T01',
    kind: 'clear',
    title: 'Shipping quote reads a field that is not always there',
    service: 'checkout-api',
    errors: [
      error(
        "TypeError: Cannot read properties of undefined (reading 'zone')",
        'at quoteShipping (src/shipping/quote.ts:31:28)\n    at CheckoutService.summary (src/checkout/checkout.service.ts:77:20)',
      ),
    ],
    commits: [
      commit('banner', 95, 'home: new winter banner', {
        'src/home/banner.tsx':
          '@@ -4,3 +4,3 @@\n-  title="Autumn"\n+  title="Winter"',
      }),
      commit('zones', 14, 'shipping: price by delivery zone', {
        'src/shipping/quote.ts':
          '@@ -27,7 +27,8 @@ export function quoteShipping(address: Address) {\n-  const rate = RATES.standard;\n+  // Zones come from the address book\n+  const rate = RATES[address.region.zone];\n   return rate * weight;',
      }),
    ],
    cause: 'zones',
    truth: 'Guest addresses have no region, so address.region.zone throws.',
  },
  {
    id: 'T02',
    kind: 'clear',
    title: 'Python serializer still expects the old field name',
    service: 'orders-api',
    errors: [
      error(
        "KeyError: 'customer_email'",
        'File "app/orders/serializers.py", line 58, in to_dict\n    File "app/orders/views.py", line 112, in list_orders',
      ),
    ],
    commits: [
      commit('contact', 35, 'orders: move customer_email into contact', {
        'app/orders/models.py':
          '@@ -20,7 +20,7 @@ class Order:\n-        "customer_email": self.email,\n+        "contact": {"email": self.email},',
      }),
      commit('logo', 12, 'emails: use the new logo', {
        'app/emails/templates/base.html':
          '@@ -8 +8 @@\n-<img src="old.png">\n+<img src="new.png">',
      }),
    ],
    cause: 'contact',
    truth:
      'The model stopped returning customer_email; the serializer still reads it.',
  },
  {
    id: 'T03',
    kind: 'clear',
    title: 'Migration dropped a column that is still queried',
    service: 'orders-api',
    errors: [
      error(
        'QueryFailedError: column order.coupon_code does not exist',
        'at PostgresQueryRunner.query (node_modules/typeorm/driver/postgres/PostgresQueryRunner.js:219:19)\n    at OrdersRepository.findRecent (src/orders/orders.repository.ts:40:12)',
      ),
    ],
    commits: [
      commit('drop', 22, 'db: remove unused columns', {
        'migrations/0042_cleanup.sql':
          '@@ -0,0 +1,2 @@\n+ALTER TABLE "order" DROP COLUMN coupon_code;\n+ALTER TABLE "order" DROP COLUMN legacy_id;',
      }),
      commit('avatar', 9, 'profile: round avatars', {
        'src/profile/avatar.css': '@@ -1,2 +1,3 @@\n+  border-radius: 50%;',
      }),
    ],
    cause: 'drop',
    truth: 'coupon_code was not unused.',
  },
  {
    id: 'T04',
    kind: 'clear',
    title: 'A runtime package was moved to devDependencies',
    service: 'media-worker',
    errors: [
      error(
        "Error: Cannot find module 'sharp'\nRequire stack:\n- /app/dist/images/resize.js",
        'at Module._resolveFilename (node:internal/modules/cjs/loader:1212:15)\n    at Object.<anonymous> (/app/dist/images/resize.js:3:17)',
      ),
    ],
    commits: [
      commit('deps', 18, 'chore: tidy dependencies', {
        'package.json':
          '@@ -22,7 +22,6 @@\n-    "sharp": "^0.33.0",\n@@ -41,6 +40,7 @@ "devDependencies": {\n+    "sharp": "^0.33.0",',
        'package-lock.json': null,
      }),
      commit('queue', 200, 'worker: log queue depth', {
        'src/queue/consumer.ts':
          '@@ -15,4 +15,5 @@\n+  logger.info({ depth });',
      }),
    ],
    cause: 'deps',
    truth: 'Production installs skip devDependencies.',
  },
  {
    id: 'T05',
    kind: 'clear',
    title: 'Environment variable renamed in code but not on the host',
    service: 'auth-api',
    errors: [
      error(
        'Error: SESSION_SIGNING_KEY is required',
        'at readConfig (src/config/env.ts:19:11)\n    at bootstrap (src/main.ts:12:18)',
      ),
    ],
    commits: [
      commit('rename', 6, 'config: clearer secret names', {
        'src/config/env.ts':
          '@@ -15,7 +15,7 @@ export function readConfig() {\n-  signingKey: must("JWT_SECRET"),\n+  signingKey: must("SESSION_SIGNING_KEY"),',
      }),
      commit('copy', 3, 'login: friendlier wording', {
        'src/login/login.view.ts':
          '@@ -9 +9 @@\n-  "Sign in"\n+  "Welcome back"',
      }),
    ],
    cause: 'rename',
    truth: 'The host still sets JWT_SECRET.',
  },
  {
    id: 'T06',
    kind: 'clear',
    title: 'Stack trace shows compiled files',
    service: 'reports-api',
    errors: [
      error(
        'RangeError: Invalid time value',
        'at Date.toISOString (<anonymous>)\n    at periodOf (/app/dist/reports/period.js:14:22)\n    at ReportsController.monthly (/app/dist/reports/reports.controller.js:52:30)',
      ),
    ],
    commits: [
      commit('period', 50, 'reports: accept custom ranges', {
        'src/reports/period.ts':
          '@@ -8,6 +8,8 @@ export function periodOf(q: Query) {\n+  const from = new Date(q.from);\n+  const to = new Date(q.to);',
      }),
      commit('export', 25, 'exports: add tab-separated format', {
        'src/exports/tsv.ts':
          '@@ -0,0 +1,8 @@\n+export function toTsv(rows: Row[]) {',
      }),
    ],
    cause: 'period',
    truth: 'Requests without a range now build an invalid date.',
  },
  {
    id: 'T07',
    kind: 'clear',
    title: 'Go handler uses a client that is never created',
    service: 'inventory',
    errors: [
      error(
        'panic: runtime error: invalid memory address or nil pointer dereference',
        'goroutine 41 [running]:\ninventory/internal/stock.(*Service).Reserve(0x0)\n\t/build/internal/stock/reserve.go:63 +0x1d\ninventory/internal/http.reserveHandler()\n\t/build/internal/http/routes.go:88 +0x95',
      ),
    ],
    commits: [
      commit('lock', 40, 'stock: lock items through redis', {
        'internal/stock/reserve.go':
          '@@ -58,6 +58,9 @@ func (s *Service) Reserve(id string) error {\n+\tif err := s.locks.Acquire(id); err != nil {\n+\t\treturn err\n+\t}',
      }),
      commit('ci', 5, 'ci: cache go modules', {
        '.github/workflows/ci.yml': '@@ -12,3 +12,5 @@\n+          cache: true',
      }),
    ],
    cause: 'lock',
    truth: 'The locks field is nil outside tests.',
  },
  {
    id: 'T08',
    kind: 'misleading',
    title: 'Docs commit minutes before, real cause five hours earlier',
    service: 'catalog-api',
    errors: [
      error(
        'TypeError: categories.map is not a function',
        'at renderTree (src/catalog/tree.ts:24:21)\n    at CatalogController.tree (src/catalog/catalog.controller.ts:33:12)',
      ),
    ],
    commits: [
      commit('cache', 300, 'catalog: cache category tree for 5 hours', {
        'src/catalog/tree.ts':
          '@@ -18,6 +18,9 @@ export async function renderTree() {\n+  const cached = await redis.get("tree");\n+  const categories = cached ?? (await load());',
      }),
      commit('docs', 2, 'docs: describe the catalog categories map', {
        'docs/catalog.md':
          '@@ -1,3 +1,9 @@\n+## Categories\n+The map of categories is rendered as a tree.',
      }),
    ],
    cause: 'cache',
    truth:
      'The cached value is a string, which only shows once the cache is warm.',
  },
  {
    id: 'T09',
    kind: 'misleading',
    title: 'A newer commit sits next to the failing file',
    service: 'billing-api',
    errors: [
      error(
        'Error: Invoice total must be an integer',
        'at assertCents (src/billing/invoice.ts:88:13)\n    at closeInvoice (src/billing/invoice.ts:112:3)',
      ),
    ],
    commits: [
      commit('proration', 170, 'billing: prorate mid-month upgrades', {
        'src/billing/invoice.ts':
          '@@ -104,7 +104,8 @@ export function closeInvoice(lines: Line[]) {\n-  const total = sum(lines);\n+  const total = sum(lines) * remainingShare(now);\n   assertCents(total);',
      }),
      commit('pdf', 11, 'billing: larger logo on the PDF', {
        'src/billing/pdf.ts': '@@ -30,3 +30,3 @@\n-  logo(80);\n+  logo(120);',
      }),
    ],
    cause: 'proration',
    truth: 'Prorating produces fractions of a cent.',
  },
  {
    id: 'T10',
    kind: 'misleading',
    title: 'The failing file was touched far from the failing line',
    service: 'search-api',
    errors: [
      error(
        "TypeError: Cannot destructure property 'terms' of 'parseQuery(...)' as it is null",
        'at search (src/search/search.service.ts:142:11)\n    at SearchController.get (src/search/search.controller.ts:21:16)',
      ),
    ],
    commits: [
      commit('parser', 65, 'query: return null for blank input', {
        'src/query/parse-query.ts':
          '@@ -10,6 +10,7 @@ export function parseQuery(raw: string) {\n+  if (!raw.trim()) return null;\n   const terms = raw.split(/\\s+/);',
      }),
      commit('comment', 8, 'search: fix a typo in a comment', {
        'src/search/search.service.ts':
          '@@ -3,5 +3,5 @@\n-// Serch entry point\n+// Search entry point',
      }),
    ],
    cause: 'parser',
    truth: 'parseQuery now returns null and the caller does not expect it.',
  },
  {
    id: 'T11',
    kind: 'misleading',
    title: 'A formatting sweep touched the failing file too',
    service: 'notifications',
    errors: [
      error(
        'Error: Template "welcome_v2" not found',
        'at loadTemplate (src/templates/loader.ts:17:11)\n    at sendWelcome (src/welcome/welcome.ts:29:22)',
      ),
    ],
    commits: [
      commit('template', 130, 'welcome: use the new template', {
        'src/welcome/welcome.ts':
          '@@ -26,7 +26,7 @@ export async function sendWelcome(user: User) {\n-  const html = await loadTemplate("welcome");\n+  const html = await loadTemplate("welcome_v2");',
      }),
      commit('format', 20, 'style: run prettier', {
        'src/templates/loader.ts':
          '@@ -1,4 +1,4 @@\n-import fs from "fs"\n+import fs from \'fs\';',
        'src/welcome/index.ts':
          '@@ -1 +1 @@\n-export * from "./welcome"\n+export * from \'./welcome\';',
        'src/sms/sms.ts':
          '@@ -1 +1 @@\n-import a from "a"\n+import a from \'a\';',
        'src/push/push.ts':
          '@@ -1 +1 @@\n-import a from "a"\n+import a from \'a\';',
      }),
    ],
    cause: 'template',
    truth: 'The new template was never uploaded.',
  },
  {
    id: 'T12',
    kind: 'misleading',
    title: 'Memory leak shipped the day before',
    service: 'gateway',
    errors: [
      error(
        'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
        null,
        { count: 6 },
      ),
    ],
    commits: [
      commit(
        'audit',
        1260,
        'gateway: keep recent requests for the audit view',
        {
          'src/audit/recent.ts':
            '@@ -0,0 +1,6 @@\n+const recent: Request[] = [];\n+export const remember = (r: Request) => recent.push(r);',
        },
      ),
      commit('header', 25, 'gateway: send a request id header', {
        'src/http/headers.ts':
          '@@ -12,3 +12,4 @@\n+  res.setHeader("x-request-id", id);',
      }),
    ],
    cause: 'audit',
    truth:
      'The list of recent requests is never trimmed. The crash carries no trace of it.',
  },
  {
    id: 'T13',
    kind: 'misleading',
    title: 'A test-only commit repeats the words of the error',
    service: 'accounts-api',
    errors: [
      error(
        'Error: Password reset token has expired',
        'at verifyReset (src/accounts/reset.ts:45:11)\n    at AccountsController.reset (src/accounts/accounts.controller.ts:80:9)',
      ),
    ],
    commits: [
      commit('ttl', 80, 'accounts: shorten reset links', {
        'src/accounts/constants.ts':
          '@@ -3,3 +3,3 @@\n-export const RESET_TTL_SECONDS = 3600;\n+export const RESET_TTL_SECONDS = 60;',
      }),
      commit('test', 10, 'test: password reset token has expired', {
        'test/accounts/reset.spec.ts':
          '@@ -20,3 +20,9 @@\n+it("rejects an expired password reset token", () => {',
      }),
    ],
    cause: 'ttl',
    truth: 'Links now expire before the email is read.',
  },
  {
    id: 'T14',
    kind: 'misleading',
    title: 'Nightly job runs code merged that morning',
    service: 'ledger-worker',
    errors: [
      error(
        'Error: duplicate key value violates unique constraint "statement_period_key"',
        'at StatementJob.run (src/jobs/statement.job.ts:54:7)',
        { count: 40 },
      ),
    ],
    commits: [
      commit('statement', 780, 'jobs: write one statement per currency', {
        'src/jobs/statement.job.ts':
          '@@ -48,7 +48,10 @@ export class StatementJob {\n-    await this.insert(period, totals);\n+    for (const currency of currencies) {\n+      await this.insert(period, totals[currency]);\n+    }',
      }),
      commit('dash', 30, 'dashboard: show key figures first', {
        'src/dashboard/figures.ts':
          '@@ -7,2 +7,2 @@\n-  return figures;\n+  return figures.sort(byKey);',
      }),
    ],
    cause: 'statement',
    truth: 'The unique key does not include the currency.',
  },
  {
    id: 'T15',
    kind: 'misleading',
    title: 'Rounding helper breaks payments far away',
    service: 'payments',
    errors: [
      error(
        'PaymentProviderError: 400 amount: must be a whole number of minor units',
        'at ProviderClient.charge (src/provider/client.ts:71:13)\n    at PaymentsService.pay (src/payments/payments.service.ts:39:18)',
      ),
    ],
    commits: [
      commit('money', 55, 'shared: stop rounding in the money helper', {
        'src/shared/money.ts':
          '@@ -5,5 +5,5 @@ export function toMinorUnits(value: number) {\n-  return Math.round(value * 100);\n+  return value * 100;',
      }),
      commit('retry', 15, 'provider: retry on network errors', {
        'src/provider/retry.ts':
          '@@ -8,3 +8,5 @@\n+  if (isNetworkError(e)) return again();',
      }),
    ],
    cause: 'money',
    truth: '19.99 * 100 is 1998.9999999999998.',
  },
  {
    id: 'T16',
    kind: 'clear',
    title: 'Reverting a commit brought an old bug back',
    service: 'chat-api',
    errors: [
      error(
        'Error: write after end',
        'at Socket.send (src/chat/socket.ts:66:10)\n    at Room.broadcast (src/chat/room.ts:31:12)',
      ),
    ],
    commits: [
      commit('revert', 28, 'Revert "chat: skip closed sockets"', {
        'src/chat/socket.ts':
          '@@ -63,7 +63,6 @@ export class Socket {\n-    if (this.closed) return;\n     this.stream.write(message);',
      }),
      commit('emoji', 90, 'chat: more emoji', {
        'src/chat/emoji.ts': '@@ -1,2 +1,3 @@\n+  tada: "x",',
      }),
    ],
    cause: 'revert',
    truth: 'The reverted commit was a fix.',
  },
  {
    id: 'T17',
    kind: 'no-culprit',
    title: 'Payment provider is down',
    service: 'checkout-api',
    errors: [
      error(
        'Error: 503 Service Unavailable from api.payments.example',
        'at ProviderClient.request (src/provider/client.ts:44:13)\n    at CheckoutService.pay (src/checkout/checkout.service.ts:120:9)',
        { count: 90 },
      ),
    ],
    commits: [
      commit('footer', 7, 'web: update footer links', {
        'src/web/footer.tsx': '@@ -10 +10 @@\n-  Jobs\n+  Careers',
      }),
      commit('sizes', 55, 'catalog: show size guide', {
        'src/catalog/sizes.ts':
          '@@ -0,0 +1,3 @@\n+export const SIZES = ["S", "M", "L"];',
      }),
    ],
    cause: null,
    truth: 'The provider had an outage.',
  },
  {
    id: 'T18',
    kind: 'no-culprit',
    title: 'Disk is full',
    service: 'uploads',
    errors: [
      error(
        "Error: ENOSPC: no space left on device, write '/data/uploads/tmp-8841'",
        'at async saveUpload (src/uploads/save.ts:37:5)',
      ),
    ],
    commits: [
      commit('types', 33, 'uploads: allow HEIC images', {
        'src/uploads/types.ts': '@@ -3,3 +3,4 @@\n+  "image/heic",',
      }),
    ],
    cause: null,
    truth: 'Months of files filled the disk.',
  },
  {
    id: 'T19',
    kind: 'no-culprit',
    title: 'Database refuses connections during maintenance',
    service: 'orders-api',
    errors: [
      error(
        'Error: connect ECONNREFUSED 10.0.3.12:5432',
        'at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1555:16)',
        { count: 200 },
      ),
    ],
    commits: [
      commit('sort', 12, 'orders: sort by newest', {
        'src/orders/list.ts':
          '@@ -14 +14 @@\n-  order: "asc"\n+  order: "desc"',
      }),
      commit('readme', 40, 'docs: explain how to connect to the database', {
        'README.md': '@@ -30,2 +30,5 @@\n+Connect with psql on port 5432.',
      }),
    ],
    cause: null,
    truth: 'The host restarted the database for an update.',
  },
  {
    id: 'T20',
    kind: 'no-culprit',
    title: 'A partner certificate expired',
    service: 'partner-sync',
    errors: [
      error(
        'Error: certificate has expired',
        'at TLSSocket.onConnectSecure (node:_tls_wrap:1674:34)\n    at PartnerClient.fetch (src/partners/client.ts:25:20)',
      ),
    ],
    commits: [
      commit('names', 45, 'partners: show the display name', {
        'src/partners/view.ts':
          '@@ -5 +5 @@\n-  partner.id\n+  partner.displayName',
      }),
    ],
    cause: null,
    truth: 'The partner forgot to renew it.',
  },
  {
    id: 'T21',
    kind: 'no-culprit',
    title:
      'Customer uploads a broken file, right after a commit to that module',
    service: 'imports',
    errors: [
      error(
        'CsvError: Invalid record length on line 4012: expected 9 columns, got 3',
        'at parseRows (src/imports/csv.ts:52:15)\n    at ImportJob.run (src/imports/import.job.ts:28:22)',
        { count: 8 },
      ),
    ],
    commits: [
      commit('progress', 16, 'imports: show progress while importing', {
        'src/imports/csv.ts':
          '@@ -9,3 +9,4 @@\n+export type OnProgress = (done: number) => void;',
        'src/imports/progress.tsx':
          '@@ -0,0 +1,5 @@\n+export function Progress({ done }: Props) {',
      }),
    ],
    cause: null,
    truth: 'The file was cut off by the customer’s export tool.',
  },
  {
    id: 'T22',
    kind: 'no-culprit',
    title: 'A crawler exhausts the maps quota',
    service: 'stores-api',
    errors: [
      error(
        'Error: 429 Too Many Requests: daily quota exceeded for maps.example',
        'at geocode (src/geo/geocode.ts:33:11)\n    at StoresController.near (src/stores/stores.controller.ts:47:15)',
        { count: 300 },
      ),
    ],
    commits: [
      commit('hours', 100, 'stores: show opening hours', {
        'src/stores/hours.ts':
          '@@ -0,0 +1,4 @@\n+export const isOpen = (h: Hours) => h.open;',
      }),
      commit('icons', 4, 'web: new icons', {
        'src/web/icons.tsx': null,
      }),
    ],
    cause: null,
    truth: 'Traffic from one crawler used up the day’s quota.',
  },
  {
    id: 'T23',
    kind: 'no-culprit',
    title: 'The commit arrived after the errors had started',
    service: 'feeds',
    errors: [
      error(
        'SyntaxError: Unexpected token < in JSON at position 0',
        'at JSON.parse (<anonymous>)\n    at readFeed (src/feeds/read-feed.ts:18:23)',
        { count: 25, firstSeen: 12 },
      ),
    ],
    commits: [
      commit('guard', 3, 'feeds: log the feed address on failure', {
        'src/feeds/read-feed.ts':
          '@@ -15,5 +15,6 @@ export async function readFeed(url: string) {\n+  log.warn({ url });\n   return JSON.parse(body);',
      }),
    ],
    cause: null,
    truth:
      'The feed began returning an HTML page. The commit was a first attempt to investigate.',
  },
  {
    id: 'T24',
    kind: 'no-culprit',
    title: 'Nothing was deployed for days',
    service: 'thumbnails',
    errors: [
      error(
        'Error: Input buffer contains unsupported image format',
        'at resize (src/thumbs/resize.ts:20:9)',
      ),
    ],
    commits: [],
    cause: null,
    truth: 'A user uploaded a damaged image and retried.',
  },
];
