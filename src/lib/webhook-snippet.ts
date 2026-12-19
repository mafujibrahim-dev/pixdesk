/** The n8n Code node that checks PixDesk's signature (shown in Settings → Webhooks and the README). */
export const N8N_VERIFY_SNIPPET = `// Webhook node: Options → Raw Body on. Self-hosted n8n: set NODE_FUNCTION_ALLOW_BUILTIN=crypto.
const crypto = require('crypto');
const secret = 'whsec_…'; // your signing secret
const header = $input.first().json.headers['pixdesk-signature'] ?? '';
const raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8');
const parts = Object.fromEntries(header.split(',').map((p) => p.trim().split('=')));
const expected = crypto.createHmac('sha256', secret).update(parts.t + '.' + raw).digest('hex');
const fresh = Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
const given = Buffer.from(parts.v1 ?? '', 'hex');
const ok = given.length === 32 && crypto.timingSafeEqual(given, Buffer.from(expected, 'hex'));
if (!fresh || !ok) throw new Error('Not a valid PixDesk webhook');
return [{ json: JSON.parse(raw) }];`;
