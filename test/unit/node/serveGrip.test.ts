import { describe, it } from 'node:test';
import assert from 'node:assert';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { type AddressInfo } from 'node:net';

import { ServeGrip } from '../../../src/node/index.js';
import { type IServeGripConfig } from '../../../src/IServeGripConfig.js';
import { createGripSig } from '../helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';
const CONFIG: IServeGripConfig = { grip: `${CONTROL_URI}?verify-key=${SECRET}` };

type Handler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

// Starts a local HTTP server with the listener, sends one request to it, then stops the server.
async function sendRequest(
    listener: (req: IncomingMessage, res: ServerResponse) => void,
    init: RequestInit,
): Promise<Response> {
    const server = createServer(listener);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = server.address() as AddressInfo;
        const res = await fetch(`http://127.0.0.1:${port}/`, init);
        // Read the body before the server stops.
        const body = await res.arrayBuffer();
        return new Response(res.status === 204 || res.status === 304 ? null : body, {
            status: res.status,
            headers: res.headers,
        });
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}

// Runs the middleware as Express does (exec), then the handler.
// If the handler throws, the server sends a 500 response, like an error handler of Express.
async function runServeGrip(
    handler: Handler,
    init: RequestInit = {},
    config: IServeGripConfig = CONFIG,
): Promise<Response> {
    const serveGrip = new ServeGrip(config);
    return sendRequest((req, res) => {
        serveGrip(req, res, (err?: Error) => {
            if (err != null) {
                res.statusCode = 500;
                res.end('middleware error');
                return;
            }
            try {
                void handler(req, res);
            } catch {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'text/plain');
                res.end('error');
            }
        });
    }, init);
}

// Runs the Koa middleware (koa) with a context that has only req and res, then the handler as the next middleware.
// If the middleware rejects, the server sends a response from the error, as ctx.onerror of Koa does.
// The rejected value is given to onRejected.
async function runServeGripKoa(
    handler: Handler,
    init: RequestInit = {},
    onRejected: (err: unknown) => void = () => {},
    errorStatus: number = 500,
): Promise<Response> {
    const serveGrip = new ServeGrip(CONFIG);
    return sendRequest((req, res) => {
        serveGrip.koa({ req, res }, async () => handler(req, res)).then(
            () => {
                if (!res.writableEnded) {
                    res.end();
                }
            },
            (err: unknown) => {
                onRejected(err);
                res.statusCode = errorStatus;
                res.setHeader('Content-Type', 'text/plain');
                res.end('error');
            },
        );
    }, init);
}

async function proxiedInit(): Promise<RequestInit> {
    return { headers: { 'Grip-Sig': await createGripSig(SECRET) } };
}

function startHold(res: ServerResponse) {
    const gripInstruct = res.grip!.startInstruct();
    gripInstruct.addChannel('test');
    gripInstruct.setHoldLongPoll(30);
    return gripInstruct;
}

function assertNoGripHeaders(res: Response) {
    const gripHeaders = [ ...res.headers.keys() ].filter((key) => key.toLowerCase().startsWith('grip-'));
    assert.deepStrictEqual(gripHeaders, []);
}

