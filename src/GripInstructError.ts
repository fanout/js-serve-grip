/** Base class of the errors that `startInstruct()` throws. */
export abstract class GripInstructError extends Error {
    constructor(message?: string) {
        super(message);
        this.name = 'GripInstructError';
    }
}
