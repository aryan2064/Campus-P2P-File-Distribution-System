function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function notFound(message) {
  const err = new Error(message);
  err.status = 404;
  return err;
}

function errorHandler(err, _req, res, _next) {
  const status = err.status || 500;
  const message = status >= 500 ? "internal server error" : err.message;
  res.status(status).json({ error: message });
}

module.exports = {
  badRequest,
  notFound,
  errorHandler
};