describe('Node.js ServeGrip', () => {

    describe('GRIP instruction headers', () => {

        for (const status of [ 200, 201, 204, 400, 404, 500, 503 ]) {
            it(`adds GRIP headers to a ${status} response set with statusCode`, async () => {
                const res = await runServeGrip((_req, res) => {
                    startHold(res);
                    res.statusCode = status;
                    res.end(status === 204 ? undefined : 'body');
                }, await proxiedInit());
                assert.strictEqual(res.status, status);
                assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
                assert.strictEqual(res.headers.get('Grip-Timeout'), '30');
                assert.strictEqual(res.headers.get('Grip-Channel'), 'test');
                assert.strictEqual(res.headers.get('Grip-Status'), null);
            });
        }

        it('adds GRIP headers to a 404 response set with writeHead', async () => {
            const res = await runServeGrip((_req, res) => {
                startHold(res);
                res.writeHead(404, 'Not Found', { 'X-Custom': 'custom' });
                res.end('body');
            }, await proxiedInit());
            assert.strictEqual(res.status, 404);
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
            assert.strictEqual(res.headers.get('X-Custom'), 'custom');
            assert.strictEqual(await res.text(), 'body');
        });

        it('adds GRIP headers to the response of an error handler after the handler throws', async () => {
            // The middleware cannot see the errors that go to an error handler of Express.
            const res = await runServeGrip((_req, res) => {
                startHold(res);
                res.grip!.startInstruct();
                res.end('OK');
            }, await proxiedInit());
            assert.strictEqual(res.status, 500);
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
            assert.strictEqual(await res.text(), 'error');
        });

        it('adds Grip-Status that the handler sets to a 200 response', async () => {
            const res = await runServeGrip((_req, res) => {
                startHold(res).setStatus(404);
                res.end('not found yet');
            }, await proxiedInit());
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Grip-Status'), '404');
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
        });

        it('applies the prefix to the channel names', async () => {
            const res = await runServeGrip((_req, res) => {
                res.grip!.startInstruct().addChannel('test');
                res.end('OK');
            }, await proxiedInit(), { ...CONFIG, prefix: 'pre-' });
            assert.strictEqual(res.headers.get('Grip-Channel'), 'pre-test');
        });

    });

    describe('304 response', () => {

        it('changes the status to 200 and sets Grip-Status', async () => {
            const res = await runServeGrip((_req, res) => {
                startHold(res);
                res.setHeader('ETag', '"abc"');
                res.statusCode = 304;
                res.end();
            }, await proxiedInit());
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Grip-Status'), '304');
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
            assert.strictEqual(res.headers.get('Grip-Channel'), 'test');
            assert.strictEqual(res.headers.get('ETag'), '"abc"');
        });

        it('keeps the status 304 if there is no GRIP instruction', async () => {
            const res = await runServeGrip((_req, res) => {
                res.statusCode = 304;
                res.end();
            }, await proxiedInit());
            assert.strictEqual(res.status, 304);
            assert.strictEqual(res.headers.get('Grip-Status'), null);
        });

    });

    describe('Koa middleware', () => {

        it('does not add GRIP headers to the error response if the handler throws after startInstruct', async () => {
            const error = new Error('failure');
            let rejected: unknown;
            const res = await runServeGripKoa((_req, res) => {
                startHold(res);
                throw error;
            }, await proxiedInit(), (err) => (rejected = err));
            assert.strictEqual(rejected, error);
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
            assert.strictEqual(await res.text(), 'error');
        });

        it('does not add GRIP headers to the error response if the async handler rejects', async () => {
            const res = await runServeGripKoa(async (_req, res) => {
                startHold(res);
                await Promise.resolve();
                throw new Error('failure');
            }, await proxiedInit());
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
        });

        it('does not add GRIP headers or change a 304 status of the error response', async () => {
            const res = await runServeGripKoa((_req, res) => {
                startHold(res);
                throw new Error('failure');
            }, await proxiedInit(), undefined, 304);
            assert.strictEqual(res.status, 304);
            assertNoGripHeaders(res);
        });

        it('adds GRIP headers to a 404 response that the handler sends', async () => {
            const res = await runServeGripKoa((_req, res) => {
                startHold(res);
                res.statusCode = 404;
                res.end('not found');
            }, await proxiedInit());
            assert.strictEqual(res.status, 404);
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
            assert.strictEqual(res.headers.get('Grip-Channel'), 'test');
        });

        it('changes a 304 response that the handler sends to 200 and sets Grip-Status', async () => {
            const res = await runServeGripKoa((_req, res) => {
                startHold(res);
                res.statusCode = 304;
                res.end();
            }, await proxiedInit());
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Grip-Status'), '304');
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
        });

    });

    describe('WebSocket-over-HTTP', () => {

        async function wsInit(): Promise<RequestInit> {
            return {
                method: 'POST',
                headers: {
                    'Grip-Sig': await createGripSig(SECRET),
                    'Content-Type': 'application/websocket-events',
                    'Accept': 'application/websocket-events',
                    'Connection-Id': 'conn-1',
                },
                body: 'OPEN\r\n',
            };
        }

        it('writes the outgoing events as the response body', async () => {
            const res = await runServeGrip((req, res) => {
                const wsContext = req.grip!.wsContext;
                assert.ok(wsContext != null);
                wsContext.accept();
                wsContext.send('hello');
                res.end();
            }, await wsInit());
            assert.strictEqual(res.status, 200);
            assert.strictEqual(res.headers.get('Content-Type'), 'application/websocket-events');
            assert.strictEqual(await res.text(), 'OPEN\r\nTEXT 7\r\nm:hello\r\n');
        });

        it('does not write the outgoing events to the error response if the handler throws', async () => {
            const res = await runServeGrip((req) => {
                const wsContext = req.grip!.wsContext;
                assert.ok(wsContext != null);
                wsContext.accept();
                wsContext.send('hello');
                throw new Error('failure');
            }, await wsInit());
            assert.strictEqual(res.status, 500);
            assert.strictEqual(res.headers.get('Content-Type'), 'text/plain');
            assert.strictEqual(await res.text(), 'error');
        });

        it('does not write the outgoing events to a 404 response', async () => {
            const res = await runServeGrip((req, res) => {
                req.grip!.wsContext?.accept();
                res.statusCode = 404;
                res.end('not found');
            }, await wsInit());
            assert.strictEqual(res.status, 404);
            assert.strictEqual(await res.text(), 'not found');
        });

    });

});
