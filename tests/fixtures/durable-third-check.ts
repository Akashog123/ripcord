import { thirdReviewChecks } from './durable-third-review.js';

for (const { name, check } of thirdReviewChecks) {
  try { await check(); process.stdout.write(`PASS ${name}\n`); }
  catch (error) { process.exitCode = 1; process.stderr.write(`FAIL ${name}: ${String(error)}\n`); }
}
