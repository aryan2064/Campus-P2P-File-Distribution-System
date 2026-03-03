require('dotenv').config();
const { createApp } = require("./app");
const { HEARTBEAT_INTERVAL_SEC } = require("./services/trackerService");

const PORT = Number(process.env.TRACKER_PORT || 4000);
const { app, trackerService } = createApp();

setInterval(() => trackerService.evictDeadPeers(), HEARTBEAT_INTERVAL_SEC * 1000);

app.listen(PORT, () => {
  console.log(`Tracker listening on ${PORT}`);
});
