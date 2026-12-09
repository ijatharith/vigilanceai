// Runs the workflow's "Validate and plan" and "Failure result" JavaScript with stubbed n8n globals.
// Usage: node infra/n8n/tests/policy.test.mjs
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const wf = JSON.parse(readFileSync(new URL('../workflows/vigilance-response.json', import.meta.url)));
const js = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const ENV = { N8N_WEBHOOK_TOKEN: 'tok', SOAR_LIVE_ENABLED: 'false', SOAR_LIVE_ACTIONS: '', SOAR_ALLOWED_AGENTS: '', SOAR_MANAGER_IPS: '192.168.0.12,100.101.92.94' };
const run = (name, item, env = {}, nodes = {}) =>
  new Function('$input', '$env', '$execution', '$', js(name))(
    { first: () => ({ json: item }) }, { ...ENV, ...env }, { id: 42 }, (n) => ({ first: () => ({ json: nodes[n] }) }));
const req = (body, token = 'tok') => ({ headers: { authorization: `Bearer ${token}` }, body: { request_id: 'resp-0123456789ab', case_id: 'case-0123456789ab', idempotency_key: 'k', execution_mode: 'dry_run', ...body } });
const plan = (body, env) => run('Validate and plan', req(body), env)[0].json;
const throws = (body, env, re) => assert.throws(() => run('Validate and plan', req(body), env), re);
let n = 0; const t = (name, fn) => { fn(); n++; console.log('PASS', name); };

