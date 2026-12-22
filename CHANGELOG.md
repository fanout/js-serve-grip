# js-serve-grip Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [unreleased]

### Changed

- **Breaking:** Uses `@fanoutio/grip` 5. `@fanoutio/grip` 5 has its own breaking changes, for example the key types and the minimum versions of Node.js and `@fastly/js-compute`. See the [`@fanoutio/grip` CHANGELOG](https://github.com/fanout/js-grip/blob/main/CHANGELOG.md).
- **Breaking:** Requires Node.js 22 or later. `package.json` has `"engines": { "node": ">= 22" }`.
- **Breaking:** On Fastly Compute, requires `@fastly/js-compute` 4.0 or later. The optional peer dependency is now `^4.0.0`.
- **Breaking:** The type declarations need TypeScript 5.7 or later. They use the global `JsonWebKey` and `CryptoKey` types, so the TypeScript project needs the `DOM` lib, or another lib that declares these types.
- **Breaking:** In the Node.js middleware, on a WebSocket-over-HTTP response with status 200 or 204, the encoded WebSocket events replace a body given to `res.end()`, also when there are no events. This also applies to `res.send()` and `res.json()` in Express. Before, this body was sent after the events. Data written before with `res.write()` still comes before the events. The Hono middleware already works in this way.
- When `grip` is a GRIP URL and `gripVerifyKey` is set, the URL is parsed into a configuration object, and `gripVerifyKey` is set as its `verify_key`. The key is not added to the URL. A `verify-key` in the URL still has precedence over `gripVerifyKey`.

### Added

- `req.gripSig` in the Node.js middleware (Express, Connect, Next.js, and other Node.js frameworks). It has `isProxied`, `isSigned`, and `needsSigned`, the same as `c.var.gripSig` in Hono. The `GripSigContext` type is also exported from `@fanoutio/serve-grip/node`.
- `gripVerifyKey` can also be a `JsonWebKey` or a `CryptoKey`. Before, it could be only a `string` or a `Uint8Array`. This applies to `serveGrip` (Hono), `ServeGrip` (Node.js), `verifyGripSig`, and `checkGripSig`.

### Deprecated

- `req.grip.isProxied`, `req.grip.isSigned`, and `req.grip.needsSigned` in the Node.js middleware. Use `req.gripSig`. A later major version will remove these fields. Until then, they have the same values as `req.gripSig`.
- `c.var.grip.isProxied`, `c.var.grip.isSigned`, and `c.var.grip.needsSigned` in Hono are still deprecated (since 4.4.0). Use `c.var.gripSig`. A later major version will remove these fields.

### Removed

- **Breaking:** `GripInstructException`, `GripInstructNotAvailableException`, and `GripInstructAlreadyStartedException`. Use `GripInstructError`, `GripInstructNotAvailableError`, and `GripInstructAlreadyStartedError`.
- **Breaking:** The experimental Koa support: the `.koa` property of `ServeGrip` from `@fanoutio/serve-grip/node`, and the `koa-http` and `koa-ws` examples.

### Fixed

- In the Hono `serveGrip` middleware, if the handler or a later middleware throws an error (Hono sets `c.error`), the response from `onError` goes out without changes. It gets no GRIP instruction headers (for example `Grip-Hold` and `Grip-Channel`), no change from 304 to 200, and, for a WebSocket-over-HTTP request, no WebSocket events. The GRIP proxy then does not hold the error response. A response with an error status that the handler sends itself still gets the GRIP instruction headers. The Node.js `ServeGrip` middleware (Express, Connect, Next.js, and other Node.js frameworks) cannot see the error, so it still adds the GRIP instruction headers, and the WebSocket events for status 200 or 204, to the error response. ([#8](https://github.com/fanout/js-serve-grip/issues/8))
- In the Node.js middleware, the WebSocket events of a WebSocket-over-HTTP response were cut short or lost when the framework set a `Content-Length` header, for example after `res.send('')` or `res.sendStatus(204)` in Express. The middleware now removes this header.

### How to upgrade

- Do the upgrade steps of `@fanoutio/grip` 5. See the [`@fanoutio/grip` CHANGELOG](https://github.com/fanout/js-grip/blob/main/CHANGELOG.md).
- If your application also depends on `@fanoutio/grip`, use version 5.
- Use Node.js 22 or later. On Fastly Compute, use `@fastly/js-compute` 4.0 or later.
- If you use TypeScript, use TypeScript 5.7 or later. Make sure that the project has the `DOM` lib, or another lib that declares the global `JsonWebKey` and `CryptoKey` types.
- Replace `GripInstructException` with `GripInstructError`, `GripInstructNotAvailableException` with `GripInstructNotAvailableError`, and `GripInstructAlreadyStartedException` with `GripInstructAlreadyStartedError`.
- Recommended: replace `req.grip.isProxied`, `req.grip.isSigned`, and `req.grip.needsSigned` with `req.gripSig.isProxied`, `req.gripSig.isSigned`, and `req.gripSig.needsSigned` in the Node.js middleware. In Hono, replace `c.var.grip.isProxied`, `c.var.grip.isSigned`, and `c.var.grip.needsSigned` with the same fields of `c.var.gripSig`. The old fields still work, but they are deprecated, and a later major version will remove them.
- Recommended: in Hono, if you use your own `Env` type with `serveGrip`, add `gripSig: GripSigContext` to its `Variables`, or use the `Variables` type of `@fanoutio/serve-grip/hono`. Import `GripSigContext` from `@fanoutio/serve-grip/hono`. If the `Variables` of your `Env` type have no `gripSig`, `c.var.gripSig` does not type-check.
- In the Node.js middleware, use `wsContext` (`accept()`, `send()`, and the other methods) to write WebSocket events. On a WebSocket-over-HTTP response with status 200 or 204, a body given to `res.end()` or `res.send()` is not sent.
- If you read the `gripProxies` field of a `ServeGrip` instance, it is now an array of configuration objects when `grip` is a GRIP URL and `gripVerifyKey` is set. For the same configuration, a custom `publisherClass` gets these configuration objects, not a URL string, in `applyConfigs()`.

## [4.4.0] - 2026-12-16

- Add the `GripInstructError`, `GripInstructNotAvailableError`, and `GripInstructAlreadyStartedError` classes. They extend `Error`, so they have a stack trace and Hono sends them to `onError`. `GripInstructException`, `GripInstructNotAvailableException`, and `GripInstructAlreadyStartedException` are deprecated aliases of these classes. On Hono 4, an app without `onError` now gets a 500 response instead of an error from `app.fetch()`.
- Fix the Hono `serveGrip` middleware: a 304 response with a GRIP instruction now gets status 200 and `Grip-Status: 304`. Before this fix, the status stayed 304.
- Support Hono 5. The optional peer dependency is now `^4.0.0 || ^5.0.0`.
- Build against Hono 5 and `@fastly/js-compute` 4.4
- Update the Hono examples to Hono 5. The Node.js examples use `@hono/node-server` 2, and the Compute examples use `@fastly/hono-fastly-compute` 0.5 and `@fastly/js-compute` 4.4.
- Fix a type error for `gripVerifyKey` in the Hono Compute examples
- Add the `verifyGripSig` Hono middleware at `@fanoutio/serve-grip/hono/verify`. It checks only the `Grip-Sig` header and sets `c.var.gripSig`. It imports only the code that checks the header. A bundler leaves out the `Publisher` and the WebSocket-over-HTTP code, so it is much smaller on Fastly Compute.
- Add the `checkGripSig` function. It checks the value of a `Grip-Sig` header against a GRIP configuration.
- The Hono `serveGrip` middleware also sets `c.var.gripSig`.
- Deprecate `isProxied`, `isSigned`, and `needsSigned` on the Hono `c.var.grip`. Use `c.var.gripSig` instead. `req.grip` in the Node.js middleware does not change.
- Use `Publisher.validateGripSig` from `@fanoutio/grip` to check the `Grip-Sig` header in `serveGrip`
- Set `"sideEffects": false` in `package.json`
- Use a no-op `debug` outside Node.js, through the `#debug` import
- Compile the unit tests with `tsc` and run them with `node --test`

## [4.3.0] - 2026-11-08

- Support `@fastly/js-compute` 4. The optional peer dependency is now `^3.0.0 || ^4.0.0`.
- Check grip signatures in sequence rather than in parallel to save CPU
- Update the Hono Compute examples to `@fastly/js-compute` 4
- Fix the GRIP verify key in the `hono-compute-http` example

## [4.2.0] - 2026-02-12

- Release to npmjs using updated CI workflow and trusted publishing
- Update to Hono 4.11

## [4.1.2] - 2025-11-20

- Make `fanoutSelfHandoffMiddleware` work based on whether `Grip-Sig` is set on the request
- Correct detection of isSigned
- Improve Hono examples

## [4.1.1] - 2025-10-17

- Replace node:buffer with Uint8Array everywhere
- Update Hono examples for 4.1.0
- Update README for Hono

## [4.1.0] - 2025-10-02

- Allow Hono middleware config param to be typed
- Allow Hono middleware config param to be async

## [4.0.0] - 2025-10-01

- BREAKING: Restructure hono middleware for lazy config
- Add fanoutSelfHandoffMiddleware in fastly export
- Export Variables type

## [3.0.0] - 2025-09-23

- BREAKING: Add "after setup" hook to `ServeGripBase`
- Add Hono support

## [2.0.1] - 2025-01-06

- Release to npmjs using CI workflow

## [2.0.0] - 2024-10-14

- Major update improving simplicity
- Simplified build, now exported as ESM modules only.
- Separated out Node.js support into its own export, `"@fanoutio/serve-grip/node"`.
  - This exports a version of `ServeGrip` that works with Node.js's `IncomingMessage` objects.
  - Added conditional export "node" that makes this available on the main `@fanoutio/serve-grip`
    export as well when the condition `"node"` is present when resolving imports.
- Removed `IGripApiRequest` and `IGripApiResponse` interfaces.
  - Subclasses of `ServeGripBase` are now to work directly with the TRequest and TResponse objects.

## [1.3.1] - 2023-09-14
- Bump dependency versions

## [1.3.0] - 2023-09-04
- Revert to npm instead of pnpm
- Support Fastly Fanout
- Use `getVerifyKey` and `getVerifyIss` to validate `Grip-Sig`
- Allow use of `gripVerifyKey` during configuration
- README updates

## [1.2.0] - 2022-06-06
- Use pnpm
- Add extension points so that other implementations can be created by extending `ServeGripBase` with implementations of `IGripApiRequest` and `IGripApiResponse`.

## [1.1.7] - 2021-01-07
- Added Koa support and examples

## [1.0.0] - 2020-08-24
- Initial Version.  Replaces `@fanoutio/express-grip`.
- Rewritten in TypeScript and exporting types files to enable static type checking and
  IDE completion. 
- CommonJS and ESM builds are standard TypeScript builds, so that they can be imported in
  Node and in modern bundlers that offer features such as tree shaking.
- Source code formatted with Prettier. 

### Added
- Added this Changelog file.
- Adds support for [Next.js](https://nextjs.org/).
- Added a shimmed `Buffer` object to browser build, as it is needed during JWT authorization.
- Added demos that can be run out of the box, for http and ws, for both express and Next.js.
  These are designed to be used with pushpin (https://pushpin.org).

### Changed
- Distributed as `@fanouio/serve-grip` to replace `@fanouio/express-grip`.
- The default export is no longer a single global instance that represents the middleware.
  Instead, this package exports a named ES6 class `ServeGrip` that accepts the options to
  define the instance's behavior.
- Source files moved from `/lib` to `/src`
- Improved README by being more straightforward with the basic use case.

### Removed
- Unlike express-grip, no longer requires the use of pre- and post- middlewares.  A single
  middleware is able to provide the necessary headers and content after routes have run.

[unreleased]: https://github.com/fanout/js-serve-grip/compare/v4.4.0...HEAD
[4.4.0]: https://github.com/fanout/js-serve-grip/compare/v4.3.0...v4.4.0
[4.3.0]: https://github.com/fanout/js-serve-grip/compare/v4.2.0...v4.3.0
[4.2.0]: https://github.com/fanout/js-serve-grip/compare/v4.1.2...v4.2.0
[4.1.2]: https://github.com/fanout/js-serve-grip/compare/v4.1.1...v4.1.2
[4.1.1]: https://github.com/fanout/js-serve-grip/compare/v4.1.0...v4.1.1
[4.1.0]: https://github.com/fanout/js-serve-grip/compare/v4.0.0...v4.1.0
[4.0.0]: https://github.com/fanout/js-serve-grip/compare/v3.0.0...v4.0.0
[3.0.0]: https://github.com/fanout/js-serve-grip/compare/v2.0.1...v3.0.0
[2.0.1]: https://github.com/fanout/js-serve-grip/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/fanout/js-serve-grip/compare/v1.3.1...v2.0.0
[1.3.1]: https://github.com/fanout/js-serve-grip/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/fanout/js-serve-grip/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/fanout/js-serve-grip/compare/v1.1.7...v1.2.0
[1.1.7]: https://github.com/fanout/js-serve-grip/compare/v1.0.0...v1.1.7
[1.0.0]: https://github.com/fanout/js-serve-grip/releases/tag/v1.0.0
