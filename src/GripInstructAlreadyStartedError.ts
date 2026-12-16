import { GripInstructError } from './GripInstructError.js';

export class GripInstructAlreadyStartedError extends GripInstructError {
    constructor() {
        super('GripInstruct Already Started');
        this.name = 'GripInstructAlreadyStartedError';
    }
}
