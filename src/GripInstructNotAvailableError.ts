import { GripInstructError } from './GripInstructError.js';

export class GripInstructNotAvailableError extends GripInstructError {
    constructor() {
        super('GripInstruct Not Available');
        this.name = 'GripInstructNotAvailableError';
    }
}
