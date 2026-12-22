import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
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
// It sends one WebSocket-over-HTTP request to the server with node:http, then stops the server.
// node:http reads the body as the response headers frame it.
async function sendWsRequest(handler: Handler): Promise<RawResponse> {
    const serveGrip = new ServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` });
    const server = createServer((req, res) => {
        serveGrip(req, res, (err?: Error) => {
            if (err != null) {
                res.statusCode = 500;
                res.end('middleware error');
                return;
            }
            handler(req, res);
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = server.address() as AddressInfo;
        const gripSig = await createGripSig(SECRET);
        return await new Promise<RawResponse>((resolve, reject) => {
            const req = request({
                host: '127.0.0.1',
                port,
                method: 'POST',
                path: '/',
                headers: {
                    'Grip-Sig': gripSig,
                    'Content-Type': 'application/websocket-events',
                    'Accept': 'application/websocket-events',
                    'Connection-Id': 'conn-1',
                },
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
            req.end('OPEN\r\n');
        });
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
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
    // The body has a correct Content-Length, or it is sent with chunked encoding.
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
        [ 'Koa ctx.body = null', (res) => {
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
