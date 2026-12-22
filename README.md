## js-serve-grip

GRIP library for JavaScript, provided as `express` and `hono` compatible middleware.

This library is designed to assist the creation of backend server applications
written in JavaScript that utilize [GRIP](https://pushpin.org/docs/protocols/grip/).
This library is usable with the following frameworks:

* [Express](https://expressjs.com/)
* [Hono](https://hono.dev/)
* [Next.js](https://nextjs.org/)
* [connect](https://github.com/senchalabs/Connect)
* [Koa](https://koajs.org/) *experimental support

Supported GRIP servers include:

* [Pushpin](http://pushpin.org/)
* [Fastly Fanout](https://docs.fastly.com/products/fanout)

Authors: Katsuyuki Omuro <komuro@fastly.com>, Konstantin Bokarius <kon@fanout.io>

## New for v5

### Breaking changes

- Uses `@fanoutio/grip` 5. It has its own breaking changes. See the
  [`@fanoutio/grip` CHANGELOG](https://github.com/fanout/js-grip/blob/main/CHANGELOG.md).
- On Node.js, requires version 22 or later. On Fastly Compute, requires `@fastly/js-compute` 4.0 or later.
- The type declarations need TypeScript 5.7 or later, and the global `JsonWebKey` and `CryptoKey` types
  (for example from the `DOM` lib).
- `GripInstructException`, `GripInstructNotAvailableException`, and `GripInstructAlreadyStartedException` are removed.
  Use `GripInstructError`, `GripInstructNotAvailableError`, and `GripInstructAlreadyStartedError`.
- In Hono, `c.var.grip` no longer has `isProxied`, `isSigned`, and `needsSigned`. Use `c.var.gripSig`.
  If you use your own `Env` type, add `gripSig: GripSigContext` to its `Variables`.

### Enhancements

- `gripVerifyKey` can also be a `JsonWebKey` or a `CryptoKey`.

For the full list and how to upgrade, see [CHANGELOG.md](CHANGELOG.md).

## New for v3

### Breaking changes

- `ServeGripBase` no longer declares `monkeyPatchResMethodsForWebSocket` and
  `monkeyPatchResMethodsForGripInstruct` abstract methods. Instead,
  at the end of the `run` method, the `onAfterSetup()` method is called.

### Enhancements

- Now adds support for [Hono](https://hono.dev/) framework.

## Usage

### Introduction

[GRIP](https://pushpin.org/docs/protocols/grip/) is a protocol that enables a web service to
delegate realtime push behavior to a proxy component, using HTTP and headers.

`@fanoutio/serve-grip` is a server middleware that works with frameworks such as Express and
Hono. It:
* gives a simple and straightforward way to configure these frameworks against your GRIP proxy
* parses the `Grip-Sig` header in any requests to detect if they came through a Grip proxy
* provides your route handler with tools to handle such requests, such as:
  * access to information about whether the current request is proxied or is signed
  * methods you can call to issue any instructions to the GRIP proxy
* provides access to the `Publisher` object, enabling your application to publish messages through
  the GRIP publisher.

Additionally, `serve-grip` also handles
[WebSocket-Over-HTTP processing](https://pushpin.org/docs/protocols/websocket-over-http/) so
that WebSocket connections managed by the GRIP proxy can be controlled by your route handlers.

### Installation

Install the library.

```sh
npm install @fanoutio/serve-grip
```

On Node.js, this library requires version 22 or later. Other runtimes need the Fetch API and WebCrypto.
On Fastly Compute, it requires `@fastly/js-compute` 4.0 or later.

The type declarations need TypeScript 5.7 or later. They use the global `JsonWebKey` and `CryptoKey` types, so your
TypeScript project needs the `DOM` lib, or another lib that declares these types.

#### Installation in Express / Connect

Import the `ServeGrip` class from `@fanoutio/serve-grip/node` and instantiate the middleware. Then install it before
your routes.

Example:
```javascript
import express from 'express';
import { ServeGrip } from '@fanoutio/serve-grip/node';

const app = express();

const serveGripMiddleware = new ServeGrip(/* config */);
app.use(serveGripMiddleware); 

app.use('/path', (res, req) => {

    if (req.grip.isProxied) {
        const gripInstruct = res.grip.startInstruct();
        gripInstruct.addChannel('test');
        gripInstruct.setHoldStream();
        res.end('[stream open]\n');
    }

});

app.listen(3000);
```

#### Installation in Hono

> [!NOTE]
> It's strongly recommended to use [TypeScript](https://www.typescriptlang.org) when working with Hono.

Import the `serveGrip` function from `@fanoutio/serve-grip/hono` instantiate the middleware. Then install it before
your routes.

Specifying the configuration object for `serveGrip` can be done in a callback. This is useful for environments such
as Fastly Compute, where configuration may not be available until request processing.  

Additionally, import the `Env` type and use it when instantiating `Hono`. This enables type
checking for the `c.var.grip` and `c.var.gripSig` context variables.

If a route only needs to check the `Grip-Sig` header, use the smaller `verifyGripSig` middleware instead.
See [Checking only the Grip-Sig header](#checking-only-the-grip-sig-header).

Example:
```typescript
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { serveGrip, type Env } from '@fanoutio/serve-grip/hono';

const app = new Hono<Env>();

const serveGripMiddleware = serveGrip(() => /* config */);
app.use(serveGripMiddleware);

app.use( '/path', async (c) => {

    if (c.var.gripSig.isProxied) {
        const gripInstruct = c.var.grip.startInstruct();
        gripInstruct.addChannel(CHANNEL_NAME);
        gripInstruct.setHoldStream();
        return c.text('[stream open]\n');
    }

});

serve({ fetch: app.fetch, port: 3000 }, (addr) => {
    console.log(`Example app listening on port ${addr.port}!`)
});
```

> [!NOTE]
> The above example is for Hono running on Node.js. Hono can be used with
> other server platforms as well. For details on adapting the application to
> other platforms, see [Hono's guide](https://hono.dev/docs/getting-started/basic).
>
> For examples of using this library with Hono on a backend application running
> on Fastly Compute, check out the following example applications:
> - [hono-compute-http](./examples/hono-compute-http)
> - [hono-compute-ws](./examples/hono-compute-ws)

#### Installation in Koa (experimental)

Import the `ServeGrip` class from `@fanoutio/serve-grip/node` and instantiate it. The Koa middleware is available
as the `.koa` property on the object. Install it before your routes.

Example:
```javascript
import Koa from 'koa';
import Router from '@koa/router';
import { ServeGrip } from '@fanoutio/serve-grip/node';

const app = new Koa();

const serveGripMiddleware = new ServeGrip(/* config */);
app.use(serveGripMiddleware.koa);

const router = new Router();

router.use( '/path', ctx => {

    if (ctx.req.grip.isProxied) {
        const gripInstruct = res.grip.startInstruct();
        gripInstruct.addChannel('test');
        gripInstruct.setHoldStream();
        ctx.body = '[stream open]\n';
    }

});

app.use(router.routes())
    .use(router.allowedMethods());

app.listen(3000);
```

#### Installation in Next.js

You may use this library to add GRIP functionality to your
[Next.js API Routes](https://nextjs.org/docs/api-routes/introduction).

Import the `ServeGrip` class from `@fanoutio/serve-grip/node` and instantiate the middleware, and then run it in
your handler before your application logic by calling the async function `serveGripMiddleware.run()`.

Example:
`/lib/grip.js`:
```javascript
import { ServeGrip } from '@fanoutio/serve-grip/node';
export const serveGripMiddleware = new ServeGrip(/* config */);
```

`/pages/api/path.js`:
```javascript
import { serveGripMiddleware } from '/lib/grip';

export default async(req, res) => {
    // Run the middleware
    if (!(await serveGripMiddleware.run(req, res))) {
        // If serveGripMiddleware.run() has returned false, it means the middleware has already
        // sent and ended the response, usually due to an error.  
        return;
    }

    if (req.grip.isProxied) {
        const gripInstruct = res.grip.startInstruct();
        gripInstruct.addChannel('test');
        gripInstruct.setHoldStream();
        res.end('[stream open]\n');
    }

}
```

> [!NOTE]
> In Next.js, you must specifically call the middleware from each of your applicable API routes.
> This is because in Next.js, your API routes will typically run on a serverless platform, and objects
> will be recycled after each request. You are advised to construct a singleton instance of the
> middleware in a shared location and reference it from your API routes.  

### Configuration

`@fanoutio/serve-grip/node` exports a class constructor named `ServeGrip`.  This constructor takes a
configuration object that can be used to configure the instance, such as the GRIP proxies to use
for publishing or whether incoming requests should require a GRIP proxy.

The following is an example of configuration when the GRIP proxy is an instance of
Pushpin running on localhost:
```javascript
import { ServeGrip } from '@fanoutio/serve-grip/node';
const serveGripMiddleware = new ServeGrip({
    grip: {
        control_uri: 'https://localhost:5561/',   // Control URI for Pushpin publisher
        control_iss: '<issuer>',                  // (opt.) iss needed for publishing, if required by Pushpin
        key: '<publish-key>',                     // (opt.) key needed for publishing, if required by Pushpin
    },
    gripProxyRequired: true,
});
```

The following is an example of configuration when the GRIP proxy is Fastly Fanout:
```javascript
import { ServeGrip } from '@fanoutio/serve-grip/node';
const serveGripMiddleware = new ServeGrip({
    grip: {
        control_uri: 'https://api.fastly.com/service/<service-id>/',   // Control URI
        key: '<fastly-api-token>',             // Authorization key for publishing (Fastly API Token)
        verify_iss: 'fastly:<service-id>',     // Fastly issuer used for validating Grip-Sig
        verify_key: '<verify-key>',            // Fastly public key used for validating Grip-Sig
    },
    gripProxyRequired: true,
});
```

Often the configuration is done using a `GRIP_URL` (and if needed, `GRIP_VERIFY_KEY`), allowing for configuration using simple strings. This allows for configuration from environment variables:

```
GRIP_URL="https://api.fastly.com/service/<service-id>/?verify-iss=fastly:<service-id>&key=<fastly-api-token>"
GRIP_VERIFY_KEY="base64:LS0tLS1CRUdJTiBQVUJMSUMgS0VZLS0tLS0KTUZrd0V3WUhLb1pJemowQ0FRWUlLb1pJemowREFRY0RRZ0FFQ0tvNUExZWJ5RmNubVZWOFNFNU9uKzhHODFKeQpCalN2Y3J4NFZMZXRXQ2p1REFtcHBUbzN4TS96ejc2M0NPVENnSGZwLzZsUGRDeVlqanFjK0dNN3N3PT0KLS0tLS1FTkQgUFVCTElDIEtFWS0tLS0t"
```

```javascript
import { ServeGrip } from '@fanoutio/serve-grip/node';

const serveGripMiddleware = new ServeGrip({
    grip: process.env.GRIP_URL,
    gripVerifyKey: process.env.GRIP_VERIFY_KEY,
    gripProxyRequired: true,
});
```

> [!NOTE]
> When used with Hono, `@fanoutio/serve-grip/hono` exports a function named `serveGrip` rather than a constructor.
> This function takes the same object as the parameter to the `ServeGrip` constructor described above, or a promise that
> resolves to such an object. It can also be called with a callback that returns such an object or promise.
> This is useful for environments such as Fastly Compute, where runtime configuration may not be available until
> request processing.
> 
> Example:
> ```typescript
> import { serveGrip } from '@fanoutio/serve-grip/hono';
> 
> const serveGripMiddleware = serveGrip(async () => {
>     const gripUrl = await loadGripUrl();
>     return {
>         grip: gripUrl,
>     };
> });
> ```

Available options:

| Key                 | Value                                                                                                                                                                                                                                                                                                  |
|---------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `grip`              | A definition of GRIP proxies used to publish messages, or a preconfigured Publisher object from `@fanoutio/grip`. See below for details.                                                                                                                                                               |
| `gripVerifyKey`     | (optional) A string, `Uint8Array`, `JsonWebKey`, or `CryptoKey` that can be used to specify the `verify_key` component of the GRIP configuration.<br />Applies only if -<br />* `grip` is provided as a string, configuration object, or array of configuration objects<br />* `grip` does not already contain a `verify_key` value (for a GRIP URI, the `verify-key` query parameter).<br />If `grip` is a GRIP URI, the key is not added to the URI. The URI is parsed into a configuration object, and the key is set as the `verify_key` of that object. |
| `gripProxyRequired` | (optional) A boolean value representing whether all incoming requests should require that they be called behind a GRIP proxy.  If this is true and a GRIP proxy is not detected, then a `501 Not Implemented` error will be issued. Defaults to `false`.                                               |
| `prefix`            | (optional) A string that will be prepended to the name of channels being published to. This can be used for namespacing. Defaults to `''`.                                                                                                                                                             |

In most cases your application will construct a singleton instance of this class and use it as
the middleware.

The `grip` parameter may be provided as any of the following:

1. An object with the following fields:

   | Field         | Description                                                                                           |
   |---------------|-------------------------------------------------------------------------------------------------------|
   | `control_uri` | The Control URI of the GRIP client.                                                                   |
   | `control_iss` | (optional) The Control ISS, if required by the GRIP client.                                           |
   | `key`         | (optional) string, `Uint8Array`, `JsonWebKey`, or `CryptoKey`. The key to use with the Control ISS, if required by the GRIP client. |
   | `verify_iss`  | (optional) The ISS to use when validating a GRIP signature.                                           |
   | `verify_key`  | (optional) string, `Uint8Array`, `JsonWebKey`, or `CryptoKey`. The key to use when validating a GRIP signature. |

2. An array of such objects.

3. A GRIP URI, which is a string that encodes the above as a single string.

4. (advanced) A `Publisher` object that you have instantiated and configured yourself, from `@fanoutio/grip`.

### Handling a route

After the middleware has run, your handler will receive the Grip context `grip` (On `req` and `res` objects or on the Hono
context `c`). These provide access to the following:

| Express, Koa, etc.         | Hono                         | Description                                                                                                                                                                         |
|----------------------------|------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `req.grip.isProxied`       | `c.var.gripSig.isProxied`    | A boolean value indicating whether the current request has been called via a GRIP proxy.                                                                                            |
| `req.grip.isSigned`        | `c.var.gripSig.isSigned`     | A boolean value indicating whether the current request is a signed request called via a GRIP proxy.                                                                                 |
| `req.grip.wsContext`       | `c.var.grip.wsContext`       | If the current request has been made through WebSocket-Over-HTTP, then a `WebSocketContext` object for the current request. See `@fanoutio/grip` for details on `WebSocketContext`. |
| `res.grip.startInstruct()` | `c.var.grip.startInstruct()` | Returns an instance of `GripInstruct`, which can be used to issue instructions to the GRIP proxy to hold connections. See `@fanoutio/grip` for details on `GripInstruct`.           |

`startInstruct()` throws `GripInstructNotAvailableError` when the request is not proxied or is a WebSocket-over-HTTP request. It throws `GripInstructAlreadyStartedError` when it is called a second time. Both classes extend `GripInstructError`, which extends `Error`.

The middleware adds the headers of the `GripInstruct` (for example `Grip-Hold` and `Grip-Channel`) to the response, for
all status codes. If the status is 304, the middleware sends status 200 and `Grip-Status: 304`, because some web
servers do not allow these headers on a 304 response.

For a WebSocket-over-HTTP request, the middleware writes the outgoing WebSocket events to the response only if the
status of the response is 200 or 204 and, in Hono, no error was thrown (see below). The middleware then sends status
200. Otherwise, the response goes out without the events.

If an error is thrown after the middleware runs, the result is different for each framework:

- In Hono, the middleware examines `c.error`. Hono sets `c.error` when the handler or a later middleware throws an
  error. In this case, the response from `onError` goes out without changes: it gets no headers of the `GripInstruct`
  and no WebSocket events, for all status codes. The GRIP proxy then does not hold this response. If `onError` calls
  `startInstruct()`, that instruction also gets no headers.
- In Express, Connect, Next.js, and other Node.js frameworks, the middleware cannot see the error. The error response
  gets the headers of the `GripInstruct`. For a WebSocket-over-HTTP request, an error response with status 200 or 204
  gets the WebSocket events. Call `startInstruct()`, and change the `WebSocketContext`, after the work that can fail.

To publish messages, obtain a `Publisher`. Use it to publish messages using the endpoints and prefix specified when the middleware was initialized.

| Express, Koa, etc.                   | Hono                        | Description                                                                                                                                                                                |
|--------------------------------------|-----------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `serveGripMiddleware.getPublisher()` | `c.var.grip.getPublisher()` | Returns an instance of `Publisher`, which can be used to publish messages to the provided publishing endpoints using the provided prefix. See `@fanoutio/grip` for details on `Publisher`. |

> [!NOTE]
> In Hono, `isProxied`, `isSigned`, and `needsSigned` are on `c.var.gripSig`, not on `c.var.grip`.
>
> If you use your own `Env` type with `serveGrip`, add `gripSig: GripSigContext` to its `Variables`, or use the
> `Variables` type. Import `GripSigContext` and `Variables` from `@fanoutio/serve-grip/hono`. If the `Variables` of your
> `Env` type have no `gripSig`, `c.var.gripSig` does not type-check.
>
> ```typescript
> import { Hono } from 'hono';
> import { serveGrip, type GripContext, type GripSigContext } from '@fanoutio/serve-grip/hono';
>
> type AppEnv = { Variables: { grip: GripContext, gripSig: GripSigContext, user: string } };
> const app = new Hono<AppEnv>();
> app.use(serveGrip<AppEnv>(() => /* config */));
> ```

### Checking only the Grip-Sig header

Some routes only need to know if a request comes through a GRIP proxy. These routes do not publish messages,
hold connections, or use WebSocket-over-HTTP. For these routes, you can check only the `Grip-Sig` header.

#### The `verifyGripSig` middleware (Hono)

Import the `verifyGripSig` function from `@fanoutio/serve-grip/hono/verify`. This middleware checks the `Grip-Sig`
header and sets `c.var.gripSig`. It does not set `c.var.grip`.

Use `verifyGripSig` when a route only checks the `Grip-Sig` header. `verifyGripSig` imports only the code that checks the
`Grip-Sig` header. This enables your application to import a smaller subset of the package, when `Publisher` and
WebSocket-over-HTTP functionality are not needed. On Fastly Compute, each byte of JavaScript makes the
WebAssembly module larger. Because of this, an application that uses only `verifyGripSig` is much smaller than an application
that uses `serveGrip`.

Example:
```typescript
import { Hono } from 'hono';
import { verifyGripSig, type Env } from '@fanoutio/serve-grip/hono/verify';

const app = new Hono<Env>();

const verifyGripSigMiddleware = verifyGripSig(async () => {
    const gripUrl = await loadGripUrl();
    return {
        grip: gripUrl,
    };
});

app.get('/status', verifyGripSigMiddleware, (c) => {
    if (!c.var.gripSig.isSigned) {
        return c.text('Forbidden\n', 403);
    }
    return c.text('OK\n');
});
```

Give the configuration to `verifyGripSig` in the same forms as to `serveGrip`: an object, a promise that resolves
to an object, or a callback that returns an object or a promise. The object has these options:

| Key                 | Value                                                                                                                                        |
|---------------------|----------------------------------------------------------------------------------------------------------------------------------------------|
| `grip`              | A GRIP URI, a configuration object, or an array of configuration objects. You cannot use a `Publisher` object. See [Configuration](#configuration). |
| `gripVerifyKey`     | (optional) A string, `Uint8Array`, `JsonWebKey`, or `CryptoKey`. This is the same as the `gripVerifyKey` option of `serveGrip`.             |
| `gripProxyRequired` | (optional) A boolean value. If it is `true` and the request does not come through a GRIP proxy, the response is `501 Not Implemented`. Defaults to `false`. |

If the configuration has no `grip` value, the response is `500 Internal Server Error`. When `verifyGripSig` sends an
error response, it does not call the next handler.

Use one of the two middlewares on a route. Do not use both `serveGrip` and `verifyGripSig` on the same route.
`serveGrip` also sets `c.var.gripSig`.

If your application uses `serveGrip` on some routes and `verifyGripSig` on other routes, use the `Env` type from
`@fanoutio/serve-grip/hono`. This type includes both `c.var.grip` and `c.var.gripSig`.

#### The `c.var.gripSig` context variable (Hono)

`serveGrip` and `verifyGripSig` set `c.var.gripSig` to an object with these fields:

| Field         | Description                                                                                                      |
|---------------|------------------------------------------------------------------------------------------------------------------|
| `isProxied`   | `true` if the request comes through a GRIP proxy.                                                                |
| `isSigned`    | `true` if the request has a valid `Grip-Sig` signature.                                                          |
| `needsSigned` | `true` if the request has a `Grip-Sig` header and each GRIP proxy in the configuration has a verify key.         |

If the request has no `Grip-Sig` header, all fields are `false`. If a GRIP proxy in the configuration has no verify key,
a request that has a `Grip-Sig` header is proxied but not signed. If `grip` is an empty array, all fields are `false`.

> [!NOTE]
> On a route that does not use `serveGrip` or `verifyGripSig`, `c.var.gripSig` is `undefined`.
> The `Env` type does not show this.

#### The `checkGripSig` function

To check the `Grip-Sig` header without a middleware, import the `checkGripSig` function from `@fanoutio/serve-grip`.
You can use it with all frameworks.

```typescript
import { checkGripSig } from '@fanoutio/serve-grip';

const gripSig = await checkGripSig(request.headers.get('Grip-Sig'), {
    grip: process.env.GRIP_URL,
    gripVerifyKey: process.env.GRIP_VERIFY_KEY,
});
if (gripSig.isSigned) {
    // The request comes through a GRIP proxy and has a valid signature.
}
```

The first parameter is the value of the `Grip-Sig` header, or `null` or `undefined` if the request does not have
the header. The second parameter has the `grip` and `gripVerifyKey` options. The function returns a promise that
resolves to an object with the same fields as `c.var.gripSig`. If the configuration has no `grip` value, or if it is not
valid, the function throws an error. The function also throws an error if the GRIP URL is not valid. If the header is
present, it also throws an error if a verify key that starts with `base64:` is not valid base64. Other verify keys that
cannot be used do not cause an error, and `isSigned` is `false`.
A configuration object must have a `control_uri` string.

### Examples

This repository contains examples to illustrate the use of `serve-grip` with Express, Hono (on Node.js and on
Fastly Compute), Koa, and Next.js. They are in the [`examples`](./examples) directory. For details on each example,
read the `README.md` file in its directory.

The examples use the `serve-grip` package from this repository. npm installs a copy of the package in each
example (the `.npmrc` file of each example sets `install-links=true`), so build the package with
`npm run build-package` in the root directory before you install an example. After you change the source of the
package, build it again and refresh the copy in the example. For the steps, see
[Using the local package](./examples/README.md#using-the-local-package).

### Advanced

#### Fastly Compute

[Fastly Compute](https://www.fastly.com/documentation/guides/compute/getting-started-with-compute/) is an advanced
edge computing platform that runs code (compiled to WebAssembly) on Fastly's global edge network.

When using Fastly Compute, a single application can both **initiate a GRIP handoff** and **process proxied GRIP
requests** by configuring the application itself as the backend. In this setup, the app runs *twice* per request:
- once as the **outer Compute app**, which activates the GRIP proxy, and
- once again as the **inner proxied app**, invoked through the GRIP proxy.

To support this pattern, `@fanoutio/serve-grip/hono` provides an additional Hono middleware,
**`fanoutSelfHandoffMiddleware`**, which is included automatically when running under the Fastly Compute JavaScript
SDK (via the [`fastly` conditional runtime key](https://runtime-keys.proposal.wintercg.org/#fastly)).

```ts
import { fanoutSelfHandoffMiddleware } from '@fanoutio/serve-grip/hono';

app.get('/api/*', fanoutSelfHandoffMiddleware('self'));
```

This middleware inspects whether the app is running in the outer Compute context or the inner proxied context:
- In the **outer** context, it performs a Fanout handoff back to `'self'`, which must be defined as a backend in your
   Fastly service that points to itself.
- In the **inner** context, it allows the request to continue as usual.

> [!NOTE]
> The examples in this repository demonstrate this configuration with
> [Fastly Fanout local testing](https://www.fastly.com/documentation/guides/concepts/real-time-messaging/fanout/#run-the-service-locally):
> - [hono-compute-http](./examples/hono-compute-http)
> - [hono-compute-ws](./examples/hono-compute-ws)

When deploying to your Fastly account, ensure that:
1. **Fanout is enabled** on your service, and
2. A **backend pointing to itself** is configured.

For more details, see
[Deploy to a Fastly Service](https://www.fastly.com/documentation/guides/concepts/real-time-messaging/fanout/#deploy-to-a-fastly-service)
in the Fastly documentation.

## License

(C) 2015, 2020 Fanout, Inc.  
(C) 2025 Fastly, Inc.
Licensed under the MIT License, see file LICENSE.md for details.
