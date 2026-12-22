import { WebSocketContext } from '@fanoutio/grip';

export interface IRequestGrip {
    /** @deprecated Use `req.gripSig.isProxied` (Node.js) or `c.var.gripSig.isProxied` (Hono). */
    isProxied: boolean;
    /** @deprecated Use `req.gripSig.isSigned` (Node.js) or `c.var.gripSig.isSigned` (Hono). */
    isSigned: boolean;
    /** @deprecated Use `req.gripSig.needsSigned` (Node.js) or `c.var.gripSig.needsSigned` (Hono). */
    needsSigned: boolean;
    wsContext: WebSocketContext | null;
}
