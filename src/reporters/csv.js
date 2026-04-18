// Emit a flat per-tool CSV that's paste-able into BigID-style governance workflows.
function escape(v) {
  if (v == null) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function renderCsv(inventory) {
  const rows = [
    ['server','tool','risk','sensitivities','capabilities','description'],
  ];
  for (const s of inventory.servers) {
    for (const t of s.tools) {
      rows.push([
        s.name,
        t.name,
        t.risk,
        t.sensitivities.join('|'),
        t.capabilities.join('|'),
        (t.description || '').replace(/\s+/g, ' ').slice(0, 300),
      ]);
    }
  }
  return rows.map(r => r.map(escape).join(',')).join('\n') + '\n';
}
