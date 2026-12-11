// Devices sheet — the server-backed linked-devices list (server 1.5.0).
// This replaces the old local-only sheet: the list comes from
// GET /devices, and Unlink calls DELETE /devices/:id, which drops the
// device's prekeys and pending envelopes and stops it receiving at
// once. Unlinking THIS browser also clears its local device record,
// so the home page sets it up as a fresh device again.
"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Smartphone, Trash2 } from "lucide-react";
import {
  ApiError,
  approveDevice,
  deleteDevice,
  formatLastSeen,
  listDevices,
  type DeviceEntry,
  type Session,
} from "@/lib/tabut";
import { GhostButton, Modal, PrimaryButton, Spinner } from "@/components/ui";

export function DevicesSheet({
  open,
  onClose,
  session,
  myDeviceId,
  onUnlinkedMyDevice,
}: {
  open: boolean;
  onClose: () => void;
  session: Session;
  myDeviceId: string | null;
  onUnlinkedMyDevice: () => void;
}) {
  const [devices, setDevices] = useState<DeviceEntry[] | null>(null);
  const [error, setError] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setError("");
    try {
      setDevices(await listDevices(session.token));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not load devices.");
      setDevices([]);
    }
  };

  useEffect(() => {
    if (open) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, session.token]);

  async function approve(id: string) {
    setBusyId(id);
    setError("");
    try {
      await approveDevice(session.token, id);
      setDevices((prev) => (prev ?? []).map((d) => (d.device_id === id ? { ...d, approved: true } : d)));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not approve this device.");
    } finally {
      setBusyId(null);
    }
  }

  async function unlink(id: string) {
    setBusyId(id);
    setError("");
    try {
      await deleteDevice(session.token, id);
      const mine = id === myDeviceId;
      setDevices((prev) => (prev ?? []).filter((d) => d.device_id !== id));
      setConfirmId(null);
      if (mine) onUnlinkedMyDevice();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not unlink this device.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Linked devices">
      {devices === null ? (
        <div className="flex justify-center py-6">
          <Spinner label="Loading devices…" />
        </div>
      ) : (
        <>
          {devices.length === 0 ? (
            <p className="text-body leading-relaxed text-muted">
              No devices linked. This browser is the only one — if it disappears from this list,
              it was unlinked from your phone.
            </p>
          ) : (
            devices.map((d) => (
              <div key={d.device_id} className="mb-2.5 flex items-center gap-3 rounded-[16px] bg-card p-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brandcontainer text-brandsoft">
                  <Smartphone size={22} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-row font-semibold">
                    {d.name ?? "Tabut Web"}
                    {d.device_id === myDeviceId ? " · This browser" : ""}
                  </span>
                  <span className="block truncate text-caption text-muted">
                    {d.platform ?? "web"}
                    {d.last_seen_at ? ` · ${formatLastSeen(d.last_seen_at)}` : ""}
                  </span>
                  <span
                    className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-micro font-bold ${
                      d.approved ? "bg-success/15 text-success" : "bg-warnbg text-warntext"
                    }`}
                  >
                    {d.approved ? "Approved" : "Waiting for approval"}
                  </span>
                </span>
                {confirmId === d.device_id ? (
                  <span className="flex shrink-0 flex-col gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === d.device_id}
                      onClick={() => void unlink(d.device_id)}
                      className="rounded-full bg-danger px-3 py-1.5 text-micro font-bold text-white disabled:opacity-50"
                    >
                      {busyId === d.device_id ? "Unlinking…" : "Confirm unlink"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmId(null)}
                      className="rounded-full bg-surface px-3 py-1.5 text-micro font-bold text-muted"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1.5">
                    {!d.approved && d.device_id !== myDeviceId && (
                      <button
                        type="button"
                        disabled={busyId === d.device_id}
                        onClick={() => void approve(d.device_id)}
                        className="rounded-full bg-brand px-3 py-1.5 text-micro font-bold text-white disabled:opacity-50"
                      >
                        {busyId === d.device_id ? "Approving…" : "Approve"}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Unlink ${d.name ?? d.device_id}`}
                      onClick={() => setConfirmId(d.device_id)}
                      className="rounded-full p-2 text-danger hover:bg-hover"
                    >
                      <Trash2 size={20} />
                    </button>
                  </span>
                )}
              </div>
            ))
          )}
          <p className="mt-3 text-caption leading-relaxed text-muted">
            A device only receives your messages after it is approved — by your phone, or here
            with Approve. Unlinking stops it receiving new messages at once — its stored messages
            stay on that device.
          </p>
          {error && <p className="mt-2 text-caption text-danger">{error}</p>}
          <div className="mt-4 flex gap-2.5">
            <GhostButton onClick={() => void load()} className="flex-1">
              <RefreshCw size={18} /> Refresh
            </GhostButton>
            <PrimaryButton onClick={onClose} className="flex-1">
              Done
            </PrimaryButton>
          </div>
        </>
      )}
    </Modal>
  );
}
