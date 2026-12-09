"""Builds infra/n8n/workflows/vigilance-response.json.

The workflow JSON embeds several JavaScript nodes; keeping them here as
readable strings is easier to review than editing escaped JSON by hand.
Run: python infra/n8n/build_workflow.py
"""
import json
from pathlib import Path

OUT = Path(__file__).resolve().parent / "workflows" / "vigilance-response.json"
WAZUH_CREDENTIAL = {"httpBasicAuth": {"id": "vigilance-soar-wazuh", "name": "Vigilance SOAR Wazuh"}}

VALIDATE = r"""
// Re-checks the backend's policy before anything runs. The backend already
// enforced it; n8n repeats it so a forged or stale request cannot act.
const req = $input.first().json;
const input = req.body ?? {};
const auth = String(req.headers?.authorization ?? '');
if (!$env.N8N_WEBHOOK_TOKEN || auth !== `Bearer ${$env.N8N_WEBHOOK_TOKEN}`) return []; // untrusted caller: stop silently
if (!/^resp-[0-9a-f]{12}$/.test(String(input.request_id ?? ''))) return [];

const csv = (v) => String(v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const ACTIONS = {
  document_finding: null,
  block_ip: ['vigilance-block-ip', 'apply'],
  unblock_ip: ['vigilance-block-ip', 'undo'],
  isolate_endpoint: ['vigilance-isolate', 'apply'],
  release_endpoint: ['vigilance-isolate', 'undo'],
  disable_user: ['vigilance-user', 'apply'],
  enable_user: ['vigilance-user', 'undo'],
  collect_forensics: ['vigilance-forensics', 'apply'],
};
if (!Object.prototype.hasOwnProperty.call(ACTIONS, input.action_type)) throw new Error('action is not allowlisted');
if (!input.case_id || !input.idempotency_key) throw new Error('missing required request identity');

const mode = input.execution_mode === 'live' ? 'live' : 'dry_run';
if (mode === 'live') {
  if ($env.SOAR_LIVE_ENABLED !== 'true') throw new Error('live mode disabled in n8n');
  if (!csv($env.SOAR_LIVE_ACTIONS).includes(input.action_type)) throw new Error('action not enabled for live mode in n8n');
}

const ipv4 = (s) => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s); return m && m.slice(1).every((x) => +x <= 255) ? m.slice(1).reduce((a, x) => (a * 256) + +x, 0) : null; };
const inCidr = (ip, cidr) => { const [base, bits = '32'] = cidr.split('/'); const b = ipv4(base); const p = +bits; if (b === null || !Number.isInteger(p) || p < 0 || p > 32) return false; const size = 2 ** (32 - p); return Math.floor(ip / size) === Math.floor(b / size); };

const mapping = ACTIONS[input.action_type];
const vigilance = { request_id: input.request_id };
if (mapping) {
  const agent = String(input.agent_id ?? '');
  if (!/^\d{3,5}$/.test(agent)) throw new Error('invalid agent id');
  if (mode === 'live' && agent === '000') throw new Error('agent 000 is the Wazuh manager and never receives live actions');
  if (mode === 'live' && !csv($env.SOAR_ALLOWED_AGENTS).includes(agent)) throw new Error(`agent ${agent} is not on the n8n live allowlist`);
  vigilance.op = mapping[1];
  if (input.action_type === 'block_ip' || input.action_type === 'unblock_ip') {
    const target = String(input.target ?? '').trim().replace(/^::ffff:/i, '');
    const n = ipv4(target);
    if (n !== null) {
      const protectedNets = [...csv($env.SOAR_PROTECTED_IPS || '192.168.0.0/24,100.64.0.0/10'), '127.0.0.0/8', '169.254.0.0/16', '224.0.0.0/3', '0.0.0.0/8'];
      if (protectedNets.some((c) => inCidr(n, c))) throw new Error(`${target} is a protected address`);
    } else if (!/^[0-9a-f:]+$/i.test(target) || target === '::1' || target === '::' || /^(fe[89ab][0-9a-f]|ff[0-9a-f]{2}):/i.test(target) || /^(0+:){7}0*[01]$/i.test(target)) {
      throw new Error('invalid or protected IP address');
    }
    vigilance.srcip = target;
  }
  if (input.action_type === 'disable_user' || input.action_type === 'enable_user') {
    const user = String(input.target ?? '').trim();
    const bare = user.split('\\').pop().split('@')[0].toLowerCase();
    const protectedUsers = csv($env.SOAR_PROTECTED_USERS || 'root,izzat,majdi,administrator,wazuh,ossec,docker').map((u) => u.toLowerCase());
    if (!/^[A-Za-z0-9._-]{1,64}$/.test(user) || protectedUsers.includes(bare)) throw new Error('invalid or protected account');
    vigilance.user = user;
  }
  if (input.action_type === 'isolate_endpoint') {
    vigilance.allow_ips = csv($env.SOAR_MANAGER_IPS);
    if (!vigilance.allow_ips.length) throw new Error('SOAR_MANAGER_IPS is empty; isolation would strand the endpoint');
  }
}

const script = mapping ? mapping[0] : null;
return [{ json: {
  request_id: input.request_id,
  case_id: input.case_id,
  action_type: input.action_type,
  agent_id: input.agent_id ?? null,
  target: input.target ?? null,
  mode,
  endpoint: Boolean(mapping),
  script,
  vigilance,
  would_call: mapping ? {
    method: 'PUT',
    path: `/active-response?agents_list=${input.agent_id}`,
    body: { command: `!${script}`, arguments: [], alert: { data: { vigilance } } },
    note: 'Windows agents receive the command with .cmd appended.',
  } : null,
} }];
""".strip()

