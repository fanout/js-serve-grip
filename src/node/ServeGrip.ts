import {
    type IncomingMessage,
    type ServerResponse,
    type OutgoingHttpHeaders,
} from 'node:http';

import debug from '../debug.js';

import {
    GripInstruct,
    WebSocketContext,
    encodeWebSocketEvents,
    Channel,
    isNodeReqWsOverHttp,
    getWebSocketContextFromNodeReq,
} from '@fanoutio/grip';

import { type IRequestGrip } from '../IRequestGrip.js';
import { type IResponseGrip } from '../IResponseGrip.js';
import { type GripSigContext } from '../gripSig.js';
import { type IServeGripConfig } from '../IServeGripConfig.js';
import { type OnAfterSetupParams, ServeGripBase } from '../ServeGripBase.js';

// The type of req.grip. The Grip-Sig fields are deprecated: use req.gripSig.
export type NodeRequestGrip =
    & Omit<IRequestGrip, 'isProxied' | 'isSigned' | 'needsSigned'>
    & {
        /** @deprecated Use `req.gripSig.isProxied`. */
        isProxied: boolean,
        /** @deprecated Use `req.gripSig.isSigned`. */
        isSigned: boolean,
        /** @deprecated Use `req.gripSig.needsSigned`. */
        needsSigned: boolean,
    }
;

declare module 'node:http' {
    interface IncomingMessage {
        grip?: NodeRequestGrip;
        gripSig?: GripSigContext;
    }
    interface ServerResponse {
        grip?: IResponseGrip;
    }
}

type NextFunction = (e?: Error) => void;

export class ServeGrip extends ServeGripBase<IncomingMessage, ServerResponse> {
    constructor(config?: IServeGripConfig, fn: string = 'exec') {
        super(config, fn);
    }

    exec(req: IncomingMessage, res: ServerResponse, fn: NextFunction) {
        debug('ServeGrip#exec - serveGrip invoked as Middleware function');
        let err: Error | undefined;
        this.run(req, res)
            .catch((ex) => (err = ex))
            .then((result) => {
                if (err !== undefined) {
                    fn(err);
                } else {
                    if (result) {
                        fn();
                    }
                }
            });
    }

    getRequestGrip(req: IncomingMessage) {
        return req.grip;
    }

    setRequestGrip(req: IncomingMessage, grip: IRequestGrip) {
        req.grip = grip;
        req.gripSig = {
            isProxied: grip.isProxied,
            isSigned: grip.isSigned,
            needsSigned: grip.needsSigned,
        };
    }

    isRequestWsOverHttp(req: IncomingMessage) {
        return isNodeReqWsOverHttp(req);
    }

    getRequestWebSocketContext(req: IncomingMessage) {
        return getWebSocketContextFromNodeReq(req);
    }

    getRequestHeaderValue(req: IncomingMessage, key: string)  {
        let value = req.headers[key];
        if(Array.isArray(value)) {
            value = value[0];
        }
        return value;
    }

    setResponseGrip(res: ServerResponse, grip: IResponseGrip) {
        res.grip = grip;
    }

    setResponseStatus(res: ServerResponse, code: number) {
        res.statusCode = code;
    }

    endResponse(res: ServerResponse, chunk: string) {
        return res.end(chunk);
    }

    onAfterSetup(params: OnAfterSetupParams<IncomingMessage, ServerResponse>) {

      // ## Monkey-patch res methods
      const { res, wsContext, gripInstructGetter } = params;
      if (wsContext != null) {
        debug('Monkey-patch res methods for WS-over-HTTP - start');

        this.monkeyPatchResMethodsForWebSocket(res, wsContext);

        debug('Monkey-patch res methods for WS-over-HTTP - end');
      } else {
        debug('Monkey-patch res methods for GripInstruct - start');

        this.monkeyPatchResMethodsForGripInstruct(res, gripInstructGetter);

        debug('Monkey-patch res methods for GripInstruct - end');
      }
    }

