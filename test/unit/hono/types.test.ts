import { describe, it } from 'node:test';
import assert from 'node:assert';

import { Hono } from 'hono';

import { serveGrip, type Env, type GripContext, type GripSigContext } from '../../../src/hono/index.js';
import { verifyGripSig } from '../../../src/hono/verify/index.js';
import { createGripSig } from '../helpers/gripSig.js';

// tsc checks these tests when it compiles them. They contain no casts.

const SECRET = 'grip-verify-secret';
const GRIP_URL = `https://api.fastly.com/service/SERVICE_ID?verify-key=${SECRET}`;
const SIGNED = { isProxied: true, isSigned: true, needsSigned: true };

async function gripSigHeaders(): Promise<Record<string, string>> {
    return { 'Grip-Sig': await createGripSig(SECRET) };
}

describe('Hono types', () => {

    it('serveGrip accepts an Env that has only grip in its Variables', async () => {
        type GripOnlyEnv = { Variables: { grip: GripContext } };
        const app = new Hono<GripOnlyEnv>();
        app.use(serveGrip<GripOnlyEnv>({ grip: GRIP_URL }));
        app.get('/', (c) => c.json({ isWsOverHttp: c.var.grip.wsContext != null }));

        const res = await app.request('/', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await res.json(), { isWsOverHttp: false });
    });

    it('serveGrip accepts an Env that has grip and other Variables', async () => {
        type AppEnv = { Variables: { grip: GripContext, user: string } };
        const app = new Hono<AppEnv>();
        app.use(serveGrip<AppEnv>({ grip: GRIP_URL }));
        app.get('/', (c) => c.text(typeof c.var.grip.getPublisher));

        const res = await app.request('/', { headers: await gripSigHeaders() });
        assert.strictEqual(await res.text(), 'function');
    });

    it('serveGrip gives a typed c.var.gripSig for an Env that has grip, gripSig, and other Variables', async () => {
        type AppEnv = { Variables: { grip: GripContext, gripSig: GripSigContext, user: string } };
        const app = new Hono<AppEnv>();
        app.use(serveGrip<AppEnv>({ grip: GRIP_URL }));
        app.get('/', (c) => {
            const isSigned: boolean = c.var.gripSig.isSigned;
            const gripSig: GripSigContext = c.var.gripSig;
            return c.json({ isSigned, isProxied: gripSig.isProxied });
        });

        const res = await app.request('/', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await res.json(), { isSigned: true, isProxied: true });
    });

    it('the Env of ./hono works with serveGrip and verifyGripSig on different routes', async () => {
        const app = new Hono<Env>();
        app.get('/verify', verifyGripSig<Env>({ grip: GRIP_URL }), (c) => c.json(c.var.gripSig));
        app.get('/serve', serveGrip<Env>({ grip: GRIP_URL }), (c) => c.json(c.var.gripSig));

        const verifyRes = await app.request('/verify', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await verifyRes.json(), SIGNED);
        const serveRes = await app.request('/serve', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await serveRes.json(), SIGNED);
    });

    it('the Env of ./hono works without explicit type arguments', async () => {
        const app = new Hono<Env>();
        app.get('/verify', verifyGripSig({ grip: GRIP_URL }), (c) => c.json(c.var.gripSig));
        app.get('/serve', serveGrip({ grip: GRIP_URL }), (c) => c.json(c.var.gripSig));

        const verifyRes = await app.request('/verify', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await verifyRes.json(), SIGNED);
        const serveRes = await app.request('/serve', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await serveRes.json(), SIGNED);
    });

    it('GripContext does not have isProxied, isSigned, or needsSigned', async () => {
        const app = new Hono<Env>();
        app.use(serveGrip<Env>({ grip: GRIP_URL }));
        app.get('/', (c) => {
            const grip: GripContext = c.var.grip;
            // @ts-expect-error GripContext does not have isProxied. Use c.var.gripSig.isProxied.
            const isProxied: unknown = grip.isProxied;
            // @ts-expect-error GripContext does not have isSigned. Use c.var.gripSig.isSigned.
            const isSigned: unknown = grip.isSigned;
            // @ts-expect-error GripContext does not have needsSigned. Use c.var.gripSig.needsSigned.
            const needsSigned: unknown = grip.needsSigned;
            return c.json({ isProxied, isSigned, needsSigned, gripSig: c.var.gripSig });
        });

        const res = await app.request('/', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await res.json(), { gripSig: SIGNED });
    });

    it('verifyGripSig does not accept an Env without gripSig', () => {
        type GripOnlyEnv = { Variables: { grip: GripContext } };
        // @ts-expect-error The Variables of GripOnlyEnv do not have gripSig.
        const middleware = verifyGripSig<GripOnlyEnv>({ grip: GRIP_URL });
        assert.strictEqual(typeof middleware, 'function');
    });

    it('serveGrip does not accept an Env without grip', () => {
        type OtherEnv = { Variables: { other: string } };
        // @ts-expect-error The Variables of OtherEnv do not have grip.
        const middleware = serveGrip<OtherEnv>({ grip: GRIP_URL });
        assert.strictEqual(typeof middleware, 'function');
    });

});
