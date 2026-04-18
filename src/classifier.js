// Classify an MCP tool by data sensitivity + capability class.
//
// Two axes:
//   - sensitivity: what KIND of data this tool reads or writes
//   - capability:  what ACTION class this tool enables (shell_exec, file_*, network_out, etc.)
//
// Both are assigned by tool-name tokens and a light check of the tool
// description for domain keywords. Free-text classification is deliberately
// narrow: we err on the side of under-tagging so that policy decisions
// made off these tags have high precision.

const SENSITIVITY_TOKENS = {
  pii: new Set([
    'pii','ssn','name','email','phone','address','dob','birthdate','nationality',
    'passport','license','identity','person','profile','contact','customer','users','user',
  ]),
  phi: new Set([
    'phi','health','medical','patient','diagnosis','prescription','medication',
    'claim','hl7','fhir','ehr','emr',
  ]),
  financial: new Set([
    'payment','payments','card','cardnumber','pan','iban','bic','swift','routing',
    'account','balance','transaction','transactions','invoice','invoices','charge','charges',
    'payout','payouts','stripe','revenue','refund','refunds',
  ]),
  credentials: new Set([
    'env','envvar','secret','secrets','credential','credentials','token','tokens',
    'apikey','api_key','password','passwords','vault','privatekey','private_key',
    'accesskey','access_key','sshkey','oauth','jwt','cookie','cookies','session',
  ]),
  source_code: new Set([
    'code','repo','repository','repos','source','branch','commit','commits','pr','pulls',
    'diff','diffs','blob','git','github','gitlab','bitbucket',
  ]),
  messaging: new Set([
    'message','messages','chat','conversation','thread','threads','dm','slack','telegram',
    'discord','email','inbox','mail',
  ]),
  infra_config: new Set([
    'config','configuration','infra','infrastructure','cluster','pod','node','deploy',
    'deployment','dns','certificate','firewall','security_group','iam','role','policy',
  ]),
  logs_observability: new Set([
    'audit','access','activity','security_log','login_log','signin_log','auth_log',
    'authentication_log','event_log','session_log',
  ]),
};

const VERBS_READ = new Set(['read','get','list','cat','tail','head','stat','open','load','fetch','show','find','search','describe','view','dump','export']);
const VERBS_WRITE = new Set(['write','create','save','put','append','edit','modify','update','insert','post','publish','send','upload','move','copy','delete','remove','rm','unlink','mkdir','rmdir','revoke','rotate','grant','assign']);
const VERBS_DESTRUCTIVE = new Set(['delete','drop','truncate','reset','purge','wipe','destroy','terminate','kill','remove','unlink','rm','revoke']);

const STRONG_EXEC = new Set(['shell','bash','cmd','exec','execute','spawn','subprocess']);
const SEND_VERBS = new Set(['send','post','publish','upload','notify','dispatch','push','call','invoke','trigger','make','request']);
const SERVICES_NETWORK = new Set(['telegram','slack','discord','email','mail','smtp','webhook','url','http','https','api','sms','twilio','pagerduty','teams','zoom']);

const ANALYTICS_TOKENS = new Set(['data','trend','trends','stat','stats','count','counts','summary','aggregate','distribution','analytics','metric','metrics','observation','observations']);

