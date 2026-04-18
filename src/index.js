// Main entry. Given a collection of MCP server manifests, produce a
// fleet-wide inventory with per-tool classification and per-server rollup.
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { classifyServer } from './classifier.js';

async function loadManifest(path) {
  const raw = await readFile(path, 'utf8');
  const data = JSON.parse(raw);
  // Audit reports carry tools too (mcp-audit >= 0.3.1). Accept both shapes.
  return data;
}

async function discoverManifests(input) {
  const s = await stat(input);
  if (s.isFile()) return [input];
  const out = [];
  for (const entry of await readdir(input)) {
    if (entry.startsWith('.') || entry === 'node_modules') continue;
    const p = join(input, entry);
    const st = await stat(p);
    if (st.isDirectory()) out.push(...await discoverManifests(p));
    else if (extname(p) === '.json') out.push(p);
  }
  return out;
}

export async function inventory(inputs) {
  const paths = [];
  for (const inp of Array.isArray(inputs) ? inputs : [inputs]) {
    paths.push(...await discoverManifests(inp));
  }

  // Dedupe by a canonical server key. If two source files represent the
  // same server (e.g. a manifest and its corresponding audit report), keep
  // the richer one (more tools) or the audit report (which may include
  // up-to-date schema/annotations from a live scan).
  const byKey = new Map();
  for (const p of paths) {
    try {
      const manifest = await loadManifest(p);
      if (!Array.isArray(manifest.tools) && !Array.isArray(manifest.server?.tools)) continue;
      const tools = manifest.tools || manifest.server?.tools || [];
      // Canonical name preference: explicit server.name (unless it's a filepath), else filename slug.
      let name = manifest.server?.name || manifest.name;
      if (!name || name.includes('/') || name.endsWith('.json')) {
        name = p.split('/').pop().replace(/\.json$/, '').replace(/^(manifest-|audit-)/, '');
      }
      const existing = byKey.get(name);
      if (existing && existing.tools.length >= tools.length) continue;
      byKey.set(name, { manifest, name, tools, source: p });
    } catch (e) {
      // Skip files that don't parse or don't match shape
    }
  }

  const servers = [];
  for (const { manifest, name, tools, source } of byKey.values()) {
    const classified = classifyServer({ ...manifest, name, tools });
    classified.source = source;
    servers.push(classified);
  }

  const fleet = aggregate(servers);
  return { generatedAt: new Date().toISOString(), servers, fleet };
}

function aggregate(servers) {
  const capCount = {};
  const senCount = {};
  const riskCount = { critical: 0, high: 0, medium: 0, low: 0, minimal: 0 };
  let totalTools = 0;
  for (const s of servers) {
    for (const c of s.capabilities) capCount[c] = (capCount[c] || 0) + 1;
    for (const sens of s.sensitivities) senCount[sens] = (senCount[sens] || 0) + 1;
    for (const t of s.tools) {
      riskCount[t.risk] = (riskCount[t.risk] || 0) + 1;
      totalTools++;
    }
  }
  return {
    servers: servers.length,
    tools: totalTools,
    capabilities: capCount,
    sensitivities: senCount,
    risk: riskCount,
  };
}
