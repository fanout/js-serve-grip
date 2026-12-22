import { describe, it } from 'node:test';
import assert from 'node:assert';

import {
    GripInstructAlreadyStartedError,
    GripInstructError,
    GripInstructNotAvailableError,
} from '../../src/index.js';
import * as serveGrip from '../../src/index-node.js';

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

    it('a class can extend GripInstructError and set message', () => {
        class MyError extends GripInstructError {
            message = 'custom';
        }
        const err = new MyError();
        assert.strictEqual(err.message, 'custom');
        assert.ok(err instanceof Error);
        assert.ok(err instanceof GripInstructError);
    });

    it('the package does not export the removed Exception names', () => {
        const names = Object.keys(serveGrip);
        assert.ok(!names.includes('GripInstructException'));
        assert.ok(!names.includes('GripInstructNotAvailableException'));
        assert.ok(!names.includes('GripInstructAlreadyStartedException'));
    });

});
