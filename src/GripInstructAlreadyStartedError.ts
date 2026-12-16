import { GripInstructError } from './GripInstructError.js';

/** Thrown by `startInstruct()` when a GripInstruct is already started for the request. */
export class GripInstructAlreadyStartedError extends GripInstructError {
    constructor() {
        super('GripInstruct Already Started');
        this.name = 'GripInstructAlreadyStartedError';
    }
}
