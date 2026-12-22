import {
    type IGripConfig,
    parseGripUri,
} from '@fanoutio/grip';

const GRIP_CONFIG_FIELDS = [
    'control_uri',
    'control_iss',
    'user',
    'pass',
    'key',
    'verify_iss',
    'verify_key',
] as const satisfies readonly (keyof IGripConfig)[];

// Copies the IGripConfig fields of a configuration object. The copy reads each field,
// so it also gets fields that come from getters or from the prototype.
function copyGripConfig(config: IGripConfig): IGripConfig {
    const copy: Record<string, unknown> = {};
    for (const field of GRIP_CONFIG_FIELDS) {
        const value = config[field];
        if (value !== undefined) {
            copy[field] = value;
        }
    }
    return copy as unknown as IGripConfig;
}

// Merges gripVerifyKey into a GRIP URL or into GRIP configuration objects.
// The key is used only for a GRIP configuration that has no verify_key.
// - For a GRIP URL with no gripVerifyKey, the return value is the URL.
// - For a GRIP URL with a gripVerifyKey, the URL is parsed with parseGripUri().
//   If the result has no verify_key (the URL has no verify-key parameter),
//   verify_key is set to the key. The key is not added to the URL, so a
//   JsonWebKey or a CryptoKey is kept as an object. The return value is an
//   array with one configuration object.
// - For configuration objects, the key is set as verify_key on a copy of each object
//   that has no verify_key. The return value is always an array.
// This module does not import Publisher, so that code that only checks
// the Grip-Sig header can use it without the Publisher code.
export function applyGripVerifyKey(
    grip: string | IGripConfig | IGripConfig[],
    gripVerifyKey?: string | Uint8Array | JsonWebKey | CryptoKey,
): string | IGripConfig[] {
    if (typeof grip === 'string' && gripVerifyKey == null) {
        return grip;
    }

    const configs = typeof grip === 'string' ? [ parseGripUri(grip) ] : (Array.isArray(grip) ? grip : [ grip ]);

    return configs.map((config) => {
        const gripProxy = copyGripConfig(config);
        if (gripProxy.verify_key == null && gripVerifyKey != null) {
            gripProxy.verify_key = gripVerifyKey;
        }
        return gripProxy;
    });
}
