const MESSAGE_TYPES = Object.freeze({
  HANDSHAKE: "HANDSHAKE",
  BITFIELD: "BITFIELD",
  REQUEST: "REQUEST",
  PIECE: "PIECE",
  HAVE: "HAVE",
  HEARTBEAT: "HEARTBEAT",
  ERROR: "ERROR"
});

function encodeFrame(message) {
  const payload = Buffer.from(JSON.stringify(message), "utf8");
  const frame = Buffer.allocUnsafe(4 + payload.length);
  frame.writeUInt32BE(payload.length, 0);
  payload.copy(frame, 4);
  return frame;
}

class FrameDecoder {
  constructor() {
    this.buffer = Buffer.alloc(0);
  }

  push(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const messages = [];

    while (this.buffer.length >= 4) {
      const size = this.buffer.readUInt32BE(0);
      if (this.buffer.length < 4 + size) {
        break;
      }

      const payload = this.buffer.subarray(4, 4 + size).toString("utf8");
      messages.push(JSON.parse(payload));
      this.buffer = this.buffer.subarray(4 + size);
    }

    return messages;
  }
}

module.exports = {
  MESSAGE_TYPES,
  encodeFrame,
  FrameDecoder
};
