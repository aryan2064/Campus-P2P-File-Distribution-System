# Campus P2P File Distribution System

A distributed Peer-to-Peer (P2P) file sharing system designed for Local Area Network (LAN) environments. This project implements tracker-based discovery and concurrent TCP piece exchange to demonstrate core distributed systems principles including data fragmentation, integrity verification, and fault tolerance.

## Core Objectives

* **Decoupled Control Plane:** Implementation of a Node.js tracker to manage swarm metadata without handling file payloads.
* **Custom Data Plane Protocol:** Development of a length-prefixed JSON protocol over TCP for peer-to-peer communication.
* **Data Integrity:** Piece-level SHA-256 hashing and validation before file reassembly.
* **Availability Logic:** Rarest-first piece selection to optimize swarm health.
* **Resilience:** Support for interrupted download resumption via persisted manifests and heartbeats for stale peer eviction.

---

## System Architecture

### 1. Tracker (Control Plane)

The tracker acts as the central coordination point. It maintains an index of active peers and the availability of file chunks.

* **Functionality:** Peer registration, heartbeat monitoring, and bitfield tracking.
* **Persistence:** Configurable storage (in-memory or file-backed).
* **API:** RESTful endpoints for file registration and peer discovery.

### 2. Peer Node (Data Plane)

Each node operates as both a TCP server and a client.

* **Chunk Management:** Files are partitioned into chunks; each chunk is verified against a SHA-256 hash provided by the tracker.
* **Download State Machine:** Tracks chunks via `NEEDED`, `IN_PROGRESS`, and `COMPLETED` states.
* **Concurrency:** Facilitates simultaneous downloads from multiple peers to maximize LAN bandwidth utilization.
* **Local Control:** Provides a local API for the dashboard to trigger uploads, downloads, and file reassembly.

### 3. Client Dashboard

A React-based interface for managing the local peer node.

* **Features:** Progress monitoring, file sharing via multipart upload, and "Save to Device" functionality for completed transfers.

---

## Technical Specifications

### Protocol Definition

Communication utilizes raw TCP sockets. Each message follows a specific framing structure:

* **Prefix:** 4-byte big-endian integer defining payload length.
* **Payload:** UTF-8 encoded JSON.

**Supported Message Types:**

* `HANDSHAKE`: Initial connection establishment.
* `BITFIELD`: Exchange of available piece indices.
* `REQUEST`: Requesting a specific chunk from a peer.
* `PIECE`: Transmission of the requested data chunk.
* `HAVE`: Notification to the swarm regarding a newly completed piece.

### Project Structure

* `/tracker`: Tracker service logic (models, services, routes).
* `/peer`: Peer service, TCP server/client, and piece manager.
* `/shared`: Common utilities for hashing and message framing.
* `/client`: Frontend dashboard (React + Vite).
* `/scripts`: Automation for benchmarking and scaling tests.

---

## Installation and Execution

### 1. Setup

```bash
npm install
cp .env.example .env

```

### 2. Manual Start

**Tracker:**

```bash
npm run dev:tracker

```

**Peer:**

```bash
npm run dev:peer

```

**Dashboard:**

```bash
npm run dev:client

```

## Benchmarking and Validation

The system includes a benchmarking harness to evaluate performance across different network conditions and swarm sizes.

* **Standard Benchmark:** `npm run benchmark`
Generates `benchmark-report.json` tracking total transfer duration and throughput.
* **Scaling Analysis:** `npm run scale:benchmark`
Executes sequential tests with increasing peer counts (e.g., 2, 3, 4, 5) and outputs a performance summary in `scaling-report.md`.

## Known Constraints

* **Environment:** Designed specifically for LAN use; does not support NAT traversal or DHT.
* **Security:** Lacks production-grade authentication and TLS.
* **Compatibility:** Not compatible with the BitTorrent protocol specification.

