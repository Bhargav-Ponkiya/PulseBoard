import { commit } from '../types';

/**
 * Ordinary work that goes on around every incident. Added to each case with
 * commits, so that finding the right one means choosing between eleven or more.
 */
export const BACKGROUND_COMMITS = [
  commit('bg-lint', 4, 'chore: bump eslint', {
    'package.json':
      '@@ -50,3 +50,3 @@\n-    "eslint": "^9.17.0",\n+    "eslint": "^9.18.0",',
  }),
  commit('bg-faq', 29, 'help: two new answers', {
    'src/help/faq.ts':
      '@@ -8,2 +8,4 @@\n+  { q: "Can I change my plan?", a: "Yes, in settings." },\n+  { q: "Do you ship abroad?", a: "Not yet." },',
  }),
  commit('bg-tests', 57, 'test: cover the date picker', {
    'test/ui/date-picker.spec.ts':
      '@@ -0,0 +1,3 @@\n+it("opens on click", () => {',
  }),
  commit('bg-colors', 105, 'ui: darker borders', {
    'src/ui/colors.ts': '@@ -6 +6 @@\n-  line: "#ddd",\n+  line: "#ccc",',
  }),
  commit('bg-flags', 210, 'flags: remove an old experiment', {
    'src/flags/flags.ts': '@@ -11,3 +11,2 @@\n-  compactHeader: false,',
  }),
  commit('bg-metrics', 350, 'metrics: count sign-outs', {
    'src/metrics/counters.ts':
      '@@ -20,2 +20,3 @@\n+export const signOuts = counter("sign_outs_total");',
  }),
  commit('bg-changelog', 600, 'docs: update the changelog', {
    'CHANGELOG.md': '@@ -1,2 +1,4 @@\n+## 2.14\n+Small fixes.',
  }),
  commit('bg-admin', 1100, 'admin: search users by name', {
    'src/admin/user-search.ts':
      '@@ -14,3 +14,4 @@\n+  if (name) query.where("name", "like", name);',
  }),
  commit('bg-consent', 1700, 'privacy: reword the cookie banner', {
    'src/privacy/consent.tsx':
      '@@ -9 +9 @@\n-  We use cookies.\n+  We use two cookies.',
  }),
  commit('bg-robots', 2500, 'seo: allow the blog in robots.txt', {
    'public/robots.txt': '@@ -2 +2 @@\n-Disallow: /blog\n+Allow: /blog',
  }),
];
