import { describe, it } from 'node:test';
import assert from 'node:assert';

import { type IGripConfig } from '@fanoutio/grip';

import { checkGripSig, type GripSigContext } from '../../src/index.js';
import { createGripSig, nowSeconds, signHs256 } from './helpers/gripSig.js';

const SECRET = 'grip-verify-secret';
const OTHER_SECRET = 'other-secret';
const CONTROL_URI = 'https://api.fastly.com/service/SERVICE_ID';

const NOT_PROXIED: GripSigContext = { isProxied: false, isSigned: false, needsSigned: false };
const NOT_VALID: GripSigContext = { isProxied: false, isSigned: false, needsSigned: true };
const SIGNED: GripSigContext = { isProxied: true, isSigned: true, needsSigned: true };
const PROXIED_NOT_SIGNED: GripSigContext = { isProxied: true, isSigned: false, needsSigned: false };

describe('checkGripSig', () => {

    describe('GRIP URL', () => {
        it('accepts a token signed with the verify-key of the URL', async () => {
            const grip = `${CONTROL_URI}?verify-key=${SECRET}`;
            const header = await createGripSig(SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip }), SIGNED);
        });

        it('rejects a token signed with a different key', async () => {
            const grip = `${CONTROL_URI}?verify-key=${SECRET}`;
            const header = await createGripSig(OTHER_SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip }), NOT_VALID);
        });

        it('adds gripVerifyKey to a URL that has no verify-key', async () => {
            const header = await createGripSig(SECRET);
            assert.deepStrictEqual(
                await checkGripSig(header, { grip: CONTROL_URI, gripVerifyKey: SECRET }),
                SIGNED,
            );
        });

        it('adds gripVerifyKey as Uint8Array to a URL that has no verify-key', async () => {
            const keyBytes = new TextEncoder().encode(SECRET);
            const header = await createGripSig(keyBytes);
            assert.deepStrictEqual(
                await checkGripSig(header, { grip: CONTROL_URI, gripVerifyKey: keyBytes }),
                SIGNED,
            );
        });

        it('keeps the verify-key of the URL when gripVerifyKey is also given', async () => {
            const grip = `${CONTROL_URI}?verify-key=${SECRET}`;
            const config = { grip, gripVerifyKey: OTHER_SECRET };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), config), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), config), NOT_VALID);
        });

        it('checks verify-iss', async () => {
            const grip = `${CONTROL_URI}?verify-key=${SECRET}&verify-iss=expected-iss`;
            assert.deepStrictEqual(
                await checkGripSig(await createGripSig(SECRET, { iss: 'expected-iss' }), { grip }),
                SIGNED,
            );
            assert.deepStrictEqual(
                await checkGripSig(await createGripSig(SECRET, { iss: 'other-iss' }), { grip }),
                NOT_VALID,
            );
        });

        it('uses the key of the URL as the verify key when iss is set and the key is symmetric', async () => {
            const grip = `${CONTROL_URI}?iss=SERVICE_ID&key=${SECRET}`;
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip }), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), NOT_VALID);
        });

        it('treats a URL without a verify key as proxied but not signed', async () => {
            const header = await createGripSig(SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip: CONTROL_URI }), PROXIED_NOT_SIGNED);
            assert.deepStrictEqual(await checkGripSig('garbage', { grip: CONTROL_URI }), PROXIED_NOT_SIGNED);
        });
    });

    describe('config objects', () => {
        it('accepts a token signed with verify_key of an object', async () => {
            const grip: IGripConfig = { control_uri: CONTROL_URI, verify_key: SECRET };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip }), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), NOT_VALID);
        });

        it('accepts a token signed with the verify key of any object in an array', async () => {
            const grip: IGripConfig[] = [
                { control_uri: CONTROL_URI, verify_key: SECRET },
                { control_uri: 'https://pushpin.example.com/', verify_key: OTHER_SECRET },
            ];
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip }), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig('third-secret'), { grip }), NOT_VALID);
        });

        it('treats the request as proxied but not signed if an object in the array has no verify key', async () => {
            const grip: IGripConfig[] = [
                { control_uri: CONTROL_URI, verify_key: SECRET },
                { control_uri: 'https://pushpin.example.com/' },
            ];
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), PROXIED_NOT_SIGNED);
        });

        it('adds gripVerifyKey to objects that have no verify_key', async () => {
            const grip: IGripConfig[] = [
                { control_uri: CONTROL_URI },
                { control_uri: 'https://pushpin.example.com/' },
            ];
            const config = { grip, gripVerifyKey: SECRET };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), config), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), config), NOT_VALID);
        });

        it('keeps verify_key of an object when gripVerifyKey is also given', async () => {
            const grip: IGripConfig = { control_uri: CONTROL_URI, verify_key: SECRET };
            const config = { grip, gripVerifyKey: OTHER_SECRET };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), config), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), config), NOT_VALID);
        });

        it('does not change the config objects', async () => {
            const gripEntry: IGripConfig = { control_uri: CONTROL_URI };
            await checkGripSig(await createGripSig(SECRET), { grip: [ gripEntry ], gripVerifyKey: SECRET });
            assert.deepStrictEqual(gripEntry, { control_uri: CONTROL_URI });
        });

        it('uses key as the verify key when control_iss is set and key is symmetric', async () => {
            const grip: IGripConfig = { control_uri: CONTROL_URI, control_iss: 'SERVICE_ID', key: SECRET };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip }), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), NOT_VALID);
        });

        it('does not use key as the verify key when control_iss is not set', async () => {
            const grip: IGripConfig = { control_uri: CONTROL_URI, key: SECRET };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), PROXIED_NOT_SIGNED);
        });

        it('prefers verify_key to key when control_iss is set', async () => {
            const grip: IGripConfig = {
                control_uri: CONTROL_URI,
                control_iss: 'SERVICE_ID',
                key: OTHER_SECRET,
                verify_key: SECRET,
            };
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip }), SIGNED);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(OTHER_SECRET), { grip }), NOT_VALID);
        });

        it('treats an empty array as not proxied', async () => {
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip: [] }), NOT_PROXIED);
        });
    });

    describe('tokens', () => {
        const grip: IGripConfig = { control_uri: CONTROL_URI, verify_key: SECRET };

        it('accepts a valid token', async () => {
            const header = await signHs256({ iss: 'fastly', exp: nowSeconds() + 60 }, SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip }), SIGNED);
        });

        it('rejects a token without exp', async () => {
            const header = await signHs256({ iss: 'fastly' }, SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip }), NOT_VALID);
        });

        it('rejects an expired token', async () => {
            const header = await signHs256({ iss: 'fastly', exp: nowSeconds() - 3600 }, SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip }), NOT_VALID);
        });

        it('rejects a token signed with a wrong key', async () => {
            const header = await signHs256({ iss: 'fastly', exp: nowSeconds() + 60 }, OTHER_SECRET);
            assert.deepStrictEqual(await checkGripSig(header, { grip }), NOT_VALID);
        });

        it('rejects a garbage token', async () => {
            assert.deepStrictEqual(await checkGripSig('garbage', { grip }), NOT_VALID);
            assert.deepStrictEqual(await checkGripSig('', { grip }), NOT_VALID);
            assert.deepStrictEqual(await checkGripSig('a.b.c', { grip }), NOT_VALID);
        });
    });

    describe('no header', () => {
        it('returns false for all values if the header is undefined or null', async () => {
            const grip: IGripConfig = { control_uri: CONTROL_URI, verify_key: SECRET };
            assert.deepStrictEqual(await checkGripSig(undefined, { grip }), NOT_PROXIED);
            assert.deepStrictEqual(await checkGripSig(null, { grip }), NOT_PROXIED);
            assert.deepStrictEqual(await checkGripSig(null, { grip: CONTROL_URI }), NOT_PROXIED);
        });
    });

    describe('no config', () => {
        it('throws if no Grip configuration is given', async () => {
            const header = await createGripSig(SECRET);
            await assert.rejects(checkGripSig(header, {}), { message: 'No Grip configuration provided.' });
            await assert.rejects(checkGripSig(undefined, {}), { message: 'No Grip configuration provided.' });
            await assert.rejects(checkGripSig(header, { gripVerifyKey: SECRET }), { message: 'No Grip configuration provided.' });
        });
    });
    describe('invalid configuration', () => {
        const URL_WITH_KEY = `${CONTROL_URI}?verify-key=${SECRET}`;

        it('throws for an array that has a string entry', async () => {
            await assert.rejects(
                checkGripSig('garbage', { grip: [ URL_WITH_KEY ] as unknown as IGripConfig[] }),
                { message: 'Invalid Grip configuration.' },
            );
        });

        it('throws for an object that has no control_uri', async () => {
            await assert.rejects(
                checkGripSig('garbage', { grip: { verify_key: SECRET } as unknown as IGripConfig }),
                { message: 'Invalid Grip configuration.' },
            );
        });

        it('throws for a Publisher-like object', async () => {
            await assert.rejects(
                checkGripSig('garbage', { grip: { clients: [] } as unknown as IGripConfig }),
                { message: 'Invalid Grip configuration.' },
            );
        });

        it('throws if the header is not present', async () => {
            await assert.rejects(
                checkGripSig(undefined, { grip: [ URL_WITH_KEY ] as unknown as IGripConfig[] }),
                { message: 'Invalid Grip configuration.' },
            );
        });

        it('accepts a class instance that has a control_uri string', async () => {
            class Config {
                control_uri = CONTROL_URI;
                verify_key = SECRET;
            }
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip: new Config() }), SIGNED);
        });

        it('throws for a GRIP URL that is not valid, also if the header is not present', async () => {
            await assert.rejects(checkGripSig(undefined, { grip: 'not-a-url' }));
            await assert.rejects(checkGripSig(await createGripSig(SECRET), { grip: 'not-a-url' }));
        });

        it('uses a verify_key that comes from a getter', async () => {
            class Config {
                control_uri = CONTROL_URI;
                get verify_key() {
                    return SECRET;
                }
            }
            assert.deepStrictEqual(await checkGripSig('garbage', { grip: new Config() }), NOT_VALID);
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip: new Config() }), SIGNED);
        });

        it('throws for a base64: verify key that is not valid base64 only if the header is present', async () => {
            const config = { grip: CONTROL_URI, gripVerifyKey: 'base64:=@@' };
            assert.deepStrictEqual(await checkGripSig(undefined, config), NOT_PROXIED);
            await assert.rejects(checkGripSig(await createGripSig(SECRET), config), TypeError);
        });

        it('does not throw for a JWK verify key that cannot be used', async () => {
            const jwks: JsonWebKey[] = [ { kty: 'oct', k: '@@@' }, {}, { kty: 'EC', crv: 'P-256' } ];
            for (const jwk of jwks) {
                const config = { grip: CONTROL_URI, gripVerifyKey: jwk };
                assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), config), NOT_VALID);
            }
        });

        it('returns all false for an empty array', async () => {
            assert.deepStrictEqual(await checkGripSig(await createGripSig(SECRET), { grip: [] }), NOT_PROXIED);
        });
    });

});
