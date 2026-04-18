// Human-readable Markdown roll-up of the inventory.
export function renderMarkdown(inventory) {
  const { fleet, servers } = inventory;
  const lines = [];
  lines.push('# Agent capability inventory');
  lines.push('');
  lines.push(`Generated: ${inventory.generatedAt}`);
  lines.push('');

  lines.push('## Fleet summary');
  lines.push('');
  lines.push(`- **Servers:** ${fleet.servers}`);
  lines.push(`- **Tools:** ${fleet.tools}`);
  lines.push('');

  lines.push('### Risk distribution');
  lines.push('');
  lines.push('| Risk | Tools |');
  lines.push('|---|---:|');
  for (const [level, n] of Object.entries(fleet.risk)) {
    if (n > 0) lines.push(`| ${level} | ${n} |`);
  }
  lines.push('');

  if (Object.keys(fleet.capabilities).length > 0) {
    lines.push('### Capabilities (server coverage)');
    lines.push('');
    lines.push('| Capability | # servers |');
    lines.push('|---|---:|');
    for (const [cap, n] of Object.entries(fleet.capabilities).sort((a,b) => b[1]-a[1])) {
      lines.push(`| \`${cap}\` | ${n} |`);
    }
    lines.push('');
  }

  if (Object.keys(fleet.sensitivities).length > 0) {
    lines.push('### Data sensitivities (server coverage)');
    lines.push('');
    lines.push('| Sensitivity | # servers |');
    lines.push('|---|---:|');
    for (const [sens, n] of Object.entries(fleet.sensitivities).sort((a,b) => b[1]-a[1])) {
      lines.push(`| \`${sens}\` | ${n} |`);
    }
    lines.push('');
  }

  lines.push('## Per-server');
  lines.push('');
  const sortedServers = [...servers].sort((a, b) => b.tools.filter(t => t.risk === 'critical' || t.risk === 'high').length - a.tools.filter(t => t.risk === 'critical' || t.risk === 'high').length);
  for (const s of sortedServers) {
    const critCount = s.tools.filter(t => t.risk === 'critical').length;
    const highCount = s.tools.filter(t => t.risk === 'high').length;
    lines.push(`### \`${s.name}\``);
    lines.push('');
    lines.push(`${s.toolCount} tools · ${critCount} critical · ${highCount} high`);
    if (s.capabilities.length > 0) lines.push(`- capabilities: ${s.capabilities.map(c => '`' + c + '`').join(', ')}`);
    if (s.sensitivities.length > 0) lines.push(`- sensitivities: ${s.sensitivities.map(c => '`' + c + '`').join(', ')}`);
    const risky = s.tools.filter(t => t.risk === 'critical' || t.risk === 'high');
    if (risky.length > 0) {
      lines.push('');
      lines.push('| Tool | Risk | Sensitivities | Capabilities |');
      lines.push('|---|---|---|---|');
      for (const t of risky) {
        lines.push(`| \`${t.name}\` | ${t.risk} | ${t.sensitivities.join(', ') || '—'} | ${t.capabilities.join(', ') || '—'} |`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}