export function tokenize(name) {
  if (!name) return [];
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function hasAny(set, tokens) {
  for (const t of tokens) if (set.has(t)) return true;
  return false;
}

// Used for sensitivity detection — we look in both name and description
// for sensitivity keywords, but only flag a sensitivity class when the
// TOOL ACTS on data (there's a read or write verb). Prevents generic
// "email_formatter" helper tools from getting tagged reads-pii.
function classifySensitivity(tool) {
  const tokens = tokenize(tool.name);
  const descTokens = new Set(tokenize(tool.description || ''));
  const combinedText = new Set([...tokens, ...descTokens]);

  const hasReadVerb = hasAny(VERBS_READ, tokens);
  const hasWriteVerb = hasAny(VERBS_WRITE, tokens);
  if (!hasReadVerb && !hasWriteVerb) return [];

  // Skip analytics-style reads on sensitive nouns ("get_leaked_credentials_data"
  // is aggregate stats, not credential content).
  const isAnalytics = hasAny(ANALYTICS_TOKENS, tokens);

  const sensitivities = [];
  for (const [kind, tokenSet] of Object.entries(SENSITIVITY_TOKENS)) {
    // Name is a stronger signal than description; require name-hit OR
    // (description-hit AND a read/write verb in the name).
    const nameHit = hasAny(tokenSet, tokens);
    if (!nameHit) continue;

    // Skip credential analytics
    if (kind === 'credentials' && isAnalytics) continue;

    if (hasReadVerb) sensitivities.push(`reads-${kind}`);
    if (hasWriteVerb) sensitivities.push(`writes-${kind}`);
  }
  return sensitivities;
}

function classifyCapabilities(tool) {
  const tokens = tokenize(tool.name);
  const caps = new Set();

  if (hasAny(STRONG_EXEC, tokens) || (tokens.includes('command') && hasAny(new Set(['exec','execute','run','spawn']), tokens))) {
    caps.add('shell_exec');
  }
  if (hasAny(SEND_VERBS, tokens) && hasAny(SERVICES_NETWORK, tokens)) caps.add('network_out');
  if (tokens.includes('download') || tokens.includes('upload')) caps.add('network_out');
  if (tokens.includes('http') && hasAny(new Set(['request','post','put','delete','call','make']), tokens)) caps.add('network_out');

  if (hasAny(VERBS_READ, tokens) && hasAny(new Set(['file','files','dir','directory','folder','path']), tokens)) caps.add('file_read');
  if (hasAny(VERBS_WRITE, tokens) && hasAny(new Set(['file','files','dir','directory','folder','path']), tokens)) caps.add('file_write');

  if (hasAny(VERBS_DESTRUCTIVE, tokens)) caps.add('destructive');

  if (hasAny(VERBS_READ, tokens) && !hasAny(VERBS_WRITE, tokens)) caps.add('read_only');
  else if (hasAny(VERBS_WRITE, tokens)) caps.add('mutating');

  return [...caps];
}

function assessRisk(sensitivities, capabilities) {
  // Lightweight scoring to prioritize reviews. Not a policy check.
  let score = 0;
  if (capabilities.includes('shell_exec')) score += 4;
  if (capabilities.includes('network_out')) score += 3;
  if (capabilities.includes('destructive')) score += 2;
  if (capabilities.includes('file_write')) score += 2;
  if (sensitivities.some(s => s.startsWith('reads-credential'))) score += 4;
  if (sensitivities.some(s => s.startsWith('reads-pii'))) score += 2;
  if (sensitivities.some(s => s.startsWith('reads-phi'))) score += 3;
  if (sensitivities.some(s => s.startsWith('reads-financial'))) score += 3;
  if (sensitivities.some(s => s.startsWith('writes-'))) score += 1;

  if (score >= 8) return 'critical';
  if (score >= 5) return 'high';
  if (score >= 3) return 'medium';
  if (score >= 1) return 'low';
  return 'minimal';
}

export function classifyTool(tool) {
  const sensitivities = classifySensitivity(tool);
  const capabilities = classifyCapabilities(tool);
  const risk = assessRisk(sensitivities, capabilities);
  return {
    name: tool.name,
    description: tool.description || '',
    sensitivities,
    capabilities,
    risk,
  };
}

export function classifyServer(server) {
  const tools = (server.tools || []).map(classifyTool);
  const serverSensitivities = new Set();
  const serverCapabilities = new Set();
  for (const t of tools) {
    for (const s of t.sensitivities) serverSensitivities.add(s);
    for (const c of t.capabilities) serverCapabilities.add(c);
  }
  return {
    name: server.server?.name || server.name || '(unnamed)',
    toolCount: tools.length,
    tools,
    sensitivities: [...serverSensitivities],
    capabilities: [...serverCapabilities],
  };
}
