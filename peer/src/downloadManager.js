const { PIECE_STATE } = require("./pieceManager");

class DownloadManager {
  constructor({ pieceManager, peerWire, trackerClient, peerId, stats, onFileComplete }) {
    this.pieceManager = pieceManager;
    this.peerWire = peerWire;
    this.trackerClient = trackerClient;
    this.peerId = peerId;
    this.stats = stats;
    this.onFileComplete = onFileComplete || (async () => {});
    this.activeLoops = new Map();
    this.cancelled = new Set();
  }

  async start(fileId) {
    this.cancelled.delete(fileId);
    if (this.activeLoops.has(fileId)) return;
    const loop = this.run(fileId).finally(() => {
      this.activeLoops.delete(fileId);
      this.cancelled.delete(fileId);
    });
    this.activeLoops.set(fileId, loop);
    await loop;
  }

  stop(fileId) {
    this.cancelled.add(fileId);
  }

  async run(fileId) {
    while (!this.cancelled.has(fileId) && !this.pieceManager.isComplete(fileId)) {
      let peerList = null;
      try {
        peerList = await this.trackerClient.getFilePeers(fileId, this.peerId);
      } catch {
        await sleep(500);
        continue;
      }
      const peerInfos = peerList.peers || [];
      if (peerInfos.length === 0) {
        await sleep(1000);
        continue;
      }

      await Promise.all(
        peerInfos.slice(0, 5).map(async (peer) => {
          try {
            await this.peerWire.connectToPeer(peer, fileId);
          } catch {
            return;
          }
        })
      );

      const connections = this.peerWire.getConnectionsForFile(fileId);
      if (connections.length === 0) {
        await sleep(1000);
        continue;
      }

      try {
        await Promise.all(connections.map((conn) => this.downloadFromConnection(fileId, conn)));
        await this.trackerClient.updateBitfield(fileId, {
          peerId: this.peerId,
          bitfield: this.pieceManager.getBitfield(fileId),
          isSeeder: this.pieceManager.isComplete(fileId)
        });
      } catch {
        // File may have been removed locally while loop was active.
        if (this.cancelled.has(fileId)) return;
      }
      await sleep(100);
    }
    if (this.cancelled.has(fileId)) return;
    await this.onFileComplete(fileId);
  }

  async downloadFromConnection(fileId, conn) {
    if (!conn.bitfield) return;
    const nextPiece = this.pickRarestNeeded(fileId, conn.bitfield);
    if (nextPiece === -1) return;
    const pieceIndex = this.pieceManager.reserveNeededPiece(fileId, () => nextPiece);
    if (pieceIndex === -1) return;

    try {
      const pieceMessage = await this.peerWire.requestPieceAwait(conn, fileId, pieceIndex, 4000);
      if (!pieceMessage) {
        this.pieceManager.markNeeded(fileId, pieceIndex);
        return;
      }
      const ok = await this.pieceManager.savePiece(fileId, pieceIndex, pieceMessage.data);
      if (!ok) return;
      this.stats.downloadedBytes += Buffer.byteLength(pieceMessage.data, "base64");
      this.peerWire.broadcastHave(fileId, pieceIndex);
    } catch {
      this.pieceManager.markNeeded(fileId, pieceIndex);
    }
  }

  pickRarestNeeded(fileId, requiredBitfield) {
    const entry = this.pieceManager.ensureFile(fileId);
    const availability = new Array(entry.metadata.totalPieces).fill(0);

    for (const conn of this.peerWire.getConnectionsForFile(fileId)) {
      if (!conn.bitfield) continue;
      for (let i = 0; i < conn.bitfield.length; i += 1) {
        if (conn.bitfield[i] === "1") availability[i] += 1;
      }
    }

    let best = -1;
    let bestScore = Number.MAX_SAFE_INTEGER;
    for (let i = 0; i < entry.states.length; i += 1) {
      if (entry.states[i] !== PIECE_STATE.NEEDED) continue;
      if (requiredBitfield && requiredBitfield[i] !== "1") continue;
      if (availability[i] === 0) continue;
      if (availability[i] < bestScore) {
        bestScore = availability[i];
        best = i;
      }
    }
    return best;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = {
  DownloadManager
};
