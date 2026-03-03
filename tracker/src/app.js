const express = require("express");
const { createStore } = require("./models/createStore");
const { TrackerService } = require("./services/trackerService");
const { createPeerRoutes } = require("./routes/peerRoutes");
const { createFileRoutes } = require("./routes/fileRoutes");
const { errorHandler } = require("./middleware/http");

function createApp(options = {}) {
  const app = express();
  const store = options.store || createStore();
  const trackerService = new TrackerService(store);

  app.use(express.json({ limit: "2mb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "tracker" });
  });

  app.use("/api/peers", createPeerRoutes(trackerService));
  app.use("/api/files", createFileRoutes(trackerService));
  app.get("/api/stats", (_req, res) => {
    res.json(trackerService.getStats());
  });
  app.use(errorHandler);

  return { app, trackerService };
}

module.exports = {
  createApp
};
