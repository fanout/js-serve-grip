import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { createServer, type Server } from 'node:http';
import { type AddressInfo } from 'node:net';

import { Hono } from 'hono';
import { type IGripConfig, parseGripUri } from '@fanoutio/grip';

import { checkGripSig, type GripSigContext } from '../../src/index.js';
import { ServeGrip } from '../../src/node/index.js';
import { serveGrip, type Env } from '../../src/hono/index.js';
import { verifyGripSig } from '../../src/hono/verify/index.js';
import { applyGripVerifyKey } from '../../src/gripConfig.js';
import { createEs256GripSig, createEs256KeyPair, createGripSig } from './helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const OTHER_SECRET = 'other-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';
const OTHER_CONTROL_URI = 'https://pushpin.example.com/';

const NOT_PROXIED: GripSigContext = { isProxied: false, isSigned: false, needsSigned: false };
const NOT_VALID: GripSigContext = { isProxied: false, isSigned: false, needsSigned: true };
const SIGNED: GripSigContext = { isProxied: true, isSigned: true, needsSigned: true };

type VerifyKey = string | Uint8Array | JsonWebKey | CryptoKey;

type GripSigConfig = {
    grip: string | IGripConfig | IGripConfig[],
    gripVerifyKey?: VerifyKey,
};

type KeyCase = {
    name: string,
    verifyKey: VerifyKey,
    // Creates a token that verifyKey accepts.
    createValid: () => Promise<string>,
    // Creates a token that is signed with a different key of the same type.
    createNotValid: () => Promise<string>,
};

type Runner = {
    name: string,
    run: (config: GripSigConfig, header: string | undefined) => Promise<GripSigContext>,
};

const textEncoder = new TextEncoder();

function base64UrlEncode(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64url');
}

async function createKeyCases(): Promise<KeyCase[]> {
    const keyPair = await createEs256KeyPair();
    const otherKeyPair = await createEs256KeyPair();
    const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
    const hmacKey = await crypto.subtle.importKey(
        'raw',
        textEncoder.encode(SECRET),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        [ 'verify' ],
    );

    return [
        {
            name: 'string',
            verifyKey: SECRET,
            createValid: () => createGripSig(SECRET),
            createNotValid: () => createGripSig(OTHER_SECRET),
        },
        {
            name: 'Uint8Array',
            verifyKey: textEncoder.encode(SECRET),
            createValid: () => createGripSig(SECRET),
            createNotValid: () => createGripSig(OTHER_SECRET),
        },
        {
            name: 'JsonWebKey (EC public key)',
            verifyKey: publicJwk,
            createValid: () => createEs256GripSig(keyPair.privateKey),
            createNotValid: () => createEs256GripSig(otherKeyPair.privateKey),
        },
        {
            name: 'JsonWebKey (oct)',
            verifyKey: { kty: 'oct', k: base64UrlEncode(textEncoder.encode(SECRET)) },
            createValid: () => createGripSig(SECRET),
            createNotValid: () => createGripSig(OTHER_SECRET),
        },
        {
            name: 'CryptoKey (EC public key)',
            verifyKey: keyPair.publicKey,
            createValid: () => createEs256GripSig(keyPair.privateKey),
            createNotValid: () => createEs256GripSig(otherKeyPair.privateKey),
        },
        {
            name: 'CryptoKey (HMAC secret)',
            verifyKey: hmacKey,
            createValid: () => createGripSig(SECRET),
            createNotValid: () => createGripSig(OTHER_SECRET),
        },
    ];
}

function gripForms(verifyKey: VerifyKey): [ string, GripSigConfig ][] {
    return [
        [ 'GRIP URL', { grip: CONTROL_URI, gripVerifyKey: verifyKey } ],
        [ 'config object', { grip: { control_uri: CONTROL_URI }, gripVerifyKey: verifyKey } ],
        [
            'array of config objects',
            { grip: [ { control_uri: CONTROL_URI }, { control_uri: OTHER_CONTROL_URI } ], gripVerifyKey: verifyKey },
        ],
    ];
}

async function runHonoServeGrip(config: GripSigConfig, header: string | undefined): Promise<GripSigContext> {
    let gripSig: GripSigContext | undefined;
    const app = new Hono<Env>();
    app.use(serveGrip<Env>(config));
    app.get('/', (c) => {
        gripSig = c.var.gripSig;
        return c.text('OK');
    });
    const res = await app.request('/', header != null ? { headers: { 'Grip-Sig': header } } : undefined);
    assert.strictEqual(res.status, 200);
    assert.ok(gripSig != null);
    return gripSig;
}

async function runHonoVerifyGripSig(config: GripSigConfig, header: string | undefined): Promise<GripSigContext> {
    let gripSig: GripSigContext | undefined;
    const app = new Hono<Env>();
    app.use(verifyGripSig<Env>(config));
    app.get('/', (c) => {
        gripSig = c.var.gripSig;
        return c.text('OK');
    });
    const res = await app.request('/', header != null ? { headers: { 'Grip-Sig': header } } : undefined);
    assert.strictEqual(res.status, 200);
    assert.ok(gripSig != null);
    return gripSig;
}

// Runs the Node.js ServeGrip on an HTTP server and returns the fields of req.grip.
let nodeServer: Server | undefined;
let nodeConfig: GripSigConfig | undefined;

