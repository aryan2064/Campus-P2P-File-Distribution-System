import { useEffect, useState } from "react";
import { getDefaultBaseUrl, http, uploadFile } from "./api";

export default function App() {
  const [baseUrl, setBaseUrl] = useState(getDefaultBaseUrl());
  const [connected, setConnected] = useState(false);
  const [files, setFiles] = useState([]);
  const [downloads, setDownloads] = useState({});
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileIdInput, setFileIdInput] = useState("");
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [downloadIds, setDownloadIds] = useState(() => {
    try {
      const raw = window.localStorage.getItem("p2p_download_ids");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [ownerTokens, setOwnerTokens] = useState(() => {
    try {
      const raw = window.localStorage.getItem("p2p_owner_tokens");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  function saveOwnerTokens(next) {
    setOwnerTokens(next);
    try {
      window.localStorage.setItem("p2p_owner_tokens", JSON.stringify(next));
    } catch {
      // ignore storage failures
    }
  }

  function saveDownloadIds(next) {
    setDownloadIds(next);
    try {
      window.localStorage.setItem("p2p_download_ids", JSON.stringify(next));
    } catch {
      // ignore storage failures
    }
  }

  async function connect() {
    setError("");
    try {
      await http(baseUrl, "GET", "/health");
      setConnected(true);
      setStatusMessage("Peer API connected");
    } catch (err) {
      setConnected(false);
      setError(err.message);
    }
  }

  async function refreshAll() {
    if (!connected) return;
    try {
      const fileList = await http(baseUrl, "GET", "/local/files");
      const listed = fileList.files || [];
      setFiles(listed);

      const tracked = {};
      const staleIds = [];
      for (const id of downloadIds) {
        try {
          tracked[id] = await http(baseUrl, "GET", `/local/downloads/${id}/status`);
        } catch (err) {
          const isUnknown = err?.status === 404 || /unknown file/i.test(err?.message || "");
          if (isUnknown) {
            staleIds.push(id);
            continue;
          }
          throw err;
        }
      }

      if (staleIds.length > 0) {
        const staleSet = new Set(staleIds);
        const nextIds = downloadIds.filter((id) => !staleSet.has(id));
        if (nextIds.length !== downloadIds.length) {
          saveDownloadIds(nextIds);
        }
      }

      setDownloads(tracked);
    } catch (err) {
      setError(err.message);
    }
  }

  async function seedSelectedFile() {
    if (!selectedFile) return;
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      const res = await uploadFile(baseUrl, selectedFile);
      if (res.ownerToken) {
        const next = { ...ownerTokens, [res.fileId]: res.ownerToken };
        saveOwnerTokens(next);
      }
      setStatusMessage(`Now seeding: ${selectedFile.name} (fileId ${res.fileId})`);
      setSelectedFile(null);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function startDownload(fileId) {
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      await http(baseUrl, "POST", "/local/downloads/start", { fileId });
      if (!downloadIds.includes(fileId)) {
        saveDownloadIds([...downloadIds, fileId]);
      }
      setStatusMessage(`Download started for ${fileId}`);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function stopSharing(fileId) {
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      const ownerToken = ownerTokens[fileId];
      await http(baseUrl, "DELETE", `/local/files/${fileId}`, { ownerToken });
      const next = { ...ownerTokens };
      delete next[fileId];
      saveOwnerTokens(next);
      saveDownloadIds(downloadIds.filter((id) => id !== fileId));
      setStatusMessage(`Stopped sharing: ${fileId}`);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function manualAssemble(fileId) {
    setBusy(true);
    setError("");
    setStatusMessage("");
    try {
      const res = await http(baseUrl, "POST", `/local/downloads/${fileId}/assemble`);
      setStatusMessage(`File assembled: ${res.outputPath}`);
      await refreshAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function downloadToDevice(fileId) {
    const url = `${baseUrl}/local/downloads/${fileId}/file`;
    const link = document.createElement("a");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  useEffect(() => {
    connect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!connected) return undefined;
    refreshAll();
    const t = setInterval(refreshAll, 2000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, baseUrl, downloadIds]);

  return (
    <main className="page">
      <header className="hero">
        <div>
          <h1>Campus P2P</h1>
          <p>Simple LAN file sharing with peer contribution and live swarm progress.</p>
        </div>
      </header>

      <section className="panel control">
        <div className="row">
          <label htmlFor="peer-url">Peer API URL</label>
          <input
            id="peer-url"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://localhost:5001"
          />
          <button onClick={connect}>Connect</button>
        </div>
      </section>

      {error && <section className="panel error">{error}</section>}
      {statusMessage && <section className="panel success">{statusMessage}</section>}

      <section className="panel actions">
        <h2>Share a File</h2>
        <div className="upload-box">
          <input
            id="file-upload"
            type="file"
            onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
          />
          <div className="row">
            <span>{selectedFile ? selectedFile.name : "No file selected"}</span>
            <button disabled={!selectedFile || busy} onClick={seedSelectedFile}>
              Start Sharing
            </button>
          </div>
        </div>
      </section>

      <section className="panel actions">
        <h2>Download by File ID</h2>
        <div className="row">
          <input
            placeholder="Paste fileId"
            value={fileIdInput}
            onChange={(e) => setFileIdInput(e.target.value)}
          />
          <button disabled={busy || !fileIdInput.trim()} onClick={() => startDownload(fileIdInput.trim())}>
            Start Download
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>Available Files</h2>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Size</th>
              <th>Peers</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.fileId}>
                <td>{f.fileName}</td>
                <td>{formatBytes(f.totalSize)}</td>
                <td>{f.peerCount}</td>
                <td>
                  <div className="row">
                    <button disabled={busy} onClick={() => startDownload(f.fileId)}>
                      Download
                    </button>
                    {ownerTokens[f.fileId] && (
                      <button
                        className="danger-btn"
                        disabled={busy}
                        onClick={() => stopSharing(f.fileId)}
                      >
                        Stop Sharing
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {files.length === 0 && (
              <tr>
                <td colSpan={4}>No files available on tracker yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>My Download Sessions</h2>
        {Object.values(downloads).length === 0 && <p>No local downloads started yet.</p>}
        {Object.values(downloads).map((d) => (
          <article key={d.fileId} className="download-card">
            <div className="row top">
              <strong>{d.fileName}</strong>
              <span>{d.progressPercent}%</span>
            </div>
            <div className="bar">
              <span style={{ width: `${d.progressPercent}%` }} />
            </div>
            <div className="meta">
              <span>
                Pieces {d.completedPieces}/{d.totalPieces}
              </span>
              <span>Peers {d.connectedPeers}</span>
              <span>{d.assembledFile ? "Assembled" : "Assembling pending"}</span>
            </div>
            <div className="row">
              <code>{d.outputPath}</code>
              {d.assembledFile && (
                <button disabled={busy} onClick={() => downloadToDevice(d.fileId)}>
                  Save To Device
                </button>
              )}
              {d.isComplete && !d.assembledFile && (
                <button disabled={busy} onClick={() => manualAssemble(d.fileId)}>
                  Assemble
                </button>
              )}
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
