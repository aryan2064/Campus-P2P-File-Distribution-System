const { badRequest } = require("./http");

function validateBody(schema) {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body || {});
    if (!result.success) {
      const msg = result.error.issues[0]?.message || "invalid request body";
      return next(badRequest(msg));
    }
    req.body = result.data;
    return next();
  };
}

module.exports = {
  validateBody
};
