const express = require("express");
const { notFound } = require("../middleware/http");
const { validateBody } = require("../middleware/validate");
const { HEARTBEAT_INTERVAL_SEC } = require("../services/trackerService");
const { registerPeerSchema, heartbeatSchema } = require("../validation/schemas");

function createPeerRoutes(trackerService) {
  const router = express.Router();

  router.post("/register", validateBody(registerPeerSchema), (req, res, next) => {
    try {
      const { host, port, nodeName } = req.body;
      const result = trackerService.registerPeer({ host, port, nodeName });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/heartbeat", validateBody(heartbeatSchema), (req, res, next) => {
    try {
      const { peerId, uploadedBytes, downloadedBytes } = req.body;
      const ok = trackerService.heartbeat({ peerId, uploadedBytes, downloadedBytes });
      if (!ok) throw notFound("peer not found");
      res.json({ ok: true, heartbeatIntervalSec: HEARTBEAT_INTERVAL_SEC });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:peerId", (req, res) => {
    trackerService.removePeer(req.params.peerId);
    res.json({ ok: true });
  });

  return router;
}

module.exports = {
  createPeerRoutes
};
