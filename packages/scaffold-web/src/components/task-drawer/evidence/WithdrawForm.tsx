import { useState } from "react";

interface Props {
  onWithdraw: (reason: string) => Promise<void>;
  onCancel: () => void;
}

/** Asks why a record no longer holds, then withdraws it; the server's refusal shows here. */
export function WithdrawForm({ onWithdraw, onCancel }: Props) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="evidence-withdraw"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await onWithdraw(reason.trim());
        } catch (err: any) {
          setError(err.hint ? `${err.message} ${err.hint}` : String(err.message ?? err));
          setBusy(false);
        }
      }}
    >
      <input
        autoFocus
        value={reason}
        maxLength={1000}
        placeholder="Why it no longer holds, e.g. screenshots of the wrong branch"
        aria-label="Reason for withdrawing"
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onCancel();
        }}
      />
      <button type="button" className="btn small" onClick={onCancel}>
        Cancel
      </button>
      <button className="btn small primary danger" disabled={busy || !reason.trim()}>
        Withdraw
      </button>
      {error && <div className="banner error">{error}</div>}
    </form>
  );
}
