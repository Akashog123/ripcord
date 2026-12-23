const command = process.argv[2] ?? 'status';
process.argv = [...process.argv.slice(0, 2), command, '--help'];
await import('../../src/index.js');
process.emitWarning('Fixture warning: fixture-secret\nnext line', { code: 'RIPCORD_FIXTURE' });
export {};
