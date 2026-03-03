# Campus P2P File Distribution System

LAN-only academic P2P file distribution project with:
- Tracker for metadata and peer discovery
- Peer nodes with TCP piece exchange
- Piece hashing, resume manifests, rarest-first selection baseline

## Current Implementation

- `tracker`:
  - Layered structure (`models/services/routes/middleware`)
  - Peer register + heartbeat + dead-peer eviction
  - File register, file list/details, peer discovery, bitfield updates
  - Input validation via Zod
  - Tracker stats endpoint (`/api/stats`)
  - In-memory or file-backed persistence (`TRACKER_STORE=memory|file`)
- `peer`:
  - Local control API (`/local/*`)
  - TCP P2P server/client with length-prefixed JSON protocol
  - Piece manager with `NEEDED/IN_PROGRESS/COMPLETED`
  - Per-piece SHA-256 verification
  - Resume via persisted manifest and piece files
  - Final file reassembly after all pieces are verified
  - Rarest-first downloader baseline
- `shared`:
  - Message types
  - Framing encode/decode
  - SHA-256 helper
- `client`:
  - React dashboard for file list, progress, peer stats, and contribution metrics

## Repository Layout

```text
/tracker/src
/peer/src
/shared/src
/client
/scripts
```

## Run

### 1) Install dependencies

```bash
npm install
```

### 2) Configure environment

1. Copy `.env.example` to `.env`.
2. Keep defaults for local testing.
3. For LAN usage, set `PEER_HOST` and `TRACKER_URL` to your host machine IP.

### 3) Start services (single machine)

Terminal 1:
```bash
npm run dev:tracker
```

Terminal 2 (peer 1):
```bash
npm run dev:peer
```

Terminal 3 (dashboard):
```bash
npm run dev:client
```

### 4) Use from GUI (recommended)

1. Open `http://localhost:5173`. On other device in same network open : `http://192.168.29.43:5173/`
2. Set **Peer API URL** to `http://localhost:5001`. for other devices :`http://192.168.29.43:5001/`
3. Click **Connect**.
4. In **Share a File**, pick a file and click **Start Sharing**.
5. In **Available Files**, click **Download** (or paste `fileId` in Download by ID).
6. Track progress in **My Download Sessions**.
7. Click **Save To Device** to download the completed file to your browser's default download folder.
8. Click **Stop Sharing** on a file to remove local data for that file and unregister this peer from seeding it.
   This action is only available on the same device/browser session that originally started sharing that file.

### 5) Start a second local peer (optional)

PowerShell:
```powershell
$env:PEER_PORT=7002
$env:CONTROL_PORT=5002
$env:PEER_DATA_DIR="$env:TEMP\campus-p2p-peer2"
npm run dev:peer
```

Git Bash:
```bash
export PEER_PORT=7002
export CONTROL_PORT=5002
export PEER_DATA_DIR="/c/Users/<your-user>/AppData/Local/Temp/campus-p2p-peer2"
npm run dev:peer
```

## Same-Network Multi-Device Setup

To use this across different devices on the same Wi-Fi/LAN:

1. On the host machine, set tracker and peer to LAN-reachable values (example IP `192.168.1.20`):
```env
TRACKER_PORT=4000
TRACKER_URL=http://192.168.1.20:4000
PEER_HOST=192.168.1.20
PEER_PORT=7001
CONTROL_PORT=5001
```
2. Start tracker, peer, and dashboard on host machine.
3. Open firewall ports on host machine: `4000`, `5001`, `7001`, `5173`.
4. From another device, open dashboard at:
`http://192.168.1.20:5173`
5. In dashboard, use Peer API URL:
`http://192.168.1.20:5001`

Browser downloads from **Save To Device** go to that device's browser default Downloads folder.

## Tests

```bash
npm --workspace tracker test
npm --workspace peer test
```

## Benchmark Harness

Run an automated local benchmark with multiple peers:

```bash
npm run benchmark
```

This script:
- Starts tracker + N peers
- Seeds a generated 5MB file from peer-1
- Starts downloads on remaining peers
- Polls until all complete
- Writes `benchmark-report.json` with duration and upload/download deltas

Useful env vars:
- `BENCH_PEER_COUNT` (default `3`)
- `BENCH_TRACKER_PORT` (default `4100`)
- `BENCH_BASE_PEER_PORT` (default `7101`)
- `BENCH_BASE_CONTROL_PORT` (default `5101`)
- `BENCH_TIMEOUT_MS` (default `120000`)

## Multi-Run Scaling Benchmark

Run sequential benchmark rounds for multiple swarm sizes and generate summary files:

```bash
npm run scale:benchmark
```

Outputs:
- `scaling-report.json`
- `scaling-report.md` (table format, easy to paste into resume/project docs)

Optional env vars:
- `BENCH_COUNTS` (comma-separated peer counts, default `2,3,4,5`)
- `SCALE_BASE_TRACKER_PORT` (default `4200`)
- `SCALE_BASE_PEER_PORT` (default `7200`)
- `SCALE_BASE_CONTROL_PORT` (default `5200`)

## One-Command Demo Stack

```bash
npm run demo:stack
```

Starts:
- tracker on `4000`
- peer1 on control `5001`, p2p `7001`
- peer2 on control `5002`, p2p `7002`
- dashboard on `5173`

## Protocol

Length-prefixed JSON over TCP:
- 4-byte big-endian payload length
- UTF-8 JSON payload

Message types:
- `HANDSHAKE`
- `BITFIELD`
- `REQUEST`
- `PIECE`
- `HAVE`
- `HEARTBEAT`

## Notes

- Tracker file-backed mode:

```bash
$env:TRACKER_STORE="file"
$env:TRACKER_STATE_FILE="C:/tmp/campus-p2p-tracker-state.json"
npm run dev:tracker
```

- Peer assembles the final file automatically after all pieces are verified; pieces/manifests are retained for resume and seeding.
## Environment Configuration

1. Copy `.env.example` to `.env`.
2. Adjust ports and paths as needed.
3. Tracker and peer services auto-load `.env` at startup.
