import {
    type IGripConfig,
    evaluateGripSig,
    getVerifyComponents,
    parseGripUri,
} from '@fanoutio/grip';

import { applyGripVerifyKey } from './gripConfig.js';

// The result of the check of the Grip-Sig header.
export type GripSigContext = {
    isProxied: boolean;
    isSigned: boolean;
    needsSigned: boolean;
};

export type GripSigConfig = {
    grip?: string | IGripConfig | IGripConfig[];
    gripVerifyKey?: string | Uint8Array | JsonWebKey | CryptoKey;
};

function isGripConfigObject(value: unknown): value is IGripConfig {
    if (typeof value !== 'object' || value == null || Array.isArray(value)) {
        return false;
    }
    return typeof (value as { control_uri?: unknown }).control_uri === 'string';
}

// A string is a GRIP URL. An object, or each entry of an array, must be an object
// that has a control_uri string.
function assertValidGrip(grip: unknown): void {
    if (typeof grip === 'string') {
        return;
    }
    if (!(Array.isArray(grip) ? grip : [ grip ]).every(isGripConfigObject)) {
        throw new Error('Invalid Grip configuration.');
    }
}

// Checks the Grip-Sig header of a request against the GRIP configuration.
// - If the header is not present, or grip is an empty array, all values are false.
// - If each GRIP proxy has a verify key, the request is proxied and signed only if
//   the header is a valid signature for at least one of the proxies.
// - If a GRIP proxy has no verify key, any request that has a Grip-Sig header is
//   proxied but not signed.
// Throws an error if the configuration has no grip value, if a configuration object is not valid,
// or if the GRIP URL is not valid. If the header is present, it also throws an error if a
// verify key that starts with 'base64:' is not valid base64. Other verify keys that cannot
// be used do not cause an error, and the request is not signed.
// This module does not import Publisher or the WebSocket-over-HTTP code.
export async function checkGripSig(
    gripSigHeader: string | null | undefined,
    config: GripSigConfig,
): Promise<GripSigContext> {
    const { grip, gripVerifyKey } = config;
    if (grip == null) {
        throw new Error('No Grip configuration provided.');
    }

    assertValidGrip(grip);

    const gripProxies = applyGripVerifyKey(grip, gripVerifyKey);
    const gripConfigs = typeof gripProxies === 'string' ? [ parseGripUri(gripProxies) ] : gripProxies;

    if (gripSigHeader == null) {
        return {
            isProxied: false,
            isSigned: false,
            needsSigned: false,
        };
    }

    // A GRIP proxy that has no verify components is a verifier with no verify key.
    const verifiers = gripConfigs.map((gripConfig) => getVerifyComponents(gripConfig) ?? {});

    const { isProxied, isSigned, needsSigned } = await evaluateGripSig(gripSigHeader, verifiers);
    return {
        isProxied,
        isSigned,
        needsSigned,
    };
}