SIMULATED = r"""
const p = $input.first().json;
const dry = p.mode === 'dry_run';
const message = p.endpoint
  ? 'Dry run: policy and payload validated. No endpoint change was made.'
  : (dry ? 'Dry run: finding validated. Nothing was executed.' : 'Finding recorded by n8n. No endpoint call is needed.');
return [{ json: {
  request_id: p.request_id,
  status: dry ? 'dry_run_completed' : 'succeeded',
  execution_id: String($execution.id),
  result: { message, mode: p.mode, action_type: p.action_type, agent_id: p.agent_id, target: p.target, would_call: p.would_call },
} }];
""".strip()

BUILD_CALL = r"""
const plan = $('Validate and plan').first().json;
const token = $('Wazuh authenticate').first().json.token;
const agent = $input.first().json?.data?.affected_items?.[0];
if (!agent) throw new Error(`agent ${plan.agent_id} was not found in Wazuh`);
if (agent.status !== 'active') throw new Error(`agent ${plan.agent_id} is ${agent.status}, not active`);
const windows = String(agent.os?.platform ?? '').toLowerCase() === 'windows';
const command = `!${plan.script}${windows ? '.cmd' : ''}`;
return [{ json: {
  token,
  agent_id: plan.agent_id,
  platform: agent.os?.platform ?? 'unknown',
  body: { command, arguments: [], alert: { data: { vigilance: plan.vigilance } } },
} }];
""".strip()

SUMMARISE = r"""
const plan = $('Validate and plan').first().json;
const call = $('Build Active Response call').first().json;
const r = $input.first().json ?? {};
const affected = Number(r?.data?.total_affected_items ?? 0);
const failed = r?.data?.failed_items ?? [];
const ok = affected > 0 && failed.length === 0;
return [{ json: {
  request_id: plan.request_id,
  status: ok ? 'succeeded' : 'failed',
  execution_id: String($execution.id),
  result: {
    message: ok ? `Delivered to agent ${plan.agent_id}. Wazuh confirms delivery, not completion; check the agent's active-responses.log.` : 'Wazuh did not deliver the command.',
    mode: 'live', action_type: plan.action_type, agent_id: plan.agent_id, target: plan.target,
    platform: call.platform, command: call.body.command, op: plan.vigilance.op,
    wazuh: { affected, failed: failed.slice(0, 5) },
    ...(ok ? {} : { error: 'Wazuh did not deliver the command' }),
  },
} }];
""".strip()

FAILURE = r"""
// Any failed step lands here. Only report back for requests that passed the token check.
const req = $('Approved response webhook').first().json;
const body = req.body ?? {};
const auth = String(req.headers?.authorization ?? '');
if (!$env.N8N_WEBHOOK_TOKEN || auth !== `Bearer ${$env.N8N_WEBHOOK_TOKEN}`) return [];
if (!/^resp-[0-9a-f]{12}$/.test(String(body.request_id ?? ''))) return [];
const err = $input.first().json?.error;
const message = typeof err === 'string' ? err : (err?.message ?? 'a workflow step failed');
return [{ json: {
  request_id: body.request_id,
  status: 'failed',
  execution_id: String($execution.id),
  result: { error: String(message).replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 500), mode: body.execution_mode === 'live' ? 'live' : 'dry_run', action_type: body.action_type, agent_id: body.agent_id ?? null },
} }];
""".strip()


def code(id_, name, js, pos, on_error=True):
    node = {"parameters": {"jsCode": js}, "id": id_, "name": name, "type": "n8n-nodes-base.code", "typeVersion": 2, "position": pos}
    if on_error:
        node["onError"] = "continueErrorOutput"
    return node