    monkeyPatchResMethodsForWebSocket(res: ServerResponse, wsContext: WebSocketContext) {
        debug('res.removeHeader');
        const resRemoveHeader = res.removeHeader;
        // @ts-ignore
        res.removeHeader = (name) => {
            debug('res.removeHeader - start');
            // If we have a WsContext, then we don't want to allow removing
            // the following headers. If both Content-Length and
            // Transfer-Encoding are removed, Node.js sends the body without
            // framing and closes the connection after the body.
            // writeHead removes Content-Length.
            let skip = false;
            if (name != null) {
                const nameLower = name.toLowerCase();
                if (nameLower === 'content-type' ||
                  nameLower === 'content-length' ||
                  nameLower === 'transfer-encoding'
                ) {
                    // turn into a no-op
                    skip = true;
                }
            }
            if (!skip) {
                debug('not skipping removeHeader', name);
                resRemoveHeader.call(res, name);
            } else {
                debug('skipping removeHeader', name);
            }
            debug('res.removeHeader - end');
        };

        debug('res.writeHead');
        const resWriteHead = res.writeHead;
        // @ts-ignore
        res.writeHead = (statusCode: number, reason?: string, obj?: OutgoingHttpHeaders) => {
            debug('res.writeHead - start');
            if (typeof reason === 'string') {
                // assume this was called like this:
                // writeHead(statusCode, reasonPhrase[, headers])
            } else {
                // this was called like this:
                // writeHead(statusCode[, headers])
                obj = reason;
            }

            debug('res.statusCode', res.statusCode);

            if (statusCode === 200 || statusCode === 204) {
                const wsContextHeaders = wsContext!.toHeaders();
                debug("Adding wsContext headers", wsContextHeaders);
                obj = Object.assign({}, obj, wsContextHeaders);
                // The body is the encoded WebSocket events. A Content-Length
                // that the application set is not correct for this body, so
                // remove it. Node.js then sends the body without a
                // Content-Length header (chunked for HTTP/1.1).
                for (const key of Object.keys(obj)) {
                    if (key.toLowerCase() === 'content-length') {
                        delete obj[key];
                    }
                }
                if (res.hasHeader('content-length')) {
                    resRemoveHeader.call(res, 'content-length');
                }
                // A framework or the application can set status code 204 when the body is empty.
                // This is fine because the main stream for WS-over-HTTP has
                // an empty body. However, WebSocket events are added to the
                // body, so the status code is changed to 200.
                statusCode = 200;
                reason = 'OK';
            }
            debug('res.writeHead - end');

            if (typeof reason === 'string') {
                // @ts-ignore
                return resWriteHead.call(res, statusCode, reason, obj);
            }
            return resWriteHead.call(res, statusCode, obj);
        };

        debug('res.end');
        const resEnd = res.end as (chunk?: any, encoding?: any, callback?: () => void) => ServerResponse;
        // @ts-ignore
        res.end = (chunk?: any, encoding?: any, callback?: () => void) => {
            debug('res.end - start');
            debug('res.statusCode', res.statusCode);
            if (res.writableEnded) {
                // The response has already ended, so the events are not written again.
                debug('res.end - end');
                return resEnd.call(res, chunk, encoding, callback);
            }
            if (res.statusCode === 200 || res.statusCode === 204) {
                debug('Getting outgoing events' );
                const events = wsContext!.getOutgoingEvents();
                debug('Encoding and writing events', events );
                res.write(encodeWebSocketEvents(events));
                // The encoded WebSocket events are the full body.
                // Do not write the chunk of the application. Keep only the callback.
                if (typeof chunk === 'function') {
                    callback = chunk;
                } else if (typeof encoding === 'function') {
                    callback = encoding;
                }
                debug('res.end - end');
                return resEnd.call(res, callback);
            }
            debug('res.end - end');

            return resEnd.call(res, chunk, encoding, callback);
        };

    }

    monkeyPatchResMethodsForGripInstruct(res: ServerResponse, gripInstructGetter: () => GripInstruct | null) {

        debug('res.writeHead');
        const resWriteHead = res.writeHead;
        // @ts-ignore
        res.writeHead = (statusCode: number, reason?: string, obj?: OutgoingHttpHeaders) => {
            debug('res.writeHead - start');
            if (typeof reason === 'string') {
                // assume this was called like this:
                // writeHead(statusCode, reasonPhrase[, headers])
            } else {
                // this was called like this:
                // writeHead(statusCode[, headers])
                obj = reason;
            }

            debug('res.statusCode', res.statusCode);

            const gripInstruct = gripInstructGetter();
            if (gripInstruct != null) {
                debug("GripInstruct present");
                if (statusCode === 304) {
                    // Code 304 only allows certain headers.
                    // Some web servers strictly enforce this.
                    // In that case we won't be able to use
                    // Grip- headers to talk to the proxy.
                    // Switch to code 200 and use Grip-Status
                    // to specify intended status.
                    debug("Using gripInstruct setStatus header to handle 304");
                    statusCode = 200;
                    reason = 'OK';
                    gripInstruct.setStatus(304);
                }
                // Apply prefix to channel names
                gripInstruct.channels = gripInstruct.channels.map(
                  (ch) => new Channel(this.prefix + ch.name, ch.prevId),
                );
                const gripInstructHeaders = gripInstruct.toHeaders();
                debug("Adding GripInstruct headers", gripInstructHeaders);
                obj = Object.assign({}, obj, gripInstructHeaders);
            } else {
                debug("GripInstruct not present");
            }
            debug('res.writeHead - end');

            if (typeof reason === 'string') {
                // @ts-ignore
                return resWriteHead.call(res, statusCode, reason, obj);
            }
            return resWriteHead.call(res, statusCode, obj);
        };

    }
}
