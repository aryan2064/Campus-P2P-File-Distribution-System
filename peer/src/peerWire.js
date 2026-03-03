const net = require("net");
const { MESSAGE_TYPES, encodeFrame, FrameDecoder } = require("../../shared/src/protocol");

class PeerWire {
  constructor({ localPeerId, localHost, localPort, pieceManager, stats }) {
    this.localPeerId = localPeerId;
    this.localHost = localHost;
    this.localPort = localPort;
    this.pieceManager = pieceManager;
    this.stats = stats;
    this.server = null;
    this.connections = new Map();
  }

  startServer(port) {
    this.server = net.createServer((socket) => this.attachSocket(socket, null, true));
    return new Promise((resolve) => {
      this.server.listen(port, resolve);
    });
  }

  async connectToPeer(peer, fileId) {
    const key = `${peer.host}:${peer.port}`;
    if (this.connections.has(key)) return this.connections.get(key);
    const socket = net.createConnection({ host: peer.host, port: peer.port });
    const conn = this.attachSocket(socket, peer, false);
    await new Promise((resolve, reject) => {
      socket.once("connect", resolve);
      socket.once("error", reject);
    });

    this.send(socket, {
      type: MESSAGE_TYPES.HANDSHAKE,
      peerId: this.localPeerId,
      host: this.localHost,
      port: this.localPort,
      fileId
    });

    return conn;
  }

  attachSocket(socket, peer, inbound) {
    const decoder = new FrameDecoder();
    const conn = {
      socket,
      peer: peer || null,
      inbound,
      fileId: null,
      bitfield: null,
      lastSeen: Date.now(),
      pendingPieceRequests: new Map(),
      sentHandshake: false,
      sentBitfield: false
    };

    socket.on("data", async (chunk) => {
      const messages = decoder.push(chunk);
      for (const message of messages) {
        conn.lastSeen = Date.now();
        await this.handleMessage(conn, message);
      }
    });

    socket.on("error", () => this.closeConnection(conn));
    socket.on("close", () => this.closeConnection(conn));

    if (peer) {
      conn.sentHandshake = true;
      this.connections.set(`${peer.host}:${peer.port}`, conn);
    }
    return conn;
  }

  closeConnection(conn) {
    if (!conn.peer) return;
    const key = `${conn.peer.host}:${conn.peer.port}`;
    this.connections.delete(key);
  }

  send(socket, message) {
    socket.write(encodeFrame(message));
  }

  async handleMessage(conn, message) {
    if (message.type === MESSAGE_TYPES.HANDSHAKE) {
      conn.peer = { peerId: message.peerId, host: message.host, port: message.port };
      conn.fileId = message.fileId;
      this.connections.set(`${message.host}:${message.port}`, conn);
      if (!conn.sentHandshake) {
        this.send(conn.socket, {
          type: MESSAGE_TYPES.HANDSHAKE,
          peerId: this.localPeerId,
          host: this.localHost,
          port: this.localPort,
          fileId: message.fileId
        });
        conn.sentHandshake = true;
      }
      if (!conn.sentBitfield) {
        let bitfield = null;
        try {
          bitfield = this.pieceManager.getBitfield(message.fileId);
        } catch {
          // File removed or unknown on this peer; don't advertise bitfield.
          return;
        }
        this.send(conn.socket, { type: MESSAGE_TYPES.BITFIELD, fileId: message.fileId, bitfield });
        conn.sentBitfield = true;
      }
      return;
    }

    if (message.type === MESSAGE_TYPES.BITFIELD) {
      conn.fileId = message.fileId;
      conn.bitfield = message.bitfield;
      return;
    }

    if (message.type === MESSAGE_TYPES.REQUEST) {
      let piece = null;
      try {
        piece = this.pieceManager.readPiece(message.fileId, message.pieceIndex);
      } catch {
        // File removed or unknown, ignore request.
        return;
      }
      if (!piece) return;
      this.stats.uploadedBytes += Buffer.byteLength(piece.data, "base64");
      this.send(conn.socket, {
        type: MESSAGE_TYPES.PIECE,
        fileId: message.fileId,
        pieceIndex: message.pieceIndex,
        pieceHash: piece.pieceHash,
        data: piece.data
      });
      return;
    }

    if (message.type === MESSAGE_TYPES.PIECE) {
      const key = `${message.fileId}:${message.pieceIndex}`;
      const resolver = conn.pendingPieceRequests.get(key);
      if (resolver) {
        conn.pendingPieceRequests.delete(key);
        resolver(message);
      }
      return;
    }

    if (message.type === MESSAGE_TYPES.HAVE) {
      if (!conn.bitfield) return;
      const chars = conn.bitfield.split("");
      chars[message.pieceIndex] = "1";
      conn.bitfield = chars.join("");
      return;
    }

    if (message.type === MESSAGE_TYPES.HEARTBEAT) {
      this.send(conn.socket, { type: MESSAGE_TYPES.HEARTBEAT, ts: Date.now() });
    }
  }

  requestPiece(conn, fileId, pieceIndex) {
    this.send(conn.socket, { type: MESSAGE_TYPES.REQUEST, fileId, pieceIndex });
  }

  requestPieceAwait(conn, fileId, pieceIndex, timeoutMs = 4000) {
    const key = `${fileId}:${pieceIndex}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        conn.pendingPieceRequests.delete(key);
        resolve(null);
      }, timeoutMs);

      conn.pendingPieceRequests.set(key, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
      this.requestPiece(conn, fileId, pieceIndex);
    });
  }

  broadcastHave(fileId, pieceIndex) {
    for (const conn of this.connections.values()) {
      if (conn.fileId !== fileId) continue;
      this.send(conn.socket, { type: MESSAGE_TYPES.HAVE, fileId, pieceIndex });
    }
  }

  getConnectionsForFile(fileId) {
    return [...this.connections.values()].filter((c) => c.fileId === fileId && c.peer);
  }
}

module.exports = {
  PeerWire
};
