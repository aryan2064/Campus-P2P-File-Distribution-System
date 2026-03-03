const { z } = require("zod");

const registerPeerSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  nodeName: z.string().min(1).max(128).optional()
});

const heartbeatSchema = z.object({
  peerId: z.string().uuid(),
  uploadedBytes: z.number().int().min(0).optional(),
  downloadedBytes: z.number().int().min(0).optional()
});

const registerFileSchema = z.object({
  peerId: z.string().uuid(),
  fileName: z.string().min(1).max(255),
  totalSize: z.number().int().positive(),
  pieceSize: z.number().int().positive(),
  pieceHashes: z.array(z.string().regex(/^[a-f0-9]{64}$/)).min(1)
});

const updateBitfieldSchema = z.object({
  peerId: z.string().uuid(),
  bitfield: z.string().regex(/^[01]+$/),
  isSeeder: z.boolean().optional()
});

module.exports = {
  registerPeerSchema,
  heartbeatSchema,
  registerFileSchema,
  updateBitfieldSchema
};
