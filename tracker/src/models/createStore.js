const path = require("path");
const { TrackerStore } = require("./trackerStore");
const { FileBackedTrackerStore } = require("./fileBackedTrackerStore");

function createStore() {
  const storeType = (process.env.TRACKER_STORE || "memory").toLowerCase();
  if (storeType === "file") {
    const stateFile =
      process.env.TRACKER_STATE_FILE || path.join(process.cwd(), ".tracker-data", "state.json");
    return new FileBackedTrackerStore(stateFile);
  }
  return new TrackerStore();
}

module.exports = {
  createStore
};
