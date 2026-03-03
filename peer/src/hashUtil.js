const fs = require("fs");
const path = require("path");
const { sha256Buffer } = require("../../shared/src/hash");

function computeFilePieces(filePath, pieceSize) {
  const fileBuffer = fs.readFileSync(filePath);
  const pieceHashes = [];
  const pieces = [];
  for (let offset = 0; offset < fileBuffer.length; offset += pieceSize) {
    const piece = fileBuffer.subarray(offset, Math.min(offset + pieceSize, fileBuffer.length));
    pieces.push(piece);
    pieceHashes.push(sha256Buffer(piece));
  }
  return {
    fileName: path.basename(filePath),
    totalSize: fileBuffer.length,
    pieceSize,
    totalPieces: pieces.length,
    pieceHashes,
    pieces
  };
}

module.exports = {
  computeFilePieces
};