def wazuh_http(id_, name, method, url, pos, body=None, basic=False):
    params = {"method": method, "url": url, "options": {"allowUnauthorizedCerts": True, "timeout": 15000}}
    if basic:
        params.update(authentication="genericCredentialType", genericAuthType="httpBasicAuth")
        params["options"]["response"] = {"response": {"responseFormat": "text", "outputPropertyName": "token"}}
    else:
        params.update(sendHeaders=True, headerParameters={"parameters": [{"name": "Authorization", "value": "=Bearer {{ $('Wazuh authenticate').first().json.token }}"}]})
    if body:
        params.update(sendBody=True, contentType="json", specifyBody="json", jsonBody=body)
    node = {"parameters": params, "id": id_, "name": name, "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "position": pos, "onError": "continueErrorOutput"}
    if basic:
        node["credentials"] = WAZUH_CREDENTIAL
    return node


nodes = [
    {
        "parameters": {"httpMethod": "POST", "path": "vigilance-response", "responseMode": "onReceived",
                       "options": {"responseCode": {"values": {"responseCode": "customCode", "customCode": 202}}, "noResponseBody": True}},
        "id": "webhook", "name": "Approved response webhook", "type": "n8n-nodes-base.webhook", "typeVersion": 2.1,
        "position": [0, 200], "webhookId": "vigilance-response",
    },
    code("policy", "Validate and plan", VALIDATE, [240, 200]),
    {
        "parameters": {"conditions": {
            "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "strict", "version": 2},
            "conditions": [
                {"id": "is-live", "leftValue": "={{ $json.mode }}", "rightValue": "live", "operator": {"type": "string", "operation": "equals"}},
                {"id": "is-endpoint", "leftValue": "={{ $json.endpoint }}", "rightValue": "", "operator": {"type": "boolean", "operation": "true", "singleValue": True}},
            ],
            "combinator": "and"}, "options": {}},
        "id": "is-live", "name": "Live endpoint action?", "type": "n8n-nodes-base.if", "typeVersion": 2.2, "position": [480, 200],
    },
    code("simulated", "Simulated or recorded result", SIMULATED, [720, 360], on_error=False),
    wazuh_http("wazuh-auth", "Wazuh authenticate", "POST", "={{ $env.WAZUH_API_URL }}/security/user/authenticate?raw=true", [720, 60], basic=True),
    wazuh_http("wazuh-agent", "Get agent", "GET", "={{ $env.WAZUH_API_URL }}/agents?agents_list={{ $('Validate and plan').first().json.agent_id }}&select=os.platform,status", [960, 60]),
    code("build-call", "Build Active Response call", BUILD_CALL, [1200, 60]),
    wazuh_http("wazuh-ar", "Run Active Response", "PUT", "={{ $env.WAZUH_API_URL }}/active-response?agents_list={{ $json.agent_id }}", [1440, 60], body="={{ JSON.stringify($json.body) }}"),
    code("summarise", "Summarise Wazuh result", SUMMARISE, [1680, 60]),
    code("failure", "Failure result", FAILURE, [1680, 520], on_error=False),
    {
        "parameters": {"method": "POST", "url": "http://backend:8000/api/v1/soar/callback", "sendHeaders": True,
                       "headerParameters": {"parameters": [{"name": "Authorization", "value": "=Bearer {{$env.N8N_CALLBACK_TOKEN}}"}]},
                       "sendBody": True, "contentType": "raw", "rawContentType": "application/json", "body": "={{ JSON.stringify($json) }}", "options": {}},
        "id": "callback", "name": "Record completion in Vigilance", "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "position": [1940, 300],
    },
]


def link(*targets):
    return [{"node": t, "type": "main", "index": 0} for t in targets]


FAIL = link("Failure result")
connections = {
    "Approved response webhook": {"main": [link("Validate and plan")]},
    "Validate and plan": {"main": [link("Live endpoint action?"), FAIL]},
    "Live endpoint action?": {"main": [link("Wazuh authenticate"), link("Simulated or recorded result")]},
    "Simulated or recorded result": {"main": [link("Record completion in Vigilance")]},
    "Wazuh authenticate": {"main": [link("Get agent"), FAIL]},
    "Get agent": {"main": [link("Build Active Response call"), FAIL]},
    "Build Active Response call": {"main": [link("Run Active Response"), FAIL]},
    "Run Active Response": {"main": [link("Summarise Wazuh result"), FAIL]},
    "Summarise Wazuh result": {"main": [link("Record completion in Vigilance"), FAIL]},
    "Failure result": {"main": [link("Record completion in Vigilance")]},
}

workflow = {
    "id": "vigilance-response-v1",
    "name": "Vigilance Approved Response",
    "active": True,
    "nodes": nodes,
    "connections": connections,
    "settings": {"executionOrder": "v1", "saveDataErrorExecution": "all", "saveDataSuccessExecution": "all", "availableInMCP": True},
    "pinData": {},
    "meta": {"templateCredsSetupCompleted": True},
    "tags": [],
}

if __name__ == "__main__":
    OUT.write_text(json.dumps(workflow, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT}")
