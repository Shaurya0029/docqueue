import { useEffect, useState } from "react";
import { API_URL } from "../lib/config";

/**
 * Shown only when the API reports DEMO_MODE: tells visitors this is a public
 * demo with sample data and gives them the logins to try every portal.
 */
export function DemoBanner() {
  const [demo, setDemo] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((r) => r.json())
      .then((d: { demo?: boolean }) => setDemo(Boolean(d.demo)))
      .catch(() => setDemo(false));
  }, []);

  if (!demo) return null;

  return (
    <div role="note" className="relative z-50 bg-amber-100 text-amber-950 text-[13px] leading-snug border-b border-amber-300">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
        <p>
          <strong>Live demo</strong> with sample data. No real SMS is sent and payments are simulated (no money moves).
        </p>
        <button type="button" onClick={() => setOpen((o) => !o)} className="font-semibold underline underline-offset-2">
          {open ? "Hide demo logins" : "Show demo logins"}
        </button>
      </div>
      {open && (
        <ul className="mx-auto grid max-w-6xl gap-1 px-4 pb-2 sm:grid-cols-2">
          <li><strong>Patient:</strong> 9800000004 or 9800000007, OTP <code>123456</code></li>
          <li><strong>Doctor:</strong> 9800000002 / <code>password123</code> (also 9800000005, 9800000006)</li>
          <li><strong>Front desk (associate):</strong> 9800000003 / <code>password123</code></li>
          <li><strong>Clinic admin:</strong> 9800000001 / <code>password123</code></li>
        </ul>
      )}
    </div>
  );
}
