import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
    Agent,
    createServer,
    request,
    type IncomingHttpHeaders,
    type IncomingMessage,
    type ServerResponse,
} from 'node:http';
import { type AddressInfo } from 'node:net';

import { ServeGrip } from '../../../src/node/index.js';
import { createGripSig } from '../helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';
const EVENTS = 'OPEN\r\nTEXT 7\r\nm:hello\r\n';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

type RawResponse = {
    status: number;
    headers: IncomingHttpHeaders;
    body: string;
};

// Starts a local HTTP server that runs the middleware as Express does (exec), then the handler.
// It calls the test function with the port, then stops the server.
// It returns the result of the test function and the number of connections to the server.
async function withServer<T>(
    handler: Handler,
    test: (port: number) => Promise<T>,
): Promise<{ result: T, connections: number }> {
    const serveGrip = new ServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` });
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
                // The client gets an error, so the test fails at once.
                res.destroy();
            }
        });
    });
    let connections = 0;
    server.on('connection', () => connections++);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = server.address() as AddressInfo;
        const result = await test(port);
        return { result, connections };
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
}

// Sends one request with node:http. node:http reads the body as the response headers frame it.
async function sendRequest(
    port: number,
    options: { method: string, headers: Record<string, string>, body?: string, agent?: Agent },
): Promise<RawResponse> {
    return new Promise<RawResponse>((resolve, reject) => {
        const req = request({
            host: '127.0.0.1',
            port,
            path: '/',
            method: options.method,
            headers: options.headers,
            agent: options.agent,
        }, (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (chunk: Buffer) => chunks.push(chunk));
            res.on('end', () => resolve({
                status: res.statusCode!,
                headers: res.headers,
                body: Buffer.concat(chunks).toString('utf8'),
            }));
            res.on('error', reject);
        });
        req.on('error', reject);
        req.setTimeout(5000, () => req.destroy(new Error('No response in 5 seconds')));
        req.end(options.body);
    });
}

async function sendWsRequestTo(port: number, agent?: Agent): Promise<RawResponse> {
    return sendRequest(port, {
        method: 'POST',
        headers: {
            'Grip-Sig': await createGripSig(SECRET),
            'Content-Type': 'application/websocket-events',
            'Accept': 'application/websocket-events',
            'Connection-Id': 'conn-1',
        },
        body: 'OPEN\r\n',
        agent,
    });
}

// Sends one WebSocket-over-HTTP request to a new server that runs the handler.
async function sendWsRequest(handler: Handler): Promise<RawResponse> {
    return (await withServer(handler, (port) => sendWsRequestTo(port))).result;
}

// Accepts the connection and sends one message, then lets the handler end the response.
function wsHandler(endResponse: (res: ServerResponse) => void): Handler {
    return (req, res) => {
        const wsContext = req.grip!.wsContext;
        assert.ok(wsContext != null);
        wsContext.accept();
        wsContext.send('hello');
        endResponse(res);
    };
}

function assertEventsResponse(res: RawResponse) {
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers['content-type'], 'application/websocket-events');
    assert.strictEqual(res.headers['sec-websocket-extensions'], 'grip');
    assert.strictEqual(res.body, EVENTS);
    // The body has a correct Content-Length, or (for HTTP/1.1) chunked encoding.
    if (res.headers['content-length'] != null) {
        assert.strictEqual(res.headers['content-length'], String(Buffer.byteLength(EVENTS)));
    } else {
        assert.strictEqual(res.headers['transfer-encoding'], 'chunked');
    }
}

// Calls the res methods that Express 4 and 5 call in res.send() for a string body.
function expressSend(res: ServerResponse, body: string, contentType: string) {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(Buffer.byteLength(body)));
    if (res.statusCode === 204 || res.statusCode === 304) {
        res.removeHeader('Content-Type');
        res.removeHeader('Content-Length');
        res.removeHeader('Transfer-Encoding');
        body = '';
    }
    res.end(body, 'utf8');
}

describe('Node.js ServeGrip WebSocket-over-HTTP response body', () => {

    const cases: [ string, (res: ServerResponse) => void ][] = [
        [ 'res.end()', (res) => res.end() ],
        [ 'res.end(chunk)', (res) => res.end('app body') ],
        [ 'res.writeHead(200) then res.end()', (res) => {
            res.writeHead(200);
            res.end();
        } ],
        [ 'res.writeHead(200, headers) with Content-Length then res.end(chunk)', (res) => {
            res.writeHead(200, { 'Content-Length': '2' });
            res.end('OK');
        } ],
        [ 'res.writeHead(200).end()', (res) => {
            res.writeHead(200).end();
        } ],
        [ 'res.writeHead(204) then res.end()', (res) => {
            res.writeHead(204);
            res.end();
        } ],
        [ 'statusCode = 204 then res.end()', (res) => {
            res.statusCode = 204;
            res.end();
        } ],
        [ 'Content-Length set with setHeader then res.end()', (res) => {
            res.setHeader('Content-Length', '5');
            res.end();
        } ],
        [ 'Express res.send(\'\')', (res) => {
            expressSend(res, '', 'text/html; charset=utf-8');
        } ],
        [ 'Express res.sendStatus(200)', (res) => {
            res.statusCode = 200;
            expressSend(res, 'OK', 'text/plain; charset=utf-8');
        } ],
        [ 'Express res.sendStatus(204)', (res) => {
            res.statusCode = 204;
            expressSend(res, 'No Content', 'text/plain; charset=utf-8');
        } ],
        [ 'Express res.json()', (res) => {
            expressSend(res, JSON.stringify({ a: 1 }), 'application/json; charset=utf-8');
        } ],
        [ 'a framework removes Content-Length and Transfer-Encoding for an empty body', (res) => {
            res.statusCode = 204;
            res.removeHeader('Content-Type');
            res.removeHeader('Content-Length');
            res.removeHeader('Transfer-Encoding');
            res.end();
        } ],
        [ 'Transfer-Encoding: chunked set with setHeader then res.end(chunk)', (res) => {
            res.setHeader('Transfer-Encoding', 'chunked');
            res.end('app body');
        } ],
    ];

    for (const [ name, endResponse ] of cases) {
        it(`sends only the encoded events after ${name}`, async () => {
            assertEventsResponse(await sendWsRequest(wsHandler(endResponse)));
        });
    }

    it('calls the callback of res.end(callback)', async () => {
        let called = false;
        const res = await sendWsRequest(wsHandler((res) => {
            res.end(() => {
                called = true;
            });
        }));
        assertEventsResponse(res);
        assert.ok(called);
    });

    it('calls the callback of res.end(chunk, callback)', async () => {
        let called = false;
        const res = await sendWsRequest(wsHandler((res) => {
            res.end('app body', () => {
                called = true;
            });
        }));
        assertEventsResponse(res);
        assert.ok(called);
    });

    it('calls the callback of res.end(chunk, encoding, callback)', async () => {
        let called = false;
        const res = await sendWsRequest(wsHandler((res) => {
            res.end('app body', 'utf8', () => {
                called = true;
            });
        }));
        assertEventsResponse(res);
        assert.ok(called);
    });

    it('sends an empty body when there are no outgoing events', async () => {
        const res = await sendWsRequest((_req, res) => {
            expressSend(res, 'app body', 'text/plain; charset=utf-8');
        });
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers['content-type'], 'application/websocket-events');
        assert.strictEqual(res.headers['content-length'], undefined);
        assert.strictEqual(res.body, '');
    });

    it('does not write the events again when res.end() is called a second time', async () => {
        const errorEvents: Error[] = [];
        let secondEndCalled = false;
        const res = await sendWsRequest(wsHandler((res) => {
            res.on('error', (err) => errorEvents.push(err));
            res.end();
            res.end(() => {
                secondEndCalled = true;
            });
        }));
        assertEventsResponse(res);
        await new Promise((resolve) => setImmediate(resolve));
        // A write after the end of the response emits an 'error' event.
        // The argument of the callback depends on the Node.js version, so the test does not check it.
        assert.deepStrictEqual(errorEvents, []);
        assert.strictEqual(secondEndCalled, true);
    });

    it('sends two responses on one keep-alive connection', async () => {
        const agent = new Agent({ keepAlive: true, maxSockets: 1 });
        try {
            const { result, connections } = await withServer(wsHandler((res) => {
                res.statusCode = 204;
                expressSend(res, 'No Content', 'text/plain; charset=utf-8');
            }), async (port) => [
                await sendWsRequestTo(port, agent),
                await sendWsRequestTo(port, agent),
            ]);
            assert.strictEqual(connections, 1);
            for (const res of result) {
                assertEventsResponse(res);
            }
        } finally {
            agent.destroy();
        }
    });

    it('does not change a response that has a status other than 200 or 204', async () => {
        const res = await sendWsRequest(wsHandler((res) => {
            res.statusCode = 400;
            expressSend(res, 'bad request', 'text/plain; charset=utf-8');
        }));
        assert.strictEqual(res.status, 400);
        assert.strictEqual(res.headers['content-type'], 'text/plain; charset=utf-8');
        assert.strictEqual(res.headers['content-length'], '11');
        assert.strictEqual(res.body, 'bad request');
    });

});

describe('Node.js ServeGrip GRIP instruction response', () => {

    it('returns the response from res.writeHead()', async () => {
        const { result: res } = await withServer((_req, res) => {
            const gripInstruct = res.grip!.startInstruct();
            gripInstruct.addChannel('test');
            gripInstruct.setHoldStream();
            res.writeHead(200, { 'Content-Type': 'text/plain' }).end('[stream open]\n');
        }, async (port) => sendRequest(port, {
            method: 'GET',
            headers: { 'Grip-Sig': await createGripSig(SECRET) },
        }));
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers['grip-hold'], 'stream');
        assert.strictEqual(res.headers['grip-channel'], 'test');
        assert.strictEqual(res.body, '[stream open]\n');
    });

});
