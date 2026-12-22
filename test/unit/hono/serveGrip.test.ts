import { describe, it } from 'node:test';
import assert from 'node:assert';

import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { type IGripConfig } from '@fanoutio/grip';

import { serveGrip, type Env, type GripSigContext } from '../../../src/hono/index.js';
import { GripInstructAlreadyStartedError, GripInstructNotAvailableError } from '../../../src/index.js';
import { checkGripSig } from '../../../src/gripSig.js';
import { type IServeGripConfig } from '../../../src/IServeGripConfig.js';
import { createGripSig, nowSeconds, signHs256 } from '../helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const OTHER_SECRET = 'other-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';

type Captured = {
    gripKeys: string[],
    gripSig: GripSigContext,
    deprecated: GripSigContext,
};

async function runServeGrip(config: IServeGripConfig, header: string | undefined): Promise<Captured | undefined> {
    let captured: Captured | undefined;
    const app = new Hono<Env>();
    app.use(serveGrip<Env>(config));
    app.get('/', (c) => {
        captured = {
            gripKeys: Object.keys(c.var.grip).sort(),
            gripSig: c.var.gripSig,
            deprecated: {
                isProxied: c.var.grip.isProxied,
                isSigned: c.var.grip.isSigned,
                needsSigned: c.var.grip.needsSigned,
            },
        };
        return c.text('OK');
    });
    await app.request('/', header != null ? { headers: { 'Grip-Sig': header } } : undefined);
    return captured;
}

