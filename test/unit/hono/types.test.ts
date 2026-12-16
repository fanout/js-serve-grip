import { describe, it } from 'node:test';
import assert from 'node:assert';

import { Hono } from 'hono';

import { serveGrip, type Env, type GripContext } from '../../../src/hono/index.js';
import {
    GripInstructError,
    GripInstructException,
    GripInstructNotAvailableError,
    GripInstructNotAvailableException,
    GripInstructAlreadyStartedException,
} from '../../../src/index.js';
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
        app.get('/', (c) => c.json({ isSigned: c.var.grip.isSigned }));

        const res = await app.request('/', { headers: await gripSigHeaders() });
        assert.deepStrictEqual(await res.json(), { isSigned: true });
    });

    it('serveGrip accepts an Env that has grip and other Variables', async () => {
        type AppEnv = { Variables: { grip: GripContext, user: string } };
        const app = new Hono<AppEnv>();
        app.use(serveGrip<AppEnv>({ grip: GRIP_URL }));
        app.get('/', (c) => c.text(String(c.var.grip.isProxied)));

        const res = await app.request('/', { headers: await gripSigHeaders() });
        assert.strictEqual(await res.text(), 'true');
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
    it('the deprecated Exception names work as types and values', () => {
        const err: GripInstructNotAvailableException = new GripInstructNotAvailableError();
        const base: GripInstructException = err;
        const asError: GripInstructError = base;
        const other: GripInstructAlreadyStartedException | undefined = undefined;
        assert.ok(asError instanceof GripInstructNotAvailableException);
        assert.strictEqual(other, undefined);
    });

});
