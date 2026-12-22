# examples

This directory contains some examples for using `serve-grip`.

| Name                | Description                                                                        |
|---------------------|------------------------------------------------------------------------------------|
| `express-http`      | Example for using `serve-grip` with HTTP formats in Express                        |
| `express-ws`        | Example for using `serve-grip` with WebSockets-over-HTTP in Express                |
| `hono-http`         | Example for using `serve-grip` with HTTP formats in Hono on Node.js                |
| `hono-ws`           | Example for using `serve-grip` with WebSockets-over-HTTP in Hono on Node.js        |
| `hono-compute-http` | Example for using `serve-grip` with HTTP formats in Hono on Fastly Compute         |
| `hono-compute-ws`   | Example for using `serve-grip` with WebSockets-over-HTTP in Hono on Fastly Compute |
| `koa-http`          | Example for using `serve-grip` with HTTP formats in Koa                            |
| `koa-ws`            | Example for using `serve-grip` with WebSockets-over-HTTP in Koa                    |
| `next-http`         | Example for using `serve-grip` with HTTP formats in Next.js                        |
| `next-ws`           | Example for using `serve-grip` with WebSockets-over-HTTP in Next.js                |

## Using the local package

The examples use the `@fanoutio/serve-grip` package from this repository, and not the
package from npm. Each example has `"@fanoutio/serve-grip": "file:../../"` in its
`package.json`, and an `.npmrc` file that sets `install-links=true`. With these
settings, npm installs a copy of the package (the files that `npm pack` includes, such as
the files in `build/`) in the `node_modules` directory of the example. It does not make a link.
Because of this, the package uses the dependencies of the example, and the example has only one copy
of `@fanoutio/grip` (and of `hono`, for the Hono examples).

npm does not build the package when it makes the copy. Before you install an example,
build the package in the root of this repository:

```
npm install
npm run build-package
```

Then, in the directory of the example, install the dependencies:

```
npm install
```

After you change the source of `@fanoutio/serve-grip`, build the package again, and then
refresh the copy in the example:

```
rm -rf node_modules/@fanoutio/serve-grip
npm install
```

### Copying an example out of this repository

If you copy an example out of this repository, it can no longer find the local
package. In the copy, change the `@fanoutio/serve-grip` dependency to the package from
npm (you can also delete the `.npmrc` file):

```
npm install @fanoutio/serve-grip
```
