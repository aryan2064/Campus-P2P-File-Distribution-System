const fs = require("fs");
const path = require("path");
const { sha256Buffer } = require("../../shared/src/hash");

async function iterateFilePieces(filePath, pieceSize, onPiece) {
  const highWaterMark = Math.max(pieceSize, 64 * 1024);

  return new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath, { highWaterMark });
    let carry = Buffer.alloc(0);
    let pieceIndex = 0;
    let totalSize = 0;

    stream.on("data", async (chunk) => {
      stream.pause();
      try {
        totalSize += chunk.length;
        carry = carry.length === 0 ? chunk : Buffer.concat([carry, chunk]);
        while (carry.length >= pieceSize) {
          const piece = carry.subarray(0, pieceSize);
          carry = carry.subarray(pieceSize);
          await onPiece(piece, pieceIndex);
          pieceIndex += 1;
        }
        stream.resume();
      } catch (err) {
        stream.destroy(err);
      }
    });

    stream.on("end", async () => {
      try {
        if (carry.length > 0) {
          await onPiece(carry, pieceIndex);
          pieceIndex += 1;
        }
        resolve({
          fileName: path.basename(filePath),
          totalSize,
          pieceSize,
          totalPieces: pieceIndex
        });
      } catch (err) {
        reject(err);
      }
    });

    stream.on("error", reject);
  });
}

async function computeFileMetadata(filePath, pieceSize) {
  const pieceHashes = [];
  const summary = await iterateFilePieces(filePath, pieceSize, async (piece) => {
    pieceHashes.push(sha256Buffer(piece));
  });

  return {
    ...summary,
    pieceHashes
  };
}

module.exports = {
  computeFileMetadata,
  iterateFilePieces
};
