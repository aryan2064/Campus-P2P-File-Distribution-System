const fs = require("fs");
const path = require("path");
const { TrackerStore } = require("./trackerStore");

class FileBackedTrackerStore extends TrackerStore {
  constructor(filePath) {
    super();
    this.filePath = filePath;
    this.tmpPath = `${filePath}.tmp`;
    this.load();
  }

  createPeer(payload) {
    const peer = super.createPeer(payload);
    this.persist();
    return peer;
  }

  updatePeerHeartbeat(peerId, stats) {
    const peer = super.updatePeerHeartbeat(peerId, stats);
    if (peer) this.persist();
    return peer;
  }

  deletePeer(peerId) {
    super.deletePeer(peerId);
    this.persist();
  }

  createFile(payload) {
    const file = super.createFile(payload);
    this.persist();
    return file;
  }

  upsertPeerFile(payload) {
    const row = super.upsertPeerFile(payload);
    this.persist();
    return row;
  }

  load() {
    if (!fs.existsSync(this.filePath)) return;
    const raw = fs.readFileSync(this.filePath, "utf8");
    if (!raw.trim()) return;
    const parsed = JSON.parse(raw);
    this.importState(parsed);
  }

  persist() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(this.tmpPath, JSON.stringify(this.exportState(), null, 2), "utf8");
    fs.renameSync(this.tmpPath, this.filePath);
  }
}

module.exports = {
  FileBackedTrackerStore
};
