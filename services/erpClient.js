const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const retryable = new Set([500, 502, 503, 504]);

async function callErp(req, procedure) {
    const origin = process.env.ERP_URL || 'http://127.0.0.1:3001';
    // Assign the pathname on a fixed origin. Incoming URLs cannot change the ERP host.
    const incoming = new URL('http://webshop.invalid' + req.originalUrl);
    const url = new URL(origin);
    url.pathname = procedure || incoming.pathname;
    url.search = incoming.search;

    const headers = new Headers();
    for (const name of ['authorization', 'x-auth-token', 'cookie', 'content-type']) {
        if (req.headers[name]) headers.set(name, req.headers[name]);
    }
    if (procedure === '/rpc/createPurchaseOrder') {
        headers.set('idempotency-key', req.get('idempotency-key') ?? randomUUID());
    }

    const attempts = procedure || req.method === 'GET' ? 3 : 1;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            const response = await fetch(url, {
                method: req.method,
                headers,
                body: Buffer.isBuffer(req.body) ? req.body : undefined,
                signal: AbortSignal.timeout(2500),
                redirect: 'error',
                cache: 'no-store'
            });
            const body = Buffer.from(await response.arrayBuffer());
            if (!retryable.has(response.status) || (!procedure && attempt === attempts)) {
                return { status: response.status, headers: response.headers, body };
            }
            if (attempt === attempts) throw new Error('ERP service failure');
        } catch (error) {
            if (attempt === attempts) throw error;
        }
        await delay(100 * attempt);
    }
}

module.exports = { callErp };
