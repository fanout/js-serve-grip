// Creates HS256 JWT tokens for tests of the Grip-Sig header.
// It signs the tokens with crypto.subtle.

const textEncoder = new TextEncoder();

function base64UrlEncode(bytes: Uint8Array): string {
    return Buffer.from(bytes).toString('base64url');
}

function encodeJson(value: unknown): string {
    return base64UrlEncode(textEncoder.encode(JSON.stringify(value)));
}

export function nowSeconds(): number {
    return Math.floor(Date.now() / 1000);
}

export async function signHs256(payload: Record<string, unknown>, key: string | Uint8Array): Promise<string> {
    const keyBytes = typeof key === 'string' ? textEncoder.encode(key) : new Uint8Array(key);
    const cryptoKey = await crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        [ 'sign' ],
    );
    const signingInput = encodeJson({ alg: 'HS256', typ: 'JWT' }) + '.' + encodeJson(payload);
    const signature = await crypto.subtle.sign('HMAC', cryptoKey, textEncoder.encode(signingInput));
    return signingInput + '.' + base64UrlEncode(new Uint8Array(signature));
}

// Creates a Grip-Sig token that expires in one hour.
export function createGripSig(key: string | Uint8Array, claims: Record<string, unknown> = {}): Promise<string> {
    return signHs256({ iss: 'fastly', exp: nowSeconds() + 3600, ...claims }, key);
}

export async function signEs256(payload: Record<string, unknown>, privateKey: CryptoKey): Promise<string> {
    const signingInput = encodeJson({ alg: 'ES256', typ: 'JWT' }) + '.' + encodeJson(payload);
    const signature = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        privateKey,
        textEncoder.encode(signingInput),
    );
    return signingInput + '.' + base64UrlEncode(new Uint8Array(signature));
}

// Creates an ES256 Grip-Sig token that expires in one hour.
export function createEs256GripSig(privateKey: CryptoKey, claims: Record<string, unknown> = {}): Promise<string> {
    return signEs256({ iss: 'fastly', exp: nowSeconds() + 3600, ...claims }, privateKey);
}

// Creates an ECDSA P-256 key pair. The public key can be exported as a JWK.
export async function createEs256KeyPair(): Promise<CryptoKeyPair> {
    return crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [ 'sign', 'verify' ]);
}
