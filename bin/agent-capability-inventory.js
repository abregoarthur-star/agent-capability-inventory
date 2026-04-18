#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { inventory } from '../src/index.js';
import { renderCsv } from '../src/reporters/csv.js';
import { renderMarkdown } from '../src/reporters/markdown.js';

const HELP = `agent-capability-inventory — data-sensitivity inventory for AI agent tool surfaces

Usage:
  agent-capability-inventory scan <path> [<path>...] [options]

Inputs are paths to MCP manifest JSON files, to directories of them, or to
mcp-audit report JSONs (which carry a tool snapshot as of 0.3.1).

Options:
  --json <path>     Write machine-readable inventory JSON (default: inventory.json)
  --csv  <path>     Write flat per-tool CSV (default: inventory.csv)
  --md   <path>     Write Markdown report (default: inventory.md)
  --stdout          Print the Markdown report to stdout instead of files
  --quiet           Suppress the summary line on stderr
  -h, --help        Show this help

Examples:
  agent-capability-inventory scan ~/mcp-audit-sweep/reports/
  agent-capability-inventory scan brain-tools.json brain-exec.json --md out.md
  mcp-audit scan --stdio "node server.js" --json srv.json && \\
    agent-capability-inventory scan srv.json --stdout
`;

async function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === '-h' || argv[0] === '--help') {
    process.stdout.write(HELP);
    process.exit(0);
  }
  if (argv[0] !== 'scan') {
    process.stderr.write(`Unknown command: ${argv[0]}\n\n${HELP}`);
    process.exit(2);
  }

  const opts = parseArgs(argv.slice(1));
  if (opts.help) { process.stdout.write(HELP); process.exit(0); }
  if (opts._.length === 0) {
    process.stderr.write(`scan requires at least one path\n\n${HELP}`);
    process.exit(2);
  }

  let result;
  try {
    result = await inventory(opts._);
  } catch (e) {
    process.stderr.write(`Inventory failed: ${e.message}\n`);
    if (process.env.DEBUG) console.error(e);
    process.exit(2);
  }

  if (opts.stdout) {
    process.stdout.write(renderMarkdown(result));
    return;
  }

  const jsonPath = opts.json || 'inventory.json';
  const csvPath  = opts.csv  || 'inventory.csv';
  const mdPath   = opts.md   || 'inventory.md';

  await writeFile(jsonPath, JSON.stringify(result, null, 2));
  await writeFile(csvPath,  renderCsv(result));
  await writeFile(mdPath,   renderMarkdown(result));

  if (!opts.quiet) {
    const { fleet } = result;
    const { critical, high, medium } = fleet.risk;
    process.stderr.write(
      `Inventory: ${fleet.servers} servers · ${fleet.tools} tools · ` +
      `${critical} critical, ${high} high, ${medium} medium\n` +
      `Wrote: ${jsonPath}, ${csvPath}, ${mdPath}\n`
    );
  }
}

function parseArgs(args) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = () => args[++i];
    switch (a) {
      case '--json':   out.json = next(); break;
      case '--csv':    out.csv = next(); break;
      case '--md':     out.md = next(); break;
      case '--stdout': out.stdout = true; break;
      case '--quiet':  out.quiet = true; break;
      case '-h':
      case '--help':   out.help = true; break;
      default:
        if (a.startsWith('--')) {
          process.stderr.write(`Unknown arg: ${a}\n`);
          process.exit(2);
        }
        out._.push(a);
    }
  }
  return out;
}

main().catch(e => {
  process.stderr.write(`Fatal: ${e.message}\n`);
  if (process.env.DEBUG) console.error(e);
  process.exit(2);
});
