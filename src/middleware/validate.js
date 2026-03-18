'use strict';

/**
 * Middleware factory: validates req.body against a Joi schema.
 * Returns 400 with field-level errors on failure.
 */
function validate(schema) {
    return (req, res, next) => {
        const { error, value } = schema.validate(req.body, {
            abortEarly: false,
            stripUnknown: true,
        });

        if (error) {
            const details = error.details.map((d) => ({
                field: d.path.join('.'),
                message: d.message,
            }));
            return res.status(400).json({
                success: false,
                error: {
                    code: 'VALIDATION_ERROR',
                    message: 'Invalid request body',
                    details,
                },
            });
        }

        req.body = value; // use sanitized value
        next();
    };
}

module.exports = validate;
