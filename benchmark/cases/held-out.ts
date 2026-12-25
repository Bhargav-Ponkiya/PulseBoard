import { BenchmarkCase, commit, error } from '../types';

/**
 * Incidents kept aside. Written before the ranking was changed and never used
 * to tune it: if you change the ranking because of one of these, move it to
 * the tuning set and write a new one.
 */
export const HELD_OUT_CASES: BenchmarkCase[] = [
  {
    id: 'H01',
    kind: 'clear',
    title: 'Java service dereferences an optional tax record',
    service: 'invoice-service',
    errors: [
      error(
        'java.lang.NullPointerException: Cannot invoke "TaxRecord.getRate()" because "tax" is null',
        'at com.acme.invoice.InvoiceService.total(InvoiceService.java:91)\n\tat com.acme.invoice.InvoiceController.show(InvoiceController.java:44)',
      ),
    ],
    commits: [
      commit('tax', 60, 'Use per-country tax records', {
        'src/main/java/com/acme/invoice/InvoiceService.java':
          '@@ -86,7 +86,8 @@ public class InvoiceService {\n-        BigDecimal rate = DEFAULT_RATE;\n+        TaxRecord tax = taxes.find(invoice.getCountry());\n+        BigDecimal rate = tax.getRate();',
      }),
      commit('health', 20, 'Add build info to the health endpoint', {
        'src/main/java/com/acme/ops/HealthController.java':
          '@@ -18,3 +18,4 @@\n+        body.put("build", build);',
      }),
    ],
    cause: 'tax',
    truth: 'Some countries have no tax record.',
  },
  {
    id: 'H02',
    kind: 'clear',
    title: 'Python module moved, one import left behind',
    service: 'scoring',
    errors: [
      error(
        "ModuleNotFoundError: No module named 'scoring.utils.dates'",
        'File "/srv/scoring/tasks/weekly.py", line 6, in <module>\n    from scoring.utils.dates import week_start',
      ),
    ],
    commits: [
      commit('move', 240, 'Move date helpers into scoring.common', {
        'scoring/utils/dates.py': null,
        'scoring/common/dates.py':
          '@@ -0,0 +1,4 @@\n+def week_start(day):\n+    return day - timedelta(days=day.weekday())',
      }),
      commit('weights', 35, 'Adjust score weights', {
        'scoring/model/weights.py':
          '@@ -2,2 +2,2 @@\n-RECENCY = 0.3\n+RECENCY = 0.4',
      }),
    ],
    cause: 'move',
    truth:
      'The weekly task still imports the old path and only runs once a week.',
  },
  {
    id: 'H03',
    kind: 'clear',
    title: 'Field removed from the GraphQL schema',
    service: 'graph',
    errors: [
      error(
        'GraphQLError: Cannot query field "avatarUrl" on type "User".',
        'at Object.Field (node_modules/graphql/validation/rules/FieldsOnCorrectTypeRule.js:51:13)',
        { count: 64 },
      ),
    ],
    commits: [
      commit('schema', 17, 'graph: group profile fields', {
        'src/schema/user.graphql':
          '@@ -4,7 +4,7 @@ type User {\n-  avatarUrl: String\n+  profile: Profile',
      }),
      commit('limits', 5, 'graph: raise the page size', {
        'src/resolvers/paging.ts':
          '@@ -2 +2 @@\n-const MAX = 50;\n+const MAX = 100;',
      }),
    ],
    cause: 'schema',
    truth: 'The mobile app still asks for avatarUrl.',
  },
  {
    id: 'H04',
    kind: 'clear',
    title: 'Session format changed while old sessions were alive',
    service: 'web',
    errors: [
      error(
        'SyntaxError: Unexpected token a in JSON at position 0',
        'at JSON.parse (<anonymous>)\n    at SessionStore.read (src/session/store.ts:29:17)\n    at authenticate (src/session/middleware.ts:14:30)',
      ),
    ],
    commits: [
      commit('json', 9, 'session: store data as JSON', {
        'src/session/store.ts':
          '@@ -25,7 +25,7 @@ export class SessionStore {\n-    return decode(raw);\n+    return JSON.parse(raw) as Session;',
      }),
      commit('hero', 31, 'landing: shorter headline', {
        'src/landing/hero.tsx':
          '@@ -6 +6 @@\n-  <h1>Everything you need</h1>\n+  <h1>Ship faster</h1>',
      }),
    ],
    cause: 'json',
    truth: 'Existing sessions are in the old encoding.',
  },
  {
    id: 'H05',
    kind: 'misleading',
    title: 'Dropped index makes queries time out hours later',
    service: 'orders-api',
    errors: [
      error(
        'QueryFailedError: canceling statement due to statement timeout',
        'at OrdersRepository.byCustomer (src/orders/orders.repository.ts:73:12)\n    at OrdersController.history (src/orders/orders.controller.ts:41:20)',
        { count: 30 },
      ),
    ],
    commits: [
      commit('index', 420, 'db: drop indexes nobody uses', {
        'migrations/0057_drop_indexes.sql':
          '@@ -0,0 +1,2 @@\n+DROP INDEX idx_orders_customer;\n+DROP INDEX idx_orders_note;',
      }),
      commit('label', 19, 'orders: rename the history tab', {
        'src/orders/history.view.ts':
          '@@ -3 +3 @@\n-  "History"\n+  "Past orders"',
      }),
    ],
    cause: 'index',
    truth: 'The customer index was used, and the evening load made it show.',
  },
  {
    id: 'H06',
    kind: 'misleading',
    title: 'Body limit lowered in configuration, blamed on the upload form',
    service: 'uploads',
    errors: [
      error(
        'PayloadTooLargeError: request entity too large',
        'at readStream (node_modules/raw-body/index.js:163:17)\n    at jsonParser (node_modules/body-parser/lib/types/json.js:88:5)',
        { count: 22 },
      ),
    ],
    commits: [
      commit('limit', 75, 'server: safer defaults', {
        'src/server/options.ts':
          '@@ -11,5 +11,5 @@\n-  json: { limit: "10mb" },\n+  json: { limit: "100kb" },',
      }),
      commit('form', 13, 'uploads: large drop area on the request form', {
        'src/uploads/form.tsx':
          '@@ -22,3 +22,4 @@\n+  className="drop-area large"',
      }),
    ],
    cause: 'limit',
    truth: 'Photos are sent as JSON and exceed 100 kB.',
  },
  {
    id: 'H07',
    kind: 'misleading',
    title: 'Slow regular expression blocks the event loop',
    service: 'signup',
    errors: [
      error(
        'Error: Request timed out after 30000ms',
        'at Timeout._onTimeout (src/http/timeout.ts:12:18)',
        {
          count: 15,
        },
      ),
    ],
    commits: [
      commit('email', 48, 'signup: stricter email check', {
        'src/signup/validate.ts':
          '@@ -7,3 +7,3 @@\n-const EMAIL = /@/;\n+const EMAIL = /^([a-z0-9]+[.-]?)+@([a-z0-9]+[.-]?)+$/;',
      }),
      commit('log', 21, 'http: log slow requests', {
        'src/http/logging.ts':
          '@@ -10,2 +10,4 @@\n+  if (ms > 1000) log.warn({ ms }, "slow request");',
      }),
    ],
    cause: 'email',
    truth: 'The expression backtracks for minutes on long addresses.',
  },
  {
    id: 'H08',
    kind: 'misleading',
    title: 'Written three days ago, merged just now',
    service: 'pricing',
    errors: [
      error(
        'TypeError: rule.applies is not a function',
        'at priceFor (src/pricing/rules.ts:37:16)\n    at PricingController.get (src/pricing/pricing.controller.ts:18:22)',
      ),
    ],
    commits: [
      commit('rules', 4400, 'pricing: load rules from the database', {
        'src/pricing/rules.ts':
          '@@ -30,6 +30,8 @@ export async function priceFor(item: Item) {\n+  const rules = await db.rules.all();\n+  const rule = rules.find((r) => r.applies(item));',
      }),
      commit('currency', 26, 'pricing: show the currency code', {
        'src/pricing/format.ts':
          '@@ -4 +4 @@\n-  return `${value}`;\n+  return `${value} ${code}`;',
      }),
    ],
    cause: 'rules',
    truth:
      'The branch was merged minutes before. Git keeps the time the commit was written.',
  },
  {
    id: 'H09',
    kind: 'misleading',
    title: 'Two commits to the same file within an hour',
    service: 'bookings',
    errors: [
      error(
        'Error: Slot 14:30 is outside opening hours',
        'at assertOpen (src/bookings/slots.ts:58:11)\n    at reserve (src/bookings/slots.ts:97:3)',
      ),
    ],
    commits: [
      commit('utc', 52, 'bookings: store times in UTC', {
        'src/bookings/slots.ts':
          '@@ -52,8 +52,8 @@ function assertOpen(slot: Date) {\n-  const hour = slot.getHours();\n+  const hour = slot.getUTCHours();\n   if (hour < OPEN || hour >= CLOSE)',
      }),
      commit('note', 7, 'bookings: optional note', {
        'src/bookings/slots.ts':
          '@@ -140,3 +140,4 @@ export interface Booking {\n+  note?: string;',
      }),
    ],
    cause: 'utc',
    truth: 'Opening hours are in local time.',
  },
  {
    id: 'H10',
    kind: 'clear',
    title: 'Major upgrade of the HTTP library',
    service: 'integrations',
    errors: [
      error(
        'TypeError: got.get is not a function',
        'at fetchContacts (src/crm/contacts.ts:16:25)\n    at SyncJob.run (src/crm/sync.job.ts:33:11)',
      ),
    ],
    commits: [
      commit('upgrade', 110, 'build: upgrade got to 14', {
        'package.json':
          '@@ -18,3 +18,3 @@\n-    "got": "^11.8.6",\n+    "got": "^14.4.0",',
        'package-lock.json': null,
      }),
      commit('crm', 45, 'crm: rename a column header', {
        'src/crm/table.tsx': '@@ -12 +12 @@\n-  "Mail"\n+  "Email"',
      }),
    ],
    cause: 'upgrade',
    truth: 'Version 14 has no CommonJS default export.',
  },
  {
    id: 'H11',
    kind: 'clear',
    title: 'Ruby presenter calls a method that was renamed',
    service: 'storefront',
    errors: [
      error(
        "NoMethodError: undefined method `display_price' for #<Product id: 881>",
        "app/presenters/product_presenter.rb:27:in `price_label'\napp/views/products/show.html.erb:14",
      ),
    ],
    commits: [
      commit('money', 33, 'Product: formatted_price replaces display_price', {
        'app/models/product.rb':
          '@@ -40,5 +40,5 @@ class Product\n-  def display_price\n+  def formatted_price',
      }),
      commit('cart', 12, 'Cart: remember the last coupon', {
        'app/models/cart.rb': '@@ -11,2 +11,3 @@\n+  attribute :last_coupon',
      }),
    ],
    cause: 'money',
    truth: 'The presenter was not updated.',
  },
  {
    id: 'H12',
    kind: 'misleading',
    title: 'Publisher uses a new queue name, the consumer does not',
    service: 'mailer',
    errors: [
      error(
        'Error: Message returned: NO_ROUTE for routing key "mail.outbound"',
        'at Channel.onReturn (src/broker/channel.ts:83:13)',
      ),
    ],
    commits: [
      commit('queue', 160, 'mail: consistent queue names', {
        'src/mail/publisher.ts':
          '@@ -5 +5 @@\n-const KEY = "email.send";\n+const KEY = "mail.outbound";',
      }),
      commit('broker', 24, 'broker: close channels on shutdown', {
        'src/broker/shutdown.ts': '@@ -6,2 +6,3 @@\n+  await channel.close();',
      }),
    ],
    cause: 'queue',
    truth: 'Nothing is bound to the new key.',
  },
  {
    id: 'H13',
    kind: 'no-culprit',
    title: 'Name lookup fails, right after a commit to the mail client',
    service: 'mailer',
    errors: [
      error(
        'Error: getaddrinfo ENOTFOUND api.mail.example',
        'at GetAddrInfoReqWrap.onlookup [as oncomplete] (node:dns:109:26)\n    at MailClient.send (src/mail/client.ts:48:20)',
        { count: 55 },
      ),
    ],
    commits: [
      commit('wording', 10, 'mail: clearer log messages', {
        'src/mail/client.ts':
          '@@ -60,3 +60,3 @@\n-    log.info("ok");\n+    log.info("mail accepted");',
      }),
    ],
    cause: null,
    truth: 'The mail provider’s DNS was down.',
  },
  {
    id: 'H14',
    kind: 'no-culprit',
    title: 'A third-party API key was revoked',
    service: 'weather-widget',
    errors: [
      error(
        'Error: 401 Unauthorized: invalid API key',
        'at forecast (src/weather/forecast.ts:22:11)\n    at WidgetController.get (src/widget/widget.controller.ts:15:20)',
        { count: 70 },
      ),
    ],
    commits: [
      commit('units', 58, 'weather: show wind in km/h', {
        'src/weather/units.ts':
          '@@ -1,2 +1,3 @@\n+export const kmh = (ms: number) => ms * 3.6;',
      }),
      commit('theme', 14, 'widget: dark theme', {
        'src/widget/theme.css': '@@ -1 +1,4 @@\n+.dark { background: #111; }',
      }),
    ],
    cause: null,
    truth: 'The provider rotated keys after a warning email nobody read.',
  },
  {
    id: 'H15',
    kind: 'no-culprit',
    title: 'Another process on the host used all the memory',
    service: 'reports',
    errors: [
      error('Worker terminated by signal SIGKILL (out of memory)', null, {
        count: 5,
      }),
    ],
    commits: [
      commit('title', 18, 'reports: add a title to the worker page', {
        'src/reports/page.tsx': '@@ -3 +3,2 @@\n+  <h1>Reports</h1>',
      }),
    ],
    cause: null,
    truth: 'A backup job ran on the same machine.',
  },
  {
    id: 'H16',
    kind: 'no-culprit',
    title: 'Deadlocks during a sale, after a comment was added to that file',
    service: 'stock',
    errors: [
      error(
        'QueryFailedError: deadlock detected',
        'at StockRepository.reserve (src/stock/stock.repository.ts:66:9)\n    at StockService.reserve (src/stock/stock.service.ts:30:16)',
        { count: 18 },
      ),
    ],
    commits: [
      commit('comment', 27, 'stock: explain the reserve query', {
        'src/stock/stock.repository.ts':
          '@@ -60,4 +60,6 @@ export class StockRepository {\n+  // Rows are locked in the order the cart lists them.\n+  // See the notes on reservations.',
      }),
    ],
    cause: null,
    truth:
      'The lock order was always wrong; the sale brought enough traffic to show it. The commit only adds a comment.',
  },
  {
    id: 'H17',
    kind: 'no-culprit',
    title: 'Free database plan is full',
    service: 'events-api',
    errors: [
      error(
        'MongoServerError: you are over your space quota, using 512 MB of 512 MB',
        'at EventsService.save (src/events/events.service.ts:25:5)',
        { count: 120 },
      ),
    ],
    commits: [
      commit('filter', 36, 'events: filter by type', {
        'src/events/filter.ts':
          '@@ -0,0 +1,3 @@\n+export const byType = (t: string) => ({ type: t });',
      }),
      commit('icons', 6, 'events: new icons using sprites', {
        'src/events/icons.tsx': null,
      }),
    ],
    cause: null,
    truth: 'The plan’s storage ran out after months of events.',
  },
  {
    id: 'H18',
    kind: 'no-culprit',
    title: 'A partner sends malformed webhooks',
    service: 'webhooks',
    errors: [
      error(
        'ValidationError: "occurredAt" must be a valid ISO 8601 date',
        'at validate (src/webhooks/validate.ts:19:9)\n    at WebhooksController.receive (src/webhooks/webhooks.controller.ts:27:5)',
        { count: 33 },
      ),
    ],
    commits: [
      commit('partner', 1500, 'webhooks: accept a second partner', {
        'src/webhooks/partners.ts': '@@ -2,2 +2,3 @@\n+  "northwind",',
      }),
      commit('copy', 90, 'settings: explain webhooks', {
        'src/settings/webhooks-help.tsx':
          '@@ -4,2 +4,3 @@\n+  <p>Webhooks tell you when something occurred.</p>',
      }),
    ],
    cause: null,
    truth: 'The first partner released a bug on their side.',
  },
];
