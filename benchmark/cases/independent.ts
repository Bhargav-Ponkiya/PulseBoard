import { BenchmarkCase, commit, error } from '../types';

/**
 * Incidents written by an independent AI reviewer before it had seen the
 * ranking or the other cases. Never used for tuning, and not edited since.
 */
export const INDEPENDENT_CASES: BenchmarkCase[] = [
  {
    id: 'B01',
    kind: 'clear',
    title: 'Python invoice total crashes on missing discount',
    service: 'billing',
    errors: [
      error(
        "TypeError: unsupported operand type(s) for -: 'decimal.Decimal' and 'NoneType'",
        `Traceback (most recent call last):
  File "/usr/local/lib/python3.12/site-packages/flask/app.py", line 1484, in full_dispatch_request
    rv = self.dispatch_request()
  File "/app/billing/views/invoices.py", line 58, in create_invoice
    total = compute_total(order)
  File "/app/billing/pricing.py", line 34, in compute_total
    return subtotal - order.discount
TypeError: unsupported operand type(s) for -: 'decimal.Decimal' and 'NoneType'`,
        { count: 41, firstSeen: 6 },
      ),
    ],
    commits: [
      commit('py-discount', 25, 'Simplify invoice total calculation', {
        'billing/pricing.py': `@@ -28,9 +28,7 @@ def compute_total(order):
     subtotal = sum((l.unit_price * l.quantity for l in order.lines), Decimal("0"))
-    if order.discount is not None:
-        subtotal -= order.discount
-    return subtotal
+    return subtotal - order.discount
 
 
 def tax_for(order):`,
      }),
      commit('py-readme', 12, 'Document local setup', {
        'README.md': `@@ -10,3 +10,5 @@
 ## Setup
+
+Run make dev to start the database.
 `,
      }),
      commit('py-email', 90, 'Change invoice email subject', {
        'billing/emails.py': `@@ -14,7 +14,7 @@ def send_invoice(invoice):
-    subject = "Invoice"
+    subject = f"Your invoice {invoice.number}"
     body = render("invoice.html", invoice=invoice)`,
      }),
    ],
    cause: 'py-discount',
    truth: 'The None check on discount was removed.',
  },
  {
    id: 'B02',
    kind: 'misleading',
    title: 'Go pool size cut, handler refactor looks guilty',
    service: 'orders-api',
    errors: [
      error(
        'list orders: context deadline exceeded: timed out waiting for a database connection',
        `goroutine 8812 [running]:
github.com/acme/orders/internal/store.(*OrderStore).List(0xc0001a4000, {0xb1e2a0, 0xc0004f2150}, 0x32)
	/src/internal/store/orders.go:71 +0x1c5
github.com/acme/orders/internal/http.(*Handler).ListOrders(0xc00012e018, {0xb1d0c8, 0xc0003a80e0}, 0xc000512200)
	/src/internal/http/orders_handler.go:44 +0x12b
net/http.HandlerFunc.ServeHTTP(0xc0003a80e0, {0xb1d0c8, 0xc0003a80e0}, 0xc000512200)
	/usr/local/go/src/net/http/server.go:2166 +0x29`,
        { count: 230, firstSeen: 9 },
      ),
    ],
    commits: [
      commit('go-pool', 35, 'Lower database connection usage in production', {
        'internal/config/database.go': `@@ -17,8 +17,8 @@ func Open(dsn string) (*sql.DB, error) {
 	}
-	db.SetMaxOpenConns(40)
-	db.SetMaxIdleConns(20)
+	db.SetMaxOpenConns(4)
+	db.SetMaxIdleConns(2)
 	db.SetConnMaxLifetime(30 * time.Minute)
 	return db, nil`,
      }),
      commit('go-handler', 14, 'Rename variables in the orders handler', {
        'internal/http/orders_handler.go': `@@ -38,8 +38,8 @@ func (h *Handler) ListOrders(w http.ResponseWriter, r *http.Request) {
-	l := parseLimit(r)
+	limit := parseLimit(r)
 	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
 	defer cancel()
-	orders, err := h.store.List(ctx, l)
+	orders, err := h.store.List(ctx, limit)
 	if err != nil {`,
      }),
    ],
    cause: 'go-pool',
    truth:
      'Pool cut from 40 to 4, so requests queue for a connection. The handler change is only a rename.',
  },
  {
    id: 'B03',
    kind: 'clear',
    title: 'Java enum value missing from switch',
    service: 'shipping',
    errors: [
      error(
        'java.lang.IllegalArgumentException: No enum constant com.acme.shipping.Carrier.DPD_EXPRESS',
        `java.lang.IllegalArgumentException: No enum constant com.acme.shipping.Carrier.DPD_EXPRESS
	at java.base/java.lang.Enum.valueOf(Enum.java:293)
	at com.acme.shipping.Carrier.valueOf(Carrier.java:5)
	at com.acme.shipping.LabelService.createLabel(LabelService.java:62)
	at com.acme.shipping.LabelController.create(LabelController.java:31)
	at org.springframework.web.servlet.FrameworkServlet.service(FrameworkServlet.java:885)`,
        { count: 18, firstSeen: 4 },
      ),
    ],
    commits: [
      commit('java-checkout', 40, 'Offer DPD Express at checkout', {
        'web/src/main/resources/delivery-options.json': `@@ -9,5 +9,9 @@
     "carrier": "DHL_PARCEL",
     "label": "Standard, 3-5 days"
+  },
+  {
+    "carrier": "DPD_EXPRESS",
+    "label": "Express, next day"
   }
 ]`,
      }),
      commit('java-log', 70, 'Log label creation time', {
        'shipping/src/main/java/com/acme/shipping/LabelService.java': `@@ -80,4 +80,6 @@ public class LabelService {
     Label label = client.print(request);
+    log.info("label created in {} ms", timer.elapsed());
+
     return label;`,
      }),
    ],
    cause: 'java-checkout',
    truth: 'Checkout began sending a carrier the shipping enum does not have.',
  },
  {
    id: 'B04',
    kind: 'clear',
    title: 'Migration dropped a column still in use',
    service: 'accounts',
    errors: [
      error(
        'PG::UndefinedColumn: ERROR:  column users.phone_number does not exist',
        `ActiveRecord::StatementInvalid (PG::UndefinedColumn: ERROR:  column users.phone_number does not exist
LINE 1: SELECT "users"."id", "users"."phone_number" FROM "users" WHE...
):
app/models/user.rb:47:in \`contactable'
app/controllers/reminders_controller.rb:19:in \`index'
actionpack (7.1.3) lib/action_controller/metal/basic_implicit_render.rb:6:in \`send_action'`,
        { count: 66, firstSeen: 2 },
      ),
    ],
    commits: [
      commit('rb-drop', 8, 'Remove unused contact columns', {
        'db/migrate/20260911093012_remove_contact_columns.rb': `@@ -0,0 +1,6 @@
+class RemoveContactColumns < ActiveRecord::Migration[7.1]
+  def change
+    remove_column :users, :phone_number, :string
+    remove_column :users, :fax_number, :string
+  end
+end`,
        'db/schema.rb': `@@ -101,8 +101,6 @@
     t.string "email", null: false
-    t.string "phone_number"
-    t.string "fax_number"
     t.datetime "created_at", null: false`,
      }),
      commit('rb-style', 55, 'Fix rubocop warnings in controllers', {
        'app/controllers/reminders_controller.rb': `@@ -1,5 +1,7 @@
+# frozen_string_literal: true
+
 class RemindersController < ApplicationController
   before_action :authenticate_user!`,
      }),
    ],
    cause: 'rb-drop',
    truth:
      'The migration dropped phone_number while User.contactable still selects it.',
  },
  {
    id: 'B05',
    kind: 'misleading',
    title: 'Auth header renamed in gateway; profile page change is newer',
    service: 'web',
    errors: [
      error(
        'Request failed with status code 401',
        `AxiosError: Request failed with status code 401
    at settle (/app/node_modules/axios/lib/core/settle.js:19:12)
    at IncomingMessage.handleStreamEnd (/app/node_modules/axios/lib/adapters/http.js:599:11)
    at async loadProfile (/app/src/server/profile.ts:27:20)
    at async handler (/app/src/pages/api/me.ts:12:19)`,
        { count: 310, firstSeen: 5 },
      ),
      error('missing x-user-token header', null, { count: 310, firstSeen: 5 }),
    ],
    commits: [
      commit('ts-header', 22, 'Standardise internal header names', {
        'src/server/http-client.ts': `@@ -8,7 +8,7 @@ export function internalClient(token: string) {
   return axios.create({
     baseURL: process.env.INTERNAL_API_URL,
-    headers: { 'x-user-token': token },
+    headers: { 'x-auth-token': token },
     timeout: 4000,
   });`,
      }),
      commit('ts-profile', 9, 'Show the avatar on the profile page', {
        'src/pages/profile.tsx': `@@ -20,6 +20,7 @@ export default function Profile({ user }: Props) {
     <section>
+      <Avatar src={user.avatarUrl} size={64} />
       <h1>{user.name}</h1>`,
        'src/server/profile.ts': `@@ -40,3 +40,7 @@ export interface Profile {
   name: string;
+  avatarUrl: string | null;
 }`,
      }),
    ],
    cause: 'ts-header',
    truth: 'The API still expects x-user-token.',
  },
  {
    id: 'B06',
    kind: 'misleading',
    title: 'Memory leak from cache shipped hours earlier',
    service: 'search',
    errors: [
      error(
        'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
        `<--- Last few GCs --->
[1:0x5c1e2a0] 13402211 ms: Mark-Compact 2041.2 (2083.1) -> 2039.8 (2084.4) MB, 1893.12 / 0.00 ms  (average mu = 0.081) allocation failure; scavenge might not succeed
 1: 0xb9c1f0 node::Abort() [node]
 2: 0xaa27ee  [node]`,
        { count: 5, firstSeen: 12 },
      ),
    ],
    commits: [
      commit('js-cache', 235, 'Speed up repeated searches', {
        'src/search/query-service.js': `@@ -1,12 +1,19 @@
 const { runQuery } = require('./engine');
+const results = new Map();
 
 async function search(query, options) {
-  return runQuery(query, options);
+  const key = JSON.stringify({ query, options });
+  if (!results.has(key)) {
+    results.set(key, await runQuery(query, options));
+  }
+  return results.get(key);
 }`,
      }),
      commit('js-synonyms', 20, 'Add synonyms for sofa', {
        'src/search/synonyms.json': `@@ -44,4 +44,5 @@
   "tv": ["television"],
+  "sofa": ["couch", "settee"],
   "fridge": ["refrigerator"]`,
      }),
    ],
    cause: 'js-cache',
    truth:
      'An unbounded Map keeps every result until the process runs out of memory.',
  },
  {
    id: 'B07',
    kind: 'clear',
    title: 'React build reads property of undefined after API shape change',
    service: 'dashboard',
    errors: [
      error(
        "Cannot read properties of undefined (reading 'map')",
        `TypeError: Cannot read properties of undefined (reading 'map')
    at TeamList (/app/.next/server/chunks/412.js:1:20931)
    at renderWithHooks (/app/node_modules/react-dom/cjs/react-dom-server.node.production.min.js:70:44)
    at async GET /teams`,
        { count: 77, firstSeen: 3 },
      ),
    ],
    commits: [
      commit('api-paging', 15, 'Add paging to the teams endpoint', {
        'server/routes/teams.ts': `@@ -11,8 +11,12 @@ router.get('/teams', async (req, res) => {
-  const teams = await db.team.findMany();
-  res.json({ teams });
+  const page = Number(req.query.page ?? 1);
+  const items = await db.team.findMany({ skip: (page - 1) * 20, take: 20 });
+  res.json({ items, page });
 });`,
      }),
      commit('css-buttons', 30, 'Round button corners', {
        'web/styles/button.css': `@@ -3,5 +3,5 @@
 .button {
-  border-radius: 2px;
+  border-radius: 6px;
 }`,
      }),
      commit('deps-lint', 120, 'Upgrade eslint', {
        'package.json': `@@ -40,7 +40,7 @@
-    "eslint": "^9.10.0",
+    "eslint": "^9.14.0",`,
      }),
    ],
    cause: 'api-paging',
    truth:
      'The response key changed from teams to items, so TeamList maps over undefined.',
  },
  {
    id: 'B08',
    kind: 'misleading',
    title: 'PHP library upgrade broke PDF export',
    service: 'reports',
    errors: [
      error(
        'Uncaught Error: Call to undefined method Dompdf\\Dompdf::set_paper()',
        `PHP Fatal error:  Uncaught Error: Call to undefined method Dompdf\\Dompdf::set_paper() in /var/www/app/Services/PdfExporter.php:29
Stack trace:
#0 /var/www/app/Http/Controllers/ReportController.php(54): App\\Services\\PdfExporter->export()
#1 /var/www/vendor/laravel/framework/src/Illuminate/Routing/Controller.php(54): App\\Http\\Controllers\\ReportController->download()
#2 {main}`,
        { count: 9, firstSeen: 7 },
      ),
    ],
    commits: [
      commit('php-deps', 50, 'Update composer packages', {
        'composer.json': `@@ -14,7 +14,7 @@
     "require": {
         "php": "^8.2",
-        "dompdf/dompdf": "^1.2",
+        "dompdf/dompdf": "^3.0",
         "laravel/framework": "^11.0",`,
        'composer.lock': null,
      }),
      commit('php-filename', 18, 'Put the month in the report filename', {
        'app/Http/Controllers/ReportController.php': `@@ -50,7 +50,7 @@ class ReportController extends Controller
         $pdf = $this->exporter->export($report);
-        return response()->streamDownload(fn () => print($pdf), 'report.pdf');
+        return response()->streamDownload(fn () => print($pdf), "report-{$report->month}.pdf");
     }`,
      }),
    ],
    cause: 'php-deps',
    truth: 'The major upgrade removed set_paper().',
  },
  {
    id: 'B09',
    kind: 'no-culprit',
    title: 'Payment provider outage',
    service: 'checkout',
    errors: [
      error(
        'Payment provider returned 503 Service Unavailable',
        `Error: Payment provider returned 503 Service Unavailable
    at PaymentClient.request (/app/dist/payments/payment-client.js:88:13)
    at process.processTicksAndRejections (node:internal/process/task_queues:95:5)
    at async CheckoutService.pay (/app/dist/checkout/checkout.service.js:41:22)`,
        { count: 150, firstSeen: 4 },
      ),
    ],
    commits: [
      commit('n1-copy', 26, 'Reword the checkout confirmation', {
        'src/checkout/confirmation.tsx': `@@ -12,5 +12,5 @@
-      <h2>Thanks!</h2>
+      <h2>Thank you, your order is confirmed</h2>
       <OrderSummary order={order} />`,
      }),
      commit('n1-coupon', 95, 'Trim spaces in coupon codes', {
        'src/checkout/coupon.service.ts': `@@ -9,7 +9,7 @@ export class CouponService {
   async find(code: string) {
-    return this.coupons.findOne({ code });
+    return this.coupons.findOne({ code: code.trim() });
   }`,
      }),
    ],
    cause: null,
    truth:
      'The provider had an outage. Neither commit touches payment requests.',
  },
  {
    id: 'B10',
    kind: 'no-culprit',
    title: 'Disk full on the database host',
    service: 'inventory',
    errors: [
      error(
        'could not extend file "base/16402/24817": No space left on device',
        `psycopg2.errors.DiskFull: could not extend file "base/16402/24817": No space left on device
HINT:  Check free disk space.
  File "/srv/inventory/repository/stock.py", line 112, in record_movement
    cur.execute(INSERT_MOVEMENT, row)`,
        { count: 88, firstSeen: 3 },
      ),
    ],
    commits: [
      commit('n2-stock', 45, 'Add type hints to the stock repository', {
        'inventory/repository/stock.py': `@@ -20,7 +20,7 @@ class StockRepository:
-    def find(self, sku):
+    def find(self, sku: str) -> Stock | None:
         with self.pool.cursor() as cur:
             cur.execute(SELECT_STOCK, (sku,))`,
      }),
      commit('n2-test', 130, 'Test negative stock', {
        'tests/test_stock.py': `@@ -30,3 +30,7 @@
+def test_negative_stock_is_rejected(repo):
+    with pytest.raises(ValueError):
+        repo.record_movement("A1", -5)`,
      }),
    ],
    cause: null,
    truth:
      'The database volume filled up over weeks. Type hints change nothing at run time.',
  },
  {
    id: 'B11',
    kind: 'no-culprit',
    title: 'Expired TLS certificate at a partner',
    service: 'sync-worker',
    errors: [
      error(
        'Get "https://feeds.partner.example/v2/stock": tls: failed to verify certificate: x509: certificate has expired or is not yet valid',
        null,
        { count: 24, firstSeen: 10 },
      ),
    ],
    commits: [
      commit('n3-retry', 60, 'Retry the stock feed three times', {
        'internal/feed/client.go': `@@ -31,7 +31,13 @@ func (c *Client) Fetch(ctx context.Context) (*Feed, error) {
-	resp, err := c.http.Do(req)
+	var resp *http.Response
+	var err error
+	for i := 0; i < 3; i++ {
+		if resp, err = c.http.Do(req); err == nil {
+			break
+		}
+	}
 	if err != nil {`,
      }),
      commit('n3-metrics', 180, 'Count synced products', {
        'internal/sync/metrics.go': `@@ -8,3 +8,4 @@ var (
+	synced = promauto.NewCounter(prometheus.CounterOpts{Name: "products_synced_total"})
 )`,
      }),
    ],
    cause: null,
    truth: "The partner's certificate expired. Retrying did not cause it.",
  },
  {
    id: 'B12',
    kind: 'no-culprit',
    title: 'Traffic spike hits third-party rate limit',
    service: 'notifications',
    errors: [
      error(
        '429 Too Many Requests: messaging rate limit exceeded',
        `com.acme.notify.RateLimitedException: 429 Too Many Requests: messaging rate limit exceeded
	at com.acme.notify.SmsGateway.send(SmsGateway.java:77)
	at com.acme.notify.NotificationWorker.process(NotificationWorker.java:39)
	at java.base/java.lang.Thread.run(Thread.java:1583)`,
        { count: 420, firstSeen: 8 },
      ),
    ],
    commits: [
      commit('n4-template', 33, 'Fix a typo in the delivery message', {
        'src/main/resources/templates/delivery_en.txt': `@@ -1,2 +1,2 @@
-Your parcel will arive today.
+Your parcel will arrive today.`,
      }),
      commit('n4-javadoc', 75, 'Add Javadoc to the notification worker', {
        'src/main/java/com/acme/notify/NotificationWorker.java': `@@ -12,5 +12,8 @@
+/**
+ * Sends queued notifications one at a time.
+ */
 public class NotificationWorker implements Runnable {`,
      }),
    ],
    cause: null,
    truth:
      'A sale sent ten times the usual messages. The commits change a template and a comment.',
  },
];
