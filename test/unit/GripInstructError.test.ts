import { describe, it } from 'node:test';
import assert from 'node:assert';

import {
    GripInstructAlreadyStartedError,
    GripInstructAlreadyStartedException,
    GripInstructError,
    GripInstructException,
    GripInstructNotAvailableError,
    GripInstructNotAvailableException,
} from '../../src/index.js';

describe('GripInstruct errors', () => {

    it('GripInstructNotAvailableError is an Error with name, message, and stack', () => {
        const err = new GripInstructNotAvailableError();
        assert.ok(err instanceof Error);
        assert.ok(err instanceof GripInstructError);
        assert.ok(err instanceof GripInstructNotAvailableError);
        assert.strictEqual(err.name, 'GripInstructNotAvailableError');
        assert.strictEqual(err.message, 'GripInstruct Not Available');
        assert.strictEqual(typeof err.stack, 'string');
        assert.ok(err.stack?.includes('GripInstruct Not Available'));
    });

    it('GripInstructAlreadyStartedError is an Error with name, message, and stack', () => {
        const err = new GripInstructAlreadyStartedError();
        assert.ok(err instanceof Error);
        assert.ok(err instanceof GripInstructError);
        assert.ok(err instanceof GripInstructAlreadyStartedError);
        assert.strictEqual(err.name, 'GripInstructAlreadyStartedError');
        assert.strictEqual(err.message, 'GripInstruct Already Started');
        assert.strictEqual(typeof err.stack, 'string');
    });

    it('the errors accept a cause', () => {
        const cause = new Error('inner');
        assert.strictEqual(new GripInstructNotAvailableError({ cause }).cause, cause);
        assert.strictEqual(new GripInstructAlreadyStartedError({ cause }).cause, cause);
    });

    it('the deprecated Exception names match the Error classes', () => {
        const notAvailable: GripInstructNotAvailableException = new GripInstructNotAvailableError();
        assert.ok(notAvailable instanceof GripInstructNotAvailableException);
        assert.ok(notAvailable instanceof GripInstructException);
        assert.ok(!(notAvailable instanceof GripInstructAlreadyStartedException));

        const alreadyStarted: GripInstructAlreadyStartedException = new GripInstructAlreadyStartedError();
        assert.ok(alreadyStarted instanceof GripInstructAlreadyStartedException);
        assert.ok(alreadyStarted instanceof GripInstructException);
        assert.ok(!(alreadyStarted instanceof GripInstructNotAvailableException));

        assert.strictEqual(GripInstructNotAvailableException, GripInstructNotAvailableError);
        assert.strictEqual(GripInstructAlreadyStartedException, GripInstructAlreadyStartedError);
        assert.strictEqual(GripInstructException, GripInstructError);
    });

});
