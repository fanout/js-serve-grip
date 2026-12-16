import { describe, it } from 'node:test';
import assert from 'node:assert';

import { Hono } from 'hono';
import { type IGripConfig } from '@fanoutio/grip';

import { serveGrip, type Env, type GripSigContext } from '../../../src/hono/index.js';
import { checkGripSig } from '../../../src/gripSig.js';
import { type IServeGripConfig } from '../../../src/IServeGripConfig.js';
import { createGripSig, nowSeconds, signHs256 } from '../helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const OTHER_SECRET = 'other-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';

type Captured = {
    grip: GripSigContext,
    gripSig: GripSigContext,
};

async function runServeGrip(config: IServeGripConfig, header: string | undefined): Promise<Captured | undefined> {
    let captured: Captured | undefined;
    const app = new Hono<Env>();
    app.use(serveGrip<Env>(config));
    app.get('/', (c) => {
        const grip = c.var.grip;
        captured = {
            // The deprecated fields of c.var.grip are compared with c.var.gripSig.
            grip: { isProxied: grip.isProxied, isSigned: grip.isSigned, needsSigned: grip.needsSigned },
            gripSig: c.var.gripSig,
        };
        return c.text('OK');
    });
    await app.request('/', header != null ? { headers: { 'Grip-Sig': header } } : undefined);
    return captured;
}

describe('Hono serveGrip', () => {

    it('sets gripSig to the same values as the fields of grip', async () => {
        const captured = await runServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }, await createGripSig(SECRET));
        assert.ok(captured != null);
        assert.deepStrictEqual(captured.gripSig, { isProxied: true, isSigned: true, needsSigned: true });
        assert.deepStrictEqual(captured.gripSig, captured.grip);
    });

    it('sets gripSig to all false if there is no Grip-Sig header', async () => {
        const captured = await runServeGrip({ grip: `${CONTROL_URI}?verify-key=${SECRET}` }, undefined);
        assert.ok(captured != null);
        assert.deepStrictEqual(captured.gripSig, { isProxied: false, isSigned: false, needsSigned: false });
        assert.deepStrictEqual(captured.gripSig, captured.grip);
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
                    assert.deepStrictEqual(captured.gripSig, captured.grip);
                    assert.deepStrictEqual(captured.gripSig, await checkGripSig(header, config));
                });
            }
        }
    });
});
