import { describe, it } from 'node:test';
import assert from 'node:assert';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { type AddressInfo } from 'node:net';

import { ServeGrip, type GripSigContext } from '../../../src/node/index.js';
import { type IServeGripConfig } from '../../../src/IServeGripConfig.js';
import { createGripSig } from '../helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const OTHER_SECRET = 'other-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';

type Captured = {
    gripSig: GripSigContext | undefined,
    deprecated: GripSigContext | undefined,
};

// Starts a local HTTP server with the middleware, sends one request, and returns the values that the handler saw.
async function capture(config: IServeGripConfig, headers: Record<string, string> = {}): Promise<Captured> {
    const serveGrip = new ServeGrip(config);
    let captured: Captured | undefined;
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
        serveGrip(req, res, () => {
            captured = {
                gripSig: req.gripSig,
                deprecated: req.grip == null ? undefined : {
                    isProxied: req.grip.isProxied,
                    isSigned: req.grip.isSigned,
                    needsSigned: req.grip.needsSigned,
                },
            };
            res.end('OK');
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const { port } = server.address() as AddressInfo;
        const res = await fetch(`http://127.0.0.1:${port}/`, { headers });
        await res.arrayBuffer();
    } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    assert.ok(captured != null);
    return captured;
}

describe('Node.js ServeGrip req.gripSig', () => {

    it('is all false if there is no Grip-Sig header', async () => {
        const captured = await capture({ grip: `${CONTROL_URI}?verify-key=${SECRET}` });
        const expected = { isProxied: false, isSigned: false, needsSigned: false };
        assert.deepStrictEqual(captured.gripSig, expected);
        assert.deepStrictEqual(captured.deprecated, expected);
    });

    it('is proxied and not signed if there is a Grip-Sig header and no verify key', async () => {
        const captured = await capture(
            { grip: CONTROL_URI },
            { 'Grip-Sig': await createGripSig(SECRET) },
        );
        const expected = { isProxied: true, isSigned: false, needsSigned: false };
        assert.deepStrictEqual(captured.gripSig, expected);
        assert.deepStrictEqual(captured.deprecated, expected);
    });

    it('is proxied and signed for a valid signature', async () => {
        const captured = await capture(
            { grip: `${CONTROL_URI}?verify-key=${SECRET}` },
            { 'Grip-Sig': await createGripSig(SECRET) },
        );
        const expected = { isProxied: true, isSigned: true, needsSigned: true };
        assert.deepStrictEqual(captured.gripSig, expected);
        assert.deepStrictEqual(captured.deprecated, expected);
    });

    it('is not proxied and not signed for a signature that is not valid', async () => {
        const captured = await capture(
            { grip: `${CONTROL_URI}?verify-key=${SECRET}` },
            { 'Grip-Sig': await createGripSig(OTHER_SECRET) },
        );
        const expected = { isProxied: false, isSigned: false, needsSigned: true };
        assert.deepStrictEqual(captured.gripSig, expected);
        assert.deepStrictEqual(captured.deprecated, expected);
    });

    it('is set when run() is called directly', async () => {
        const serveGrip = new ServeGrip({ grip: CONTROL_URI });
        const req = { headers: {} } as IncomingMessage;
        const res = {} as ServerResponse;
        assert.strictEqual(await serveGrip.run(req, res), true);
        assert.deepStrictEqual(req.gripSig, { isProxied: false, isSigned: false, needsSigned: false });
    });

    it('is typed GripSigContext | undefined', () => {
        const check = (req: IncomingMessage) => {
            const gripSig: GripSigContext | undefined = req.gripSig;
            // @ts-expect-error req.gripSig can be undefined.
            const definite: GripSigContext = req.gripSig;
            return [ gripSig, definite ];
        };
        assert.strictEqual(typeof check, 'function');
    });
});
