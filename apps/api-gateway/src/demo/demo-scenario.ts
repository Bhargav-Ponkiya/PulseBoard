import { normalizeMessage } from '@app/contracts';

/**
 * Fictional demo workspace: a small online shop ("Acme Shop") with three
 * services. Everything here is sample data, labelled as such in the UI; no
 * commit links point to real repositories.
 */

export const DEMO_USER = {
  email: 'demo@pulseboard.local',
  name: 'Demo visitor',
};
export const DEMO_PROJECT = {
  name: 'Acme Shop (demo)',
  slug: 'acme-shop-demo',
  repo: null as string | null,
};
export const DEMO_SERVICES = [
  'checkout-api',
  'catalog-api',
  'payments-worker',
] as const;
export const SIMULATED_SERVICE = 'checkout-api';

export interface SeedCommit {
  sha: string;
  hoursAgo: number;
  author: string;
  message: string;
  files: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch: string | null;
  }>;
}

export const SEED_COMMITS: SeedCommit[] = [
  {
    sha: '4f1c2d9a7b3e5f60718293a4b5c6d7e8f9012345',
    hoursAgo: 30,
    author: 'maya.chen',
    message: 'catalog: cache category tree for 5 minutes',
    files: [
      {
        filename: 'src/catalog/categories.ts',
        status: 'modified',
        additions: 18,
        deletions: 4,
        patch:
          '@@ -12,6 +12,20 @@\n+const cache = new LruCache<string, CategoryTree>({ max: 50, ttl: 300_000 });',
      },
    ],
  },
  {
    sha: '9a8b7c6d5e4f30211203f4e5d6c7b8a9f0e1d2c3',
    hoursAgo: 22,
    author: 'diego.alvarez',
    message: 'payments: retry webhook delivery with jitter',
    files: [
      {
        filename: 'src/payments/webhooks.ts',
        status: 'modified',
        additions: 11,
        deletions: 3,
        patch:
          '@@ -40,7 +40,15 @@\n-  await sleep(1000 * attempt);\n+  await sleep(backoffWithJitter(attempt));',
      },
    ],
  },
  {
    sha: '1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c',
    hoursAgo: 9,
    author: 'sam.okafor',
    message: 'checkout: add order confirmation email preview',
    files: [
      {
        filename: 'src/email/order-confirmation.tsx',
        status: 'added',
        additions: 64,
        deletions: 0,
        patch: null,
      },
    ],
  },
  {
    sha: 'c0ffee1234567890abcdef1234567890abcdef12',
    hoursAgo: 3,
    author: 'maya.chen',
    message: 'catalog: show low-stock badge on product cards',
    files: [
      {
        filename: 'src/catalog/product-card.ts',
        status: 'modified',
        additions: 9,
        deletions: 2,
        patch: '@@ -30,4 +30,11 @@\n+  lowStock: product.inventory < 5,',
      },
    ],
  },
];

/** The past, resolved incident that the simulated one resembles. */
export const PAST_INCIDENT = {
  daysAgo: 3,
  durationMinutes: 18,
  title:
    "checkout-api: TypeError: Cannot read properties of undefined (reading 'price')",
  error:
    "TypeError: Cannot read properties of undefined (reading 'price') in applyCoupon (src/cart/coupons.ts:22)\n    at applyCoupon (src/cart/coupons.ts:22:18)\n    at CartService.checkout (src/cart/cart.service.ts:91:12)",
  commit: {
    sha: '7e6d5c4b3a29180716253443526170819a0b1c2d',
    author: 'sam.okafor',
    message: 'cart: support bundle products in coupon calculation',
    file: 'src/cart/coupons.ts',
    patch:
      '@@ -18,7 +18,7 @@ export function applyCoupon(cart: Cart, coupon: Coupon) {\n-  const base = item.product.price;\n+  const base = item.bundle.price;',
  },
  rca: {
    summary:
      'Checkout failed for carts without bundles after the coupon change.',
    probableCause:
      'Commit 7e6d5c4 reads item.bundle.price, but regular products have no bundle, so applyCoupon throws for every non-bundle cart (E1, C1).',
    confidence: 'high' as const,
    confidenceReason:
      'The stack trace points at the exact line the commit changed, minutes after it was deployed.',
    immediateFix:
      'Revert 7e6d5c4, then fall back to item.product.price when no bundle exists.',
    followUps: [
      'Add a unit test for coupons on non-bundle items.',
      'Type bundle as optional on CartItem.',
    ],
  },
};

/** The commit the simulation pushes just before errors start. */
export const SIMULATED_COMMIT = {
  author: 'sam.okafor',
  message: 'checkout: apply member discount before tax',
  files: [
    {
      filename: 'src/cart/totals.ts',
      status: 'modified',
      additions: 7,
      deletions: 3,
      patch:
        '@@ -44,9 +44,13 @@ export function computeTotals(cart: Cart, member?: Member) {\n   for (const item of cart.items) {\n-    const unit = item.product.price;\n+    // Member pricing lives on the variant now\n+    const unit = item.variant.price * (1 - (member?.discount ?? 0));\n     subtotal += unit * item.quantity;\n   }',
    },
    {
      filename: 'src/members/discounts.ts',
      status: 'modified',
      additions: 4,
      deletions: 0,
      patch: '@@ -3,3 +3,7 @@\n+export const MEMBER_DISCOUNT = 0.1;',
    },
  ],
};

export const SIMULATED_ERROR =
  "TypeError: Cannot read properties of undefined (reading 'price') in computeTotals (src/cart/totals.ts:48)\n    at computeTotals (src/cart/totals.ts:48:31)\n    at CartService.checkout (src/cart/cart.service.ts:94:20)";

export const BACKGROUND_LINES: Array<{
  service: string;
  level: 'info' | 'warn' | 'debug';
  message: string;
}> = [
  {
    service: 'checkout-api',
    level: 'info',
    message: 'POST /api/cart/checkout 200 in 182ms',
  },
  {
    service: 'checkout-api',
    level: 'info',
    message: 'GET /api/cart 200 in 41ms',
  },
  {
    service: 'catalog-api',
    level: 'info',
    message: 'GET /api/products?category=shoes 200 in 63ms',
  },
  {
    service: 'catalog-api',
    level: 'debug',
    message: 'category tree served from cache',
  },
  {
    service: 'payments-worker',
    level: 'info',
    message: 'charge.succeeded processed for order #18342',
  },
  {
    service: 'payments-worker',
    level: 'warn',
    message: 'webhook delivery to fulfilment took 2.4s (attempt 1)',
  },
  {
    service: 'checkout-api',
    level: 'info',
    message: 'order #18343 created (3 items)',
  },
  {
    service: 'catalog-api',
    level: 'info',
    message: 'GET /api/products/sku-2231 200 in 22ms',
  },
];

/** The demo's two error texts exactly as they are embedded: the past incident's, then the simulated one's. */
export const demoEmbeddingTexts = (): [string, string] => {
  const text = (error: string): string =>
    `${SIMULATED_SERVICE}: ${normalizeMessage(error.split('\n')[0])}`;
  return [text(PAST_INCIDENT.error), text(SIMULATED_ERROR)];
};
