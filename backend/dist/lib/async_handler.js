/**
 * Wraps an async route handler so rejected promises reach the Express
 * error handler (Express 4 does not do this automatically).
 */
export function asyncHandler(handler) {
    return (req, res, next) => {
        void handler(req, res, next).catch(next);
    };
}
//# sourceMappingURL=async_handler.js.map