async function runNodeServeGrip(config: GripSigConfig, header: string | undefined): Promise<GripSigContext> {
    assert.ok(nodeServer != null);
    nodeConfig = config;
    const { port } = nodeServer.address() as AddressInfo;
    const res = await fetch(
        `http://127.0.0.1:${port}/`,
        header != null ? { headers: { 'Grip-Sig': header } } : undefined,
    );
    assert.strictEqual(res.status, 200);
    return await res.json() as GripSigContext;
}

const runners: Runner[] = [
    { name: 'checkGripSig', run: (config, header) => checkGripSig(header, config) },
    { name: 'Hono verifyGripSig', run: runHonoVerifyGripSig },
    { name: 'Hono serveGrip', run: runHonoServeGrip },
    { name: 'Node.js ServeGrip', run: runNodeServeGrip },
];

describe('gripVerifyKey types', async () => {

    before(async () => {
        nodeServer = createServer((req, res) => {
            assert.ok(nodeConfig != null);
            const serveGripInstance = new ServeGrip(nodeConfig);
            serveGripInstance(req, res, (err) => {
                if (err != null) {
                    res.statusCode = 500;
                    res.end(String(err));
                    return;
                }
                const grip = req.grip;
                assert.ok(grip != null);
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({
                    isProxied: grip.isProxied,
                    isSigned: grip.isSigned,
                    needsSigned: grip.needsSigned,
                }));
            });
        });
        await new Promise<void>((resolve) => nodeServer?.listen(0, '127.0.0.1', resolve));
    });

    after(async () => {
        await new Promise<void>((resolve, reject) => nodeServer?.close((err) => err != null ? reject(err) : resolve()));
    });

    const keyCases = await createKeyCases();

    for (const runner of runners) {
        describe(runner.name, () => {
            for (const keyCase of keyCases) {
                for (const [ formName, config ] of gripForms(keyCase.verifyKey)) {
                    it(`${keyCase.name}, ${formName}: accepts a valid token`, async () => {
                        assert.deepStrictEqual(await runner.run(config, await keyCase.createValid()), SIGNED);
                    });

                    it(`${keyCase.name}, ${formName}: rejects a token signed with a different key`, async () => {
                        assert.deepStrictEqual(await runner.run(config, await keyCase.createNotValid()), NOT_VALID);
                    });

                    it(`${keyCase.name}, ${formName}: rejects a token that is not valid`, async () => {
                        assert.deepStrictEqual(await runner.run(config, 'garbage'), NOT_VALID);
                    });

                    it(`${keyCase.name}, ${formName}: is not proxied without a Grip-Sig header`, async () => {
                        assert.deepStrictEqual(await runner.run(config, undefined), NOT_PROXIED);
                    });
                }

                it(`${keyCase.name}: does not replace the verify-key of a GRIP URL`, async () => {
                    const config = { grip: `${CONTROL_URI}?verify-key=${OTHER_SECRET}`, gripVerifyKey: keyCase.verifyKey };
                    assert.deepStrictEqual(await runner.run(config, await createGripSig(OTHER_SECRET)), SIGNED);
                    assert.deepStrictEqual(await runner.run(config, await keyCase.createValid()), NOT_VALID);
                });

                it(`${keyCase.name}: does not replace the verify_key of a config object`, async () => {
                    const config = {
                        grip: { control_uri: CONTROL_URI, verify_key: OTHER_SECRET },
                        gripVerifyKey: keyCase.verifyKey,
                    };
                    assert.deepStrictEqual(await runner.run(config, await createGripSig(OTHER_SECRET)), SIGNED);
                    assert.deepStrictEqual(await runner.run(config, await keyCase.createValid()), NOT_VALID);
                });
            }
        });
    }

});

describe('applyGripVerifyKey', () => {

    it('returns the GRIP URL if there is no gripVerifyKey', () => {
        const grip = `${CONTROL_URI}?verify-key=${SECRET}`;
        assert.strictEqual(applyGripVerifyKey(grip), grip);
    });

    it('parses the GRIP URL and sets verify_key to the gripVerifyKey object', async () => {
        const { publicKey } = await createEs256KeyPair();
        const grip = 'https://user:pass@pushpin.example.com/path/?iss=ISS&key=KEY&verify-iss=VISS';
        const result = applyGripVerifyKey(grip, publicKey);
        assert.ok(Array.isArray(result));
        assert.strictEqual(result.length, 1);
        assert.deepStrictEqual({ ...result[0], verify_key: undefined }, { ...parseGripUri(grip), verify_key: undefined });
        assert.strictEqual(result[0].verify_key, publicKey);
    });

    it('keeps the verify-key of the GRIP URL', () => {
        const grip = `${CONTROL_URI}?verify-key=${SECRET}`;
        const result = applyGripVerifyKey(grip, { kty: 'oct', k: 'b3RoZXI' });
        assert.deepStrictEqual(result, [ parseGripUri(grip) ]);
    });

    it('sets the same Uint8Array as verify_key', () => {
        const keyBytes = textEncoder.encode(SECRET);
        const result = applyGripVerifyKey(CONTROL_URI, keyBytes);
        assert.ok(Array.isArray(result));
        assert.strictEqual(result[0].verify_key, keyBytes);
    });

    it('does not change the config objects', () => {
        const jwk: JsonWebKey = { kty: 'oct', k: 'c2VjcmV0' };
        const gripEntry: IGripConfig = { control_uri: CONTROL_URI };
        const result = applyGripVerifyKey([ gripEntry ], jwk);
        assert.deepStrictEqual(gripEntry, { control_uri: CONTROL_URI });
        assert.deepStrictEqual(result, [ { control_uri: CONTROL_URI, verify_key: jwk } ]);
    });

});
