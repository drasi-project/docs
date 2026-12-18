import assert from 'node:assert/strict';

export function separateArchiveErrors(errors, baseline, { revision, pages, base = '' }) {
  assert.equal(baseline.revision, revision, 'The archive link baseline must match the pinned archive');
  const byUrl = new Map(Object.values(pages).map((page) => [page.url, page]));
  const key = (error) => JSON.stringify([error.page,
    base && error.href?.startsWith(`${base}/`) ? error.href.slice(base.length) : error.href, error.error]);
  const accepted = new Map();
  for (const error of baseline.issues) {
    const page = byUrl.get(error.page);
    assert.ok(page?.version === '0.9' && page.source === 'archive',
      `An archive exception cannot cover a current, authored, or synthetic page: ${error.page}`);
    assert.match(error.error, /^Missing (?:page or asset|anchor):/);
    assert.ok(!accepted.has(key(error)), `Duplicate archive exception: ${error.page} ${error.href}`);
    accepted.set(key(error), error);
  }
  const known = [];
  const regressions = [];
  const seen = new Set();
  for (const error of errors) {
    const fingerprint = key(error);
    if (accepted.has(fingerprint)) {
      known.push(error);
      seen.add(fingerprint);
    } else regressions.push(error);
  }
  for (const [fingerprint, error] of accepted) {
    if (!seen.has(fingerprint)) regressions.push({
      page: error.page, href: error.href, error: 'Resolved archive issue; remove this exact baseline entry',
    });
  }
  return { known, regressions };
}
