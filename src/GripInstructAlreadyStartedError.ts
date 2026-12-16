import { GripInstructError } from './GripInstructError.js';

export class GripInstructAlreadyStartedError extends GripInstructError {
    constructor(options?: ErrorOptions) {
        super('GripInstruct Already Started', options);
        this.name = 'GripInstructAlreadyStartedError';
    }
}