describe('Hono serveGrip', () => {

    it('sets gripSig for a valid signature', async () => {
        const captured = await runServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }, await createGripSig(SECRET));
        assert.ok(captured != null);
        assert.deepStrictEqual(captured.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
    });

    it('sets gripSig to all false if there is no Grip-Sig header', async () => {
        const captured = await runServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }, undefined);
        assert.ok(captured != null);
        assert.deepStrictEqual(captured.gripSig, { isProxied: false, isSigned: false, needsSigned: false });
    });

    it('sets the deprecated fields of c.var.grip to the values of c.var.gripSig', async () => {
        const config = { grip: `${CONTROL_URI}?verify-key=${SECRET}` };
        for (const header of [ undefined, await createGripSig(SECRET), await createGripSig(OTHER_SECRET) ]) {
            const captured = await runServeGrip(config, header);
            assert.ok(captured != null);
            assert.deepStrictEqual(captured.deprecated, captured.gripSig);
        }
    });

    it('sets grip with the fields wsContext, startInstruct, getPublisher, and the deprecated Grip-Sig fields', async () => {
        const captured = await runServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }, await createGripSig(SECRET));
        assert.ok(captured != null);
        assert.deepStrictEqual(captured.gripKeys, [ 'getPublisher', 'isProxied', 'isSigned', 'needsSigned', 'startInstruct', 'wsContext' ]);
    });

    it('does not call the handler if there is no configuration', async () => {
        const captured = await runServeGrip({}, await createGripSig(SECRET));
        assert.strictEqual(captured, undefined);
    });

    describe('gives the same results as checkGripSig', () => {
        const configs: [ string, { grip: string | IGripConfig | IGripConfig[], gripVerifyKey?: string } ][] = [
            [ 'URL with verify-key', { grip: `${CONTROL_URI}?verify-key=${SECRET}` } ],
            [ 'URL and gripVerifyKey', { grip: CONTROL_URI, gripVerifyKey: SECRET } ],
            [ 'URL without verify key', { grip: CONTROL_URI } ],
            [ 'URL with iss and key', { grip: `${CONTROL_URI}?iss=SERVICE_ID&key=${SECRET}` } ],
            [ 'object with verify_key', { grip: { control_uri: CONTROL_URI, verify_key: SECRET } } ],
            [ 'object with control_iss and key', { grip: { control_uri: CONTROL_URI, control_iss: 'SERVICE_ID', key: SECRET } } ],
            [ 'array and gripVerifyKey', { grip: [ { control_uri: CONTROL_URI }, { control_uri: 'https://pushpin.example.com/' } ], gripVerifyKey: SECRET } ],
            [ 'array with two verify keys', { grip: [ { control_uri: CONTROL_URI, verify_key: OTHER_SECRET }, { control_uri: 'https://pushpin.example.com/', verify_key: SECRET } ] } ],
            [ 'array with one verify key', { grip: [ { control_uri: CONTROL_URI, verify_key: SECRET }, { control_uri: 'https://pushpin.example.com/' } ] } ],
            [ 'empty array', { grip: [] } ],
        ];

        const headers: [ string, () => Promise<string | undefined> ][] = [
            [ 'no header', async () => undefined ],
            [ 'valid token', () => createGripSig(SECRET) ],
            [ 'wrong key', () => createGripSig('third-secret') ],
            [ 'expired token', () => signHs256({ exp: nowSeconds() - 3600 }, SECRET) ],
            [ 'no exp', () => signHs256({ iss: 'fastly' }, SECRET) ],
            [ 'garbage', async () => 'garbage' ],
        ];

        for (const [ configName, config ] of configs) {
            for (const [ headerName, createHeader ] of headers) {
                it(`${configName}, ${headerName}`, async () => {
                    const header = await createHeader();
                    const captured = await runServeGrip(config, header);
                    assert.ok(captured != null);
                    assert.deepStrictEqual(captured.gripSig, await checkGripSig(header, config));
                });
            }
        }
    });
    describe('startInstruct', () => {

        it('passes GripInstructNotAvailableError itself to onError if the request is not proxied', async () => {
            const app = new Hono<Env>();
            let caught: unknown;
            app.onError((err, c) => {
                caught = err;
                return c.text('error', 500);
            });
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                c.var.grip.startInstruct();
                return c.text('OK');
            });
            const res = await app.request('/');
            assert.strictEqual(res.status, 500);
            assert.ok(caught instanceof GripInstructNotAvailableError);
            assert.strictEqual(caught.cause, undefined);
            assert.strictEqual(typeof caught.stack, 'string');
        });

        it('passes GripInstructAlreadyStartedError itself to onError if called twice', async () => {
            const app = new Hono<Env>();
            let caught: unknown;
            app.onError((err, c) => {
                caught = err;
                return c.text('error', 500);
            });
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                c.var.grip.startInstruct();
                c.var.grip.startInstruct();
                return c.text('OK');
            });
            await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.ok(caught instanceof GripInstructAlreadyStartedError);
            assert.strictEqual(caught.cause, undefined);
        });

    });

    describe('GRIP instruction headers', () => {

        function createApp(status: number) {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                const gripInstruct = c.var.grip.startInstruct();
                gripInstruct.addChannel('test');
                gripInstruct.setHoldLongPoll(30);
                // Hono accepts a body only with a status that allows content.
                return status === 204 ? c.body(null, 204) : c.body('body', status as 200);
            });
            return app;
        }

        function createThrowingApp(onErrorStatus: number) {
            const app = new Hono<Env>();
            app.onError((_err, c) => onErrorStatus === 304 ? c.body(null, 304) : c.text('error', onErrorStatus as 500));
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                const gripInstruct = c.var.grip.startInstruct();
                gripInstruct.addChannel('test');
                gripInstruct.setHoldLongPoll();
                c.var.grip.startInstruct();
                return c.text('OK');
            });
            return app;
        }

        function assertNoGripHeaders(res: Response) {
            const gripHeaders = [ ...res.headers.keys() ].filter((key) => key.toLowerCase().startsWith('grip-'));
            assert.deepStrictEqual(gripHeaders, []);
        }

        it('does not add GRIP headers to the onError response if the handler throws after startInstruct', async () => {
            const init = { headers: { 'Grip-Sig': await createGripSig(SECRET) } };
            const res = await createThrowingApp(500).request('/', init);
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
            assert.strictEqual(await res.text(), 'error');
        });

        it('does not add GRIP headers to the onError response if onError gives status 200', async () => {
            const init = { headers: { 'Grip-Sig': await createGripSig(SECRET) } };
            const res = await createThrowingApp(200).request('/', init);
            assert.strictEqual(res.status, 200);
            assertNoGripHeaders(res);
        });

        it('keeps the status 304 of the onError response and adds no Grip-Status', async () => {
            const init = { headers: { 'Grip-Sig': await createGripSig(SECRET) } };
            const res = await createThrowingApp(304).request('/', init);
            assert.strictEqual(res.status, 304);
            assertNoGripHeaders(res);
        });

        it('does not add GRIP headers to the response of a thrown HTTPException', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                c.var.grip.startInstruct().addChannel('test');
                throw new HTTPException(404, { message: 'not found' });
            });
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 404);
            assertNoGripHeaders(res);
        });

        it('does not add GRIP headers if the handler throws a value that is not an Error', async () => {
            const app = new Hono<Env>();
            app.onError((_err, c) => c.text('error', 500));
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                c.var.grip.startInstruct().addChannel('test');
                throw 'failure';
            });
            const init = { headers: { 'Grip-Sig': await createGripSig(SECRET) } };
            let res: Response;
            try {
                res = await app.request('/', init);
            } catch (err) {
                // Hono 4 sends only an Error to onError. It throws other values from app.request().
                assert.strictEqual(err, 'failure');
                return;
            }
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
        });

        it('does not add GRIP headers if a later middleware throws after the handler returns', async () => {
            const app = new Hono<Env>();
            app.onError((_err, c) => c.text('error', 500));
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.use(async (_c, next) => {
                await next();
                throw new Error('failure');
            });
            app.get('/', (c) => {
                c.var.grip.startInstruct().addChannel('test');
                return c.text('OK');
            });
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
            assert.strictEqual(await res.text(), 'error');
        });

        it('does not add GRIP headers if a handler of a sub-app with its own onError throws', async () => {
            const subApp = new Hono<Env>();
            subApp.onError((_err, c) => c.text('sub-app error', 500));
            subApp.get('/', (c) => {
                c.var.grip.startInstruct().addChannel('test');
                throw new Error('failure');
            });
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.route('/sub', subApp);
            const res = await app.request('/sub', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
            assert.strictEqual(await res.text(), 'sub-app error');
        });

        it('does not add GRIP headers for an instruction that onError starts', async () => {
            const app = new Hono<Env>();
            app.onError((_err, c) => {
                const gripInstruct = c.var.grip.startInstruct();
                gripInstruct.addChannel('test');
                gripInstruct.setHoldLongPoll();
                return c.text('error', 200);
            });
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', () => {
                throw new Error('failure');
            });
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 200);
            assertNoGripHeaders(res);
        });

        for (const status of [ 200, 201, 204, 400, 404, 500, 503 ]) {
            it(`adds GRIP headers to a ${status} response that the handler returns`, async () => {
                const init = { headers: { 'Grip-Sig': await createGripSig(SECRET) } };
                const res = await createApp(status).request('/', init);
                assert.strictEqual(res.status, status);
                assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
                assert.strictEqual(res.headers.get('Grip-Timeout'), '30');
                assert.strictEqual(res.headers.get('Grip-Channel'), 'test');
                assert.strictEqual(res.headers.get('Grip-Status'), null);
            });
        }

        it('adds Grip-Status that the handler sets to a 200 response', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                const gripInstruct = c.var.grip.startInstruct();
                gripInstruct.addChannel('test');
                gripInstruct.setHoldLongPoll();
                gripInstruct.setStatus(404);
                return c.text('not found yet');
            });
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Grip-Status'), '404');
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
        });

        it('applies the prefix to the channel names', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}`, prefix: 'pre-' }));
            app.get('/', (c) => {
                c.var.grip.startInstruct().addChannel('test');
                return c.text('OK');
            });
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.headers.get('Grip-Channel'), 'pre-test');
        });

    });

    describe('WebSocket-over-HTTP', () => {

        async function wsRequest(app: Hono<Env>) {
            return app.request('/', {
                method: 'POST',
                headers: {
                    'Grip-Sig': await createGripSig(SECRET),
                    'Content-Type': 'application/websocket-events',
                    'Accept': 'application/websocket-events',
                    'Connection-Id': 'conn-1',
                },
                body: 'OPEN\r\n',
            });
        }

        it('does not replace the onError response with the outgoing events', async () => {
            const app = new Hono<Env>();
            app.onError((_err, c) => c.text('error', 500));
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.post('/', (c) => {
                const wsContext = c.var.grip.wsContext;
                assert.ok(wsContext != null);
                wsContext.accept();
                wsContext.send('hello');
                throw new Error('failure');
            });
            const res = await wsRequest(app);
            assert.strictEqual(res.status, 500);
            assert.strictEqual(res.headers.get('Content-Type'), 'text/plain; charset=UTF-8');
            assert.strictEqual(await res.text(), 'error');
        });

        for (const status of [ 200, 204 ]) {
            it(`does not replace a ${status} onError response with the outgoing events`, async () => {
                const app = new Hono<Env>();
                app.onError((_err, c) => status === 204 ? c.body(null, 204) : c.text('error', 200));
                app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
                app.post('/', (c) => {
                    const wsContext = c.var.grip.wsContext;
                    assert.ok(wsContext != null);
                    wsContext.accept();
                    wsContext.send('hi');
                    throw new Error('failure');
                });
                const res = await wsRequest(app);
                assert.strictEqual(res.status, status);
                assert.notStrictEqual(res.headers.get('Content-Type'), 'application/websocket-events');
                assert.strictEqual(await res.text(), status === 204 ? '' : 'error');
            });
        }

        it('does not replace a 404 response with the outgoing events', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.post('/', (c) => {
                c.var.grip.wsContext?.accept();
                return c.text('not found', 404);
            });
            const res = await wsRequest(app);
            assert.strictEqual(res.status, 404);
            assert.strictEqual(await res.text(), 'not found');
        });

        it('writes the outgoing events as the response body', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.post('/', (c) => {
                const wsContext = c.var.grip.wsContext;
                assert.ok(wsContext != null);
                assert.ok(wsContext.isOpening());
                wsContext.accept();
                wsContext.send('hello');
                return c.body(null, 200);
            });
            const res = await app.request('/', {
                method: 'POST',
                headers: {
                    'Grip-Sig': await createGripSig(SECRET),
                    'Content-Type': 'application/websocket-events',
                    'Accept': 'application/websocket-events',
                    'Connection-Id': 'conn-1',
                },
                body: 'OPEN\r\n',
            });
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Content-Type'), 'application/websocket-events');
            assert.strictEqual(await res.text(), 'OPEN\r\nTEXT 7\r\nm:hello\r\n');
        });

    });

    describe('304 response', () => {

        it('changes the status to 200, keeps the headers of the handler once, and sets Grip-Status', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => {
                const gripInstruct = c.var.grip.startInstruct();
                gripInstruct.addChannel('test');
                gripInstruct.setHoldLongPoll();
                c.header('Set-Cookie', 'a=1');
                c.header('Set-Cookie', 'b=2', { append: true });
                c.header('X-Custom', 'custom');
                c.header('ETag', '"abc"');
                return c.body(null, 304, { 'Content-Type': 'text/plain' });
            });
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Grip-Status'), '304');
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
            assert.ok(res.headers.get('Grip-Channel')?.includes('test'));
            assert.strictEqual(res.headers.get('X-Custom'), 'custom');
            assert.strictEqual(res.headers.get('ETag'), '"abc"');
            assert.strictEqual(res.headers.get('Content-Type'), 'text/plain');
            assert.deepStrictEqual(res.headers.getSetCookie(), [ 'a=1', 'b=2' ]);
        });

        it('keeps the status 304 if there is no GRIP instruction', async () => {
            const app = new Hono<Env>();
            app.use(serveGrip<Env>({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }));
            app.get('/', (c) => c.body(null, 304, { 'X-Custom': 'custom' }));
            const res = await app.request('/', { headers: { 'Grip-Sig': await createGripSig(SECRET) } });
            assert.strictEqual(res.status, 304);
            assert.strictEqual(res.headers.get('Grip-Status'), null);
        });

    });

});
