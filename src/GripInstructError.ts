export abstract class GripInstructError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'GripInstructError';
    }
}
