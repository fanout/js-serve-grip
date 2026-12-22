# hono-http

Example for using serve-grip with HTTP formats in Hono running on Node.js.

1. To run the example, first build `serve-grip` by typing the following _in the root directory_
of this repository.
```
npm install
npm run build-package
```

2. Also, you will need to obtain and install Pushpin (https://pushpin.org/). Make sure that the
Pushpin `routes` file looks like this:
```
* localhost:3000
```

3. Next, switch to this example's directory and then type
```
npm install
```

This will install the dependencies for this project, including `serve-grip` and Hono.

The `.npmrc` file in this directory sets `install-links=true`, so `npm install` copies the
`serve-grip` package from the root directory of this repository into `node_modules`. It does not make a link.
After you change the source of `serve-grip`, build it again in the root directory with
`npm run build-package`. Then refresh the copy in this directory:
```
rm -rf node_modules/@fanoutio/serve-grip
npm install
```

4. Start the example application.
```
npm run dev
```

5. In another Terminal window, start Pushpin.
```
pushpin
```

6. In yet another Terminal window, issue an HTTP request.
```
curl -i http://localhost:7999/api/stream
```

7. Finally, in another Terminal window, post a message.
```
curl -i -H 'Content-Type: text/plain' -d 'foo' http://localhost:7999/api/publish
```

8. In the Terminal window from step 6, you will see the message appear. 
