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

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

// Starts a local HTTP server that runs the middleware, then the handler.
// If the handler throws, the server sends a 500 response, like an error handler of Express.
// Sends one request to the server, then stops the server.
async function runServeGrip(
    handler: Handler,
    init: RequestInit = {},
    config: IServeGripConfig = CONFIG,
): Promise<Response> {
    const serveGrip = new ServeGrip(config);
    const server = createServer((req, res) => {
        serveGrip(req, res, (err?: Error) => {
            if (err != null) {
                res.statusCode = 500;
                res.end('middleware error');
                return;
            }
            try {
                handler(req, res);
            } catch {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'text/plain');
                res.end('error');
            }
        });
    });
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

    describe('GRIP instruction headers and the response status', () => {

        it('does not add GRIP headers to the error response if the handler throws after startInstruct', async () => {
            const res = await runServeGrip((_req, res) => {
                startHold(res);
                res.grip!.startInstruct();
                res.end('OK');
            }, await proxiedInit());
            assert.strictEqual(res.status, 500);
            assertNoGripHeaders(res);
            assert.strictEqual(await res.text(), 'error');
        });

        for (const status of [ 400, 404, 500, 503 ]) {
            it(`does not add GRIP headers to a ${status} response set with statusCode`, async () => {
                const res = await runServeGrip((_req, res) => {
                    startHold(res);
                    res.statusCode = status;
                    res.end('body');
                }, await proxiedInit());
                assert.strictEqual(res.status, status);
                assertNoGripHeaders(res);
                assert.strictEqual(await res.text(), 'body');
            });
        }

        it('does not add GRIP headers to a 404 response set with writeHead', async () => {
            const res = await runServeGrip((_req, res) => {
                startHold(res);
                res.writeHead(404, 'Not Found', { 'X-Custom': 'custom' });
                res.end('body');
            }, await proxiedInit());
            assert.strictEqual(res.status, 404);
            assertNoGripHeaders(res);
            assert.strictEqual(res.headers.get('X-Custom'), 'custom');
            assert.strictEqual(await res.text(), 'body');
        });

        for (const status of [ 200, 201, 204 ]) {
            it(`adds GRIP headers to a ${status} response`, async () => {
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

        it('adds GRIP headers to a 201 response set with writeHead', async () => {
            const res = await runServeGrip((_req, res) => {
                startHold(res);
                res.writeHead(201, { 'X-Custom': 'custom' });
                res.end('body');
            }, await proxiedInit());
            assert.strictEqual(res.status, 201);
            assert.strictEqual(res.headers.get('Grip-Hold'), 'response');
            assert.strictEqual(res.headers.get('X-Custom'), 'custom');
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
