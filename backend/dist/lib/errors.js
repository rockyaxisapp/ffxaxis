import { ZodError } from 'zod';
import { isProduction } from './env.js';
/** Error carrying an HTTP status and a stable machine-readable code. */
export class ApiError extends Error {
    status;
    code;
    details;
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
        this.name = 'ApiError';
    }
}
export function notFoundHandler(req, res) {
    res.status(404).json({
        ok: false,
        error: { code: 'not_found', message: `Route ${req.method} ${req.path} not found` },
    });
}
export function errorHandler(err, _req, res, _next) {
    // Malformed JSON bodies should be a 400, not a 500.
    if (err instanceof SyntaxError &&
        typeof err === 'object' &&
        err !== null &&
        'status' in err &&
        err.status === 400) {
        res.status(400).json({
            ok: false,
            error: { code: 'invalid_json', message: 'Request body is not valid JSON' },
        });
        return;
    }
    if (err instanceof ZodError) {
        res.status(400).json({
            ok: false,
            error: {
                code: 'validation_failed',
                message: 'Request validation failed',
                details: err.issues.map((i) => ({
                    field: i.path.join('.'),
                    message: i.message,
                })),
            },
        });
        return;
    }
    if (err instanceof ApiError) {
        res.status(err.status).json({
            ok: false,
            error: { code: err.code, message: err.message, details: err.details },
        });
        return;
    }
    console.error('[unhandled error]', err);
    res.status(500).json({
        ok: false,
        error: {
            code: 'internal_error',
            message: isProduction()
                ? 'Something went wrong. Please try again.'
                : `Internal error: ${err instanceof Error ? err.message : String(err)}`,
        },
    });
}
//# sourceMappingURL=errors.js.map