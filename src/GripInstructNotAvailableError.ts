import { GripInstructError } from './GripInstructError.js';

/** Thrown by `startInstruct()` when the request is not proxied or is a WebSocket-over-HTTP request. */
export class GripInstructNotAvailableError extends GripInstructError {
    constructor() {
        super('GripInstruct Not Available');
        this.name = 'GripInstructNotAvailableError';
    }
}
