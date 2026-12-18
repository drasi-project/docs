export function publishBook(source, revision) {
  // CommonMark requires a closing fence to occupy its own line.
  source = source.replace(
    '}\n``` Query readiness can coexist with pending input, so continue',
    '}\n```\n\nQuery readiness can coexist with pending input, so continue');
  const checkout = 'git clone --branch agentofreality-parallel-computation-graph-recovery https://github.com/drasi-project/drasi-core.git drasi-core\ncd drasi-core';
  if (!source.includes(checkout)) throw new Error('Review the book checkout instructions before publishing a new revision');
  return source.replace(checkout,
    `git clone --branch main-cg https://github.com/drasi-project/drasi-core.git drasi-core\ncd drasi-core\ngit checkout ${revision}`);
}
