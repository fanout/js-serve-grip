import {
    type IGripConfig,
    encodeBytesToBase64String,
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
// - For a GRIP URL, the key is added as the verify-key query parameter,
//   if the URL does not have one.
// - For configuration objects, the key is set as verify_key on a copy of each object
//   that does not have one. The return value is always an array.
// This module does not import Publisher, so that code that only checks
// the Grip-Sig header can use it without the Publisher code.
export function applyGripVerifyKey(
    grip: string | IGripConfig | IGripConfig[],
    gripVerifyKey?: string | Uint8Array,
): string | IGripConfig[] {
    if (typeof grip === 'string') {
        if (gripVerifyKey == null) {
            return grip;
        }
        const url = new URL(grip);
        if (url.searchParams.get('verify-key') == null) {
            const verifyKeyValue = gripVerifyKey instanceof Uint8Array ?
                'base64:' + encodeBytesToBase64String(gripVerifyKey) :
                gripVerifyKey;
            url.searchParams.set('verify-key', verifyKeyValue);
        }
        return url.toString();
    }

    return (Array.isArray(grip) ? grip : [ grip ]).map((config) => {
        const gripProxy = copyGripConfig(config);
        if (gripProxy.verify_key == null && gripVerifyKey != null) {
            gripProxy.verify_key = gripVerifyKey;
        }
        return gripProxy;
    });
}