t('bad token stops silently', () => assert.deepEqual(run('Validate and plan', req({ action_type: 'document_finding' }, 'wrong')), []));
t('unknown action refused', () => throws({ action_type: 'rm_rf' }, {}, /not allowlisted/));
t('dry-run block builds call', () => {
  const p = plan({ action_type: 'block_ip', agent_id: '001', target: '203.0.113.7' });
  assert.equal(p.mode, 'dry_run');
  assert.equal(p.would_call.body.command, '!vigilance-block-ip');
  assert.deepEqual(p.vigilance, { request_id: 'resp-0123456789ab', op: 'apply', srcip: '203.0.113.7' });
});
t('unblock is undo', () => assert.equal(plan({ action_type: 'unblock_ip', agent_id: '001', target: '203.0.113.7' }).vigilance.op, 'undo'));
t('protected LAN ip refused', () => throws({ action_type: 'block_ip', agent_id: '001', target: '192.168.0.12' }, {}, /protected/));
t('protected mapped ip refused', () => throws({ action_type: 'block_ip', agent_id: '001', target: '::ffff:100.101.92.94' }, {}, /protected/));
t('protected user refused', () => throws({ action_type: 'disable_user', agent_id: '001', target: 'LAB\x5cIzzat' }, {}, /protected/));
t('isolate carries manager ips', () => assert.deepEqual(plan({ action_type: 'isolate_endpoint', agent_id: '001' }).vigilance.allow_ips, ['192.168.0.12', '100.101.92.94']));
t('live refused when n8n flag off', () => throws({ action_type: 'block_ip', agent_id: '002', target: '203.0.113.7', execution_mode: 'live' }, {}, /live mode disabled in n8n/));
t('live refused when action not enabled', () => throws({ action_type: 'block_ip', agent_id: '002', target: '203.0.113.7', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_ALLOWED_AGENTS: '002' }, /not enabled for live/));
t('live refused for non-allowlisted agent', () => throws({ action_type: 'block_ip', agent_id: '001', target: '203.0.113.7', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_LIVE_ACTIONS: 'block_ip', SOAR_ALLOWED_AGENTS: '002' }, /allowlist/));
t('live refused for agent 000', () => throws({ action_type: 'block_ip', agent_id: '000', target: '203.0.113.7', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_LIVE_ACTIONS: 'block_ip', SOAR_ALLOWED_AGENTS: '000' }, /manager/));
t('live allowed when all switches on', () => assert.equal(plan({ action_type: 'block_ip', agent_id: '002', target: '203.0.113.7', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_LIVE_ACTIONS: 'block_ip', SOAR_ALLOWED_AGENTS: '002' }).mode, 'live'));
t('simulated result is dry_run_completed', () => {
  const p = plan({ action_type: 'block_ip', agent_id: '001', target: '203.0.113.7' });
  const out = run('Simulated or recorded result', p)[0].json;
  assert.equal(out.status, 'dry_run_completed');
  assert.equal(out.result.would_call.body.command, '!vigilance-block-ip');
});
t('windows agent gets .cmd', () => {
  const p = plan({ action_type: 'block_ip', agent_id: '002', target: '203.0.113.7', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_LIVE_ACTIONS: 'block_ip', SOAR_ALLOWED_AGENTS: '002' });
  const out = run('Build Active Response call', { data: { affected_items: [{ status: 'active', os: { platform: 'windows' } }] } }, {}, { 'Validate and plan': p, 'Wazuh authenticate': { token: 'x' } })[0].json;
  assert.equal(out.body.command, '!vigilance-block-ip.cmd');
});
t('disconnected agent refused', () => assert.throws(() => run('Build Active Response call', { data: { affected_items: [{ status: 'disconnected', os: { platform: 'ubuntu' } }] } }, {}, { 'Validate and plan': { agent_id: '002', script: 's', vigilance: {} }, 'Wazuh authenticate': { token: 'x' } }), /not active/));
t('failure result calls back failed', () => {
  const out = run('Failure result', { error: 'live mode disabled in n8n' }, {}, { 'Approved response webhook': req({ action_type: 'block_ip' }) })[0].json;
  assert.equal(out.status, 'failed');
  assert.equal(out.result.error, 'live mode disabled in n8n');
});
t('failure result silent for bad token', () => assert.deepEqual(run('Failure result', { error: 'x' }, {}, { 'Approved response webhook': req({}, 'bad') }), []));
t('bare IP in SOAR_PROTECTED_IPS blocked', () => throws({ action_type: 'block_ip', agent_id: '001', target: '198.51.100.99' }, { SOAR_PROTECTED_IPS: '198.51.100.99' }, /protected/));
t('ipv6 link-local and multicast refused', () => {
  throws({ action_type: 'block_ip', agent_id: '001', target: 'fe80::1' }, {}, /invalid or protected/);
  throws({ action_type: 'block_ip', agent_id: '001', target: 'ff02::1' }, {}, /invalid or protected/);
  throws({ action_type: 'block_ip', agent_id: '001', target: '0:0:0:0:0:0:0:1' }, {}, /invalid or protected/);
});
t('valid ipv6 allowed', () => assert.equal(plan({ action_type: 'block_ip', agent_id: '001', target: '2001:db8::7' }).vigilance.srcip, '2001:db8::7'));
t('document_finding in live mode succeeds without endpoint call', () => {
  const p = plan({ action_type: 'document_finding', target: 'case-note', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_LIVE_ACTIONS: 'document_finding' });
  const out = run('Simulated or recorded result', p)[0].json;
  assert.equal(out.status, 'succeeded');
});
t('summarise wazuh result reports delivery and failure', () => {
  const p = plan({ action_type: 'block_ip', agent_id: '002', target: '203.0.113.7', execution_mode: 'live' }, { SOAR_LIVE_ENABLED: 'true', SOAR_LIVE_ACTIONS: 'block_ip', SOAR_ALLOWED_AGENTS: '002' });
  const call = run('Build Active Response call', { data: { affected_items: [{ status: 'active', os: { platform: 'ubuntu' } }] } }, {}, { 'Validate and plan': p, 'Wazuh authenticate': { token: 'x' } })[0].json;
  const okOut = run('Summarise Wazuh result', { data: { total_affected_items: 1, failed_items: [] } }, {}, { 'Validate and plan': p, 'Build Active Response call': call })[0].json;
  assert.equal(okOut.status, 'succeeded');
  const failOut = run('Summarise Wazuh result', { data: { total_affected_items: 0, failed_items: [{ id: '002' }] } }, {}, { 'Validate and plan': p, 'Build Active Response call': call })[0].json;
  assert.equal(failOut.status, 'failed');
});
t('failure result redacts bearer tokens', () => {
  const out = run('Failure result', { error: 'auth failed Bearer supersecrettoken123' }, {}, { 'Approved response webhook': req({ action_type: 'block_ip' }) })[0].json;
  assert.equal(out.result.error, 'auth failed Bearer [redacted]');
});
t('special IPv4 and mapped ranges refused', () => {
  for (const ip of ['0.0.0.0', '0.0.0.1', '224.0.0.1', '240.0.0.1', '255.255.255.255', '::ffff:240.0.0.1']) {
    throws({ action_type: 'block_ip', agent_id: '001', target: ip }, {}, /protected/);
  }
});
console.log(`N8N POLICY OK (${n})`);
