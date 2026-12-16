import { type Env as HonoEnv, type Context, type MiddlewareHandler } from 'hono';
import { createMiddleware } from 'hono/factory';

import {
    type GripSigConfig,
    type GripSigContext,
    checkGripSig,
} from '../../gripSig.js';

// This module imports only the code that checks the Grip-Sig header.
// It does not import Publisher, the WebSocket-over-HTTP code, or the debug package,
// so a bundler (for example the Fastly Compute build) leaves them out.

export type { GripSigContext };

export type Variables = {
    gripSig: GripSigContext,
};

export type Env = {
    Variables: Variables,
};

export type VerifyGripSigConfig = GripSigConfig & {
    gripProxyRequired?: boolean,
};

export type VerifyGripSigParams<E extends HonoEnv> =
    | (Promise<VerifyGripSigConfig> | VerifyGripSigConfig)
    | ((c: Context<E>) => (Promise<VerifyGripSigConfig> | VerifyGripSigConfig))
;

// Hono middleware that checks the Grip-Sig header of the request and sets c.var.gripSig.
// - If the configuration has no grip value, the response is 500 and the next handler is not called.
// - If gripProxyRequired is true and the request is not proxied, the response is 501
//   and the next handler is not called.
export function verifyGripSig<E extends { Variables: { gripSig: GripSigContext } }>(
    config: VerifyGripSigParams<E>,
): MiddlewareHandler<E> {

    const configBuilder = typeof config === 'function' ? config : () => config;

    return createMiddleware<E>(async (c, next) => {

        const gripSigConfig = (await configBuilder(c)) ?? {};
        const { grip, gripVerifyKey, gripProxyRequired = false } = gripSigConfig;

        if (grip == null) {
            c.res = new Response('No Grip configuration provided.\n', { status: 500 });
            return;
        }

        const gripSig = await checkGripSig(c.req.raw.headers.get('grip-sig'), { grip, gripVerifyKey });

        if (gripProxyRequired && !gripSig.isProxied) {
            c.res = new Response('Not Implemented.\n', { status: 501 });
            return;
        }

        c.set('gripSig', gripSig);

        await next();

    });
}
