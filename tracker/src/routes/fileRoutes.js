const express = require("express");
const { notFound } = require("../middleware/http");
const { validateBody } = require("../middleware/validate");
const { registerFileSchema, updateBitfieldSchema } = require("../validation/schemas");

function createFileRoutes(trackerService) {
  const router = express.Router();

  router.post("/register", validateBody(registerFileSchema), (req, res, next) => {
    try {
      const { peerId, fileName, totalSize, pieceSize, pieceHashes } = req.body;
      const file = trackerService.registerFile({
        peerId,
        fileName,
        totalSize,
        pieceSize,
        pieceHashes
      });
      if (!file) throw notFound("peer not found");
      res.status(201).json({
        fileId: file.fileId,
        infoHash: file.infoHash,
        totalPieces: file.totalPieces
      });
    } catch (err) {
      next(err);
    }
  });

  router.get("/", (_req, res) => {
    res.json({ files: trackerService.listFiles() });
  });

  router.get("/:fileId", (req, res, next) => {
    try {
      const file = trackerService.getFile(req.params.fileId);
      if (!file) throw notFound("file not found");
      res.json(file);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:fileId/peers", (req, res) => {
    const peers = trackerService.getPeersForFile(req.params.fileId, req.query.requesterPeerId);
    res.json({ peers });
  });

  router.post("/:fileId/bitfield", validateBody(updateBitfieldSchema), (req, res, next) => {
    try {
      const { peerId, bitfield, isSeeder } = req.body;
      const ok = trackerService.updateBitfield({
        peerId,
        fileId: req.params.fileId,
        bitfield,
        isSeeder
      });
      if (!ok) throw notFound("peer or file not found");
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:fileId/peers/:peerId", (req, res, next) => {
    try {
      const ok = trackerService.removePeerFromFile({
        fileId: req.params.fileId,
        peerId: req.params.peerId
      });
      if (!ok) throw notFound("peer or file not found");
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createFileRoutes
};
