import { CHANNEL_NAME, serveGripMiddleware } from '../../lib/grip';

export default async (req, res) => {

    await serveGripMiddleware.run(req, res);

    const { method } = req;
    if (method === 'GET') {

        if (req.gripSig.isProxied) {

            const gripInstruct = res.grip.startInstruct();
            gripInstruct.addChannel(CHANNEL_NAME);
            gripInstruct.setHoldStream();

            res.setHeader('Content-Type', 'text/plain');
            res.end("[open stream]\n");

        } else {

            res.setHeader('Content-Type', 'text/plain');
            res.end("[not proxied]\n");

        }

    } else {

        res.statusCode = 405; // Method not allowed.
        res.end();

    }

};
