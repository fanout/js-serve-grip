import { GripInstructError } from './GripInstructError.js';

export class GripInstructNotAvailableError extends GripInstructError {
    constructor(options?: ErrorOptions) {
        super('GripInstruct Not Available', options);
        this.name = 'GripInstructNotAvailableError';
    }
}
