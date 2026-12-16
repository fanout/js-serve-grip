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

    it('the deprecated Exception names work as types and values', () => {
        const err: GripInstructNotAvailableException = new GripInstructNotAvailableError();
        const base: GripInstructException = err;
        const asError: GripInstructError = base;
        assert.ok(asError instanceof GripInstructNotAvailableException);
    });

    it('a class can extend the deprecated GripInstructException and set message', () => {
        class MyEx extends GripInstructException {
            message = 'custom';
        }
        const ex = new MyEx();
        assert.strictEqual(ex.message, 'custom');
        assert.ok(ex instanceof Error);
        assert.ok(ex instanceof GripInstructException);
        assert.ok(ex instanceof GripInstructError);
    });

});
