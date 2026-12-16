import { describe, it } from 'node:test';
import assert from 'node:assert';

import { Hono } from 'hono';

import {
    verifyGripSig,
    type Env,
    type GripSigContext,
    type VerifyGripSigConfig,
    type VerifyGripSigParams,
} from '../../../src/hono/verify/index.js';
import { createGripSig } from '../helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const OTHER_SECRET = 'other-secret';
const GRIP_URL = `https://api.fastly.com/service/SERVICE_ID?verify-key=${SECRET}`;

type HandlerResult = {
    called: boolean,
    gripSig: GripSigContext | undefined,
};

function createApp(config: VerifyGripSigParams<Env>) {
    const result: HandlerResult = { called: false, gripSig: undefined };
    const app = new Hono<Env>();
    app.use(verifyGripSig<Env>(config));
    app.get('/', (c) => {
        result.called = true;
        result.gripSig = c.var.gripSig;
        return c.text('OK');
    });
    return { app, result };
}

async function gripSigHeaders(key: string): Promise<Record<string, string>> {
    return { 'Grip-Sig': await createGripSig(key) };
}

describe('verifyGripSig', () => {

    it('sets gripSig to all false if there is no Grip-Sig header', async () => {
        const { app, result } = createApp({ grip: GRIP_URL });
        const res = await app.request('/');
        assert.strictEqual(res.status, 200);
        assert.strictEqual(result.called, true);
        assert.deepStrictEqual(result.gripSig, { isProxied: false, isSigned: false, needsSigned: false });
    });

    it('sets gripSig for a valid signature', async () => {
        const { app, result } = createApp({ grip: GRIP_URL });
        const res = await app.request('/', { headers: await gripSigHeaders(SECRET) });
        assert.strictEqual(res.status, 200);
        assert.strictEqual(result.called, true);
        assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
    });

    it('sets gripSig for a signature that is not valid', async () => {
        const { app, result } = createApp({ grip: GRIP_URL });
        const res = await app.request('/', { headers: await gripSigHeaders(OTHER_SECRET) });
        assert.strictEqual(res.status, 200);
        assert.strictEqual(result.called, true);
        assert.deepStrictEqual(result.gripSig, { isProxied: false, isSigned: false, needsSigned: true });
    });

    it('merges gripVerifyKey into the configuration', async () => {
        const { app, result } = createApp({
            grip: 'https://api.fastly.com/service/SERVICE_ID',
            gripVerifyKey: SECRET,
        });
        await app.request('/', { headers: await gripSigHeaders(SECRET) });
        assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
    });

    describe('gripProxyRequired', () => {
        it('returns 501 and does not call the handler if the request is not proxied', async () => {
            const { app, result } = createApp({ grip: GRIP_URL, gripProxyRequired: true });
            const res = await app.request('/', { headers: await gripSigHeaders(OTHER_SECRET) });
            assert.strictEqual(res.status, 501);
            assert.strictEqual(await res.text(), 'Not Implemented.\n');
            assert.strictEqual(result.called, false);
        });

        it('returns 501 if there is no Grip-Sig header', async () => {
            const { app, result } = createApp({ grip: GRIP_URL, gripProxyRequired: true });
            const res = await app.request('/');
            assert.strictEqual(res.status, 501);
            assert.strictEqual(result.called, false);
        });

        it('calls the handler if the request is proxied', async () => {
            const { app, result } = createApp({ grip: GRIP_URL, gripProxyRequired: true });
            const res = await app.request('/', { headers: await gripSigHeaders(SECRET) });
            assert.strictEqual(res.status, 200);
            assert.strictEqual(result.called, true);
            assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
        });
    });

    describe('configuration from getters', () => {
        class Config {
            grip = 'https://api.fastly.com/service/SERVICE_ID';
            gripProxyRequired = true;
            get gripVerifyKey() {
                return SECRET;
            }
        }

        it('uses a gripVerifyKey that comes from a getter', async () => {
            const { app, result } = createApp(new Config());
            const res = await app.request('/', { headers: { 'Grip-Sig': 'garbage' } });
            assert.strictEqual(res.status, 501);
            assert.strictEqual(result.called, false);

            const res2 = await app.request('/', { headers: await gripSigHeaders(SECRET) });
            assert.strictEqual(res2.status, 200);
            assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
        });

        it('uses a grip value that comes from a getter', async () => {
            class GetterConfig {
                get grip() {
                    return GRIP_URL;
                }
            }
            const { app, result } = createApp(new GetterConfig());
            const res = await app.request('/', { headers: await gripSigHeaders(SECRET) });
            assert.strictEqual(res.status, 200);
            assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
        });
    });

    describe('invalid configuration', () => {
        const invalidConfigs: [ string, VerifyGripSigConfig['grip'] ][] = [
            [ 'an array that has a string entry', [ GRIP_URL ] as unknown as VerifyGripSigConfig['grip'] ],
            [ 'an object that has no control_uri', { verify_key: SECRET } as unknown as VerifyGripSigConfig['grip'] ],
            [ 'a Publisher-like object', { clients: [] } as unknown as VerifyGripSigConfig['grip'] ],
        ];
        for (const [ name, grip ] of invalidConfigs) {
            for (const gripProxyRequired of [ false, true ]) {
                it(`returns 500 and does not call the handler for ${name} (gripProxyRequired ${gripProxyRequired})`, async () => {
                    const { app, result } = createApp({ grip, gripProxyRequired });
                    const res = await app.request('/', { headers: { 'Grip-Sig': 'garbage' } });
                    assert.strictEqual(res.status, 500);
                    assert.strictEqual(result.called, false);
                });
            }
        }

        it('returns 500 for a GRIP URL that is not valid, also if the request has no Grip-Sig header', async () => {
            const { app, result } = createApp({ grip: 'not-a-url' });
            const res = await app.request('/');
            assert.strictEqual(res.status, 500);
            assert.strictEqual(result.called, false);
        });
    });

    describe('no configuration', () => {
        it('returns 500 and does not call the handler', async () => {
            const { app, result } = createApp({});
            const res = await app.request('/', { headers: await gripSigHeaders(SECRET) });
            assert.strictEqual(res.status, 500);
            assert.strictEqual(await res.text(), 'No Grip configuration provided.\n');
            assert.strictEqual(result.called, false);
        });

        it('returns 500 if the function returns a config with no grip', async () => {
            const { app, result } = createApp(() => ({ gripVerifyKey: SECRET }));
            const res = await app.request('/');
            assert.strictEqual(res.status, 500);
            assert.strictEqual(result.called, false);
        });
    });

    describe('config forms', () => {
        it('accepts a promise', async () => {
            const config: Promise<VerifyGripSigConfig> = Promise.resolve({ grip: GRIP_URL });
            const { app, result } = createApp(config);
            await app.request('/', { headers: await gripSigHeaders(SECRET) });
            assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
        });

        it('accepts a function that returns an object', async () => {
            let calls = 0;
            const { app, result } = createApp((c) => {
                calls++;
                assert.strictEqual(c.req.path, '/');
                return { grip: GRIP_URL };
            });
            await app.request('/', { headers: await gripSigHeaders(SECRET) });
            await app.request('/', { headers: await gripSigHeaders(SECRET) });
            assert.strictEqual(calls, 2);
            assert.deepStrictEqual(result.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
        });

        it('accepts a function that returns a promise', async () => {
            const { app, result } = createApp(async () => ({ grip: GRIP_URL, gripProxyRequired: true }));
            const res = await app.request('/', { headers: await gripSigHeaders(OTHER_SECRET) });
            assert.strictEqual(res.status, 501);
            assert.strictEqual(result.called, false);
        });
    });
});
