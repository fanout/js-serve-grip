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
    gripVerifyKey?: string | Uint8Array;
};

// Checks the Grip-Sig header of a request against the GRIP configuration.
// - If the header is not present, all values are false.
// - If each GRIP proxy has a verify key, the request is proxied and signed only if
//   the header is a valid signature for at least one of the proxies.
// - Otherwise, the request is proxied but not signed.
// Throws an error if the configuration has no GRIP proxies.
// This module does not import Publisher or the WebSocket-over-HTTP code.
export async function checkGripSig(
    gripSigHeader: string | null | undefined,
    config: GripSigConfig,
): Promise<GripSigContext> {
    const { grip, gripVerifyKey } = config;
    if (grip == null) {
        throw new Error('No Grip configuration provided.');
    }

    const gripProxies = applyGripVerifyKey(grip, gripVerifyKey);

    if (gripSigHeader == null) {
        return {
            isProxied: false,
            isSigned: false,
            needsSigned: false,
        };
    }

    const gripConfigs = typeof gripProxies === 'string' ? [ parseGripUri(gripProxies) ] : gripProxies;

    // A GRIP proxy that has no verify components is a verifier with no verify key.
    const verifiers = gripConfigs.map((gripConfig) => getVerifyComponents(gripConfig) ?? {});

    const { isProxied, isSigned, needsSigned } = await evaluateGripSig(gripSigHeader, verifiers);
    return {
        isProxied,
        isSigned,
        needsSigned,
    };
}
