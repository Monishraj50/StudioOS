'use strict';

/**
 * Token Router (Phase 7) — the pure policy pieces: compression, the exact-
 * match cache, alias/literal resolution, and the usage reducer. The real
 * server (fetch + fallback over the network) is covered separately in
 * token-gateway-server.test.cjs; this file never touches node:http.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const loadTs = require('./load-ts.cjs');

const {
  compressMessages, cacheKeyFor, resolveTargets, isGatewayAlias, estimateTokens,
  recordRequest, recordFailedRequest, ResponseCache, EMPTY_USAGE
} = loadTs('src/shared/tokenGatewayCore.ts');

test('compressMessages squeezes whitespace and drops an exact-duplicate consecutive message', () => {
  const { messages, charsSaved } = compressMessages([
    { role: 'system', content: 'You are   a    helpful   assistant.\n\n\n\nBe concise.' },
    { role: 'user', content: 'hello' },
    { role: 'user', content: 'hello' } // exact repeat of the line above, post-squeeze
  ]);
  assert.equal(messages.length, 2);
  assert.equal(messages[0].content, 'You are a helpful assistant.\n\nBe concise.');
  assert.equal(messages[1].content, 'hello');
  assert.ok(charsSaved > 0);
});

test('compressMessages is a no-op (0 saved) on already-tight, non-repeating input', () => {
  const input = [{ role: 'user', content: 'one' }, { role: 'assistant', content: 'two' }];
  const { messages, charsSaved } = compressMessages(input);
  assert.deepEqual(messages, input);
  assert.equal(charsSaved, 0);
});

test('cacheKeyFor is stable for identical input and differs on any change', () => {
  const msgs = [{ role: 'user', content: 'hi' }];
  assert.equal(cacheKeyFor('m', msgs), cacheKeyFor('m', msgs));
  assert.notEqual(cacheKeyFor('m', msgs), cacheKeyFor('other-model', msgs));
  assert.notEqual(cacheKeyFor('m', msgs), cacheKeyFor('m', [{ role: 'user', content: 'bye' }]));
});

test('ResponseCache: a hit before expiry, a miss after, LRU-ish eviction at capacity', () => {
  let now = 1000;
  const cache = new ResponseCache(2, () => now);
  cache.set('a', { v: 1 }, 100);
  assert.deepEqual(cache.get('a'), { v: 1 });
  now += 101;
  assert.equal(cache.get('a'), undefined, 'expired entries are gone');

  now = 1000;
  cache.set('a', 1, 10_000);
  cache.set('b', 2, 10_000);
  cache.set('c', 3, 10_000); // over capacity (2) — evicts the oldest ('a')
  assert.equal(cache.size(), 2);
  assert.equal(cache.get('a'), undefined);
  assert.equal(cache.get('b'), 2);
  assert.equal(cache.get('c'), 3);
});

test('isGatewayAlias / resolveTargets: an alias resolves from the table, a literal needs an explicit target', () => {
  assert.equal(isGatewayAlias('auto/cheap'), true);
  assert.equal(isGatewayAlias('gpt-4'), false);

  const target = { label: 'x', baseUrl: 'http://x', model: 'm', tier: 'free' };
  const table = { 'auto/fast': [target], 'auto/cheap': [], 'auto/coding': [] };
  assert.deepEqual(resolveTargets('auto/fast', table), [target]);
  assert.deepEqual(resolveTargets('auto/cheap', table), []);
  assert.deepEqual(resolveTargets('literal-model', table), [], 'no literal resolver given — no route');
  assert.deepEqual(resolveTargets('literal-model', table, target), [target]);
});

test('recordRequest: cache hits and free/local serves count as saved tokens; a paid escalation does not', () => {
  const afterCacheHit = recordRequest(EMPTY_USAGE, 'cache', 100, 0);
  assert.equal(afterCacheHit.cacheHits, 1);
  assert.ok(afterCacheHit.estimatedUsdSaved > 0);

  const afterFree = recordRequest(EMPTY_USAGE, 'free', 100, 0);
  assert.equal(afterFree.freeOrLocalServed, 1);
  assert.ok(afterFree.estimatedUsdSaved > 0);

  const afterPaid = recordRequest(EMPTY_USAGE, 'paid', 100, 0);
  assert.equal(afterPaid.paidEscalations, 1);
  assert.equal(afterPaid.estimatedUsdSaved, 0, 'a paid escalation saves nothing by definition');
});

test('recordRequest: compression savings count on every outcome, including a paid escalation', () => {
  const after = recordRequest(EMPTY_USAGE, 'paid', 100, 400); // 400 chars ~ 100 tokens saved
  assert.ok(after.tokensSavedByCompression > 0);
  assert.ok(after.estimatedUsdSaved > 0, 'compression alone should show up as savings even on the paid path');
});

test('recordFailedRequest still counts the request and any compression savings, but never a tier', () => {
  const after = recordFailedRequest(EMPTY_USAGE, 0);
  assert.equal(after.requests, 1, 'a request that found no route is still a request the dashboard received');
  assert.equal(after.cacheHits, 0);
  assert.equal(after.freeOrLocalServed, 0);
  assert.equal(after.paidEscalations, 0);

  const withCompression = recordFailedRequest(EMPTY_USAGE, 400);
  assert.ok(withCompression.tokensSavedByCompression > 0, 'compression ran before routing failed, so it still counts');
});

test('estimateTokens is the project-wide chars/4 convention', () => {
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens(''), 0);
});
