// Returns true if the middleware adds the GRIP instruction headers to a response that has this status.
// This is true only for a 2xx or 304 status.
// The GRIP proxy holds a response that has GRIP instruction headers, also when the status is an error status.
// To send a different status to the client, use GripInstruct.setStatus() (the Grip-Status header).
export function canApplyGripInstruct(status: number): boolean {
    return (status >= 200 && status < 300) || status === 304;
}
