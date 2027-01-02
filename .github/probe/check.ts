import { githubActionsTokens } from './oidc.ts';

const audience = 'https://probe.pushfuse.invalid';
const url = `${process.env.ACTIONS_ID_TOKEN_REQUEST_URL}&audience=${encodeURIComponent(audience)}`;
const res = await fetch(url, { headers: { authorization: `bearer ${process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` } });
const { value } = (await res.json()) as { value: string };
const payload = JSON.parse(Buffer.from(value.split('.')[1]!, 'base64url').toString());
const names = ['event_name', 'ref', 'ref_type', 'sha', 'head_ref', 'base_ref', 'workflow_ref', 'workflow_sha', 'run_id', 'run_attempt', 'actor', 'repository_id', 'check_run_id'];
console.log('claims', JSON.stringify(Object.fromEntries(names.map((n) => [n, payload[n]]))));
console.log('GITHUB_SHA', process.env.GITHUB_SHA, 'HEAD_SHA', process.env.HEAD_SHA);
const identity = await githubActionsTokens({ audience })(value);
console.log('identity', JSON.stringify(identity, (_, v) => (typeof v === 'bigint' ? String(v) : v)));
