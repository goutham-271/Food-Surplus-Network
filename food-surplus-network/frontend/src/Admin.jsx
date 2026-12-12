import { useCallback, useEffect, useState } from "react";
import { api } from "./api.js";

export default function Admin() {
  const [pending, setPending] = useState([]);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => api("/admin/pending").then(setPending).catch((e) => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => { load(); }, [load]);

  async function approve(id) {
    try {
      await api(`/admin/users/${id}/verify`, { method: "PATCH" });
      setMsg({ ok: true, text: "Account approved. That user can now log in." });
      load();
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  }

  return (
    <section className="card">
      <h2>Accounts waiting for approval</h2>
      {msg && <p className={msg.ok ? "msg" : "msg err"} role="alert">{msg.text}</p>}
      {!pending.length && <p className="hint">No one is waiting. New donors and NGOs appear here after they register.</p>}
      {pending.map((u) => (
        <div className="item" key={u._id}>
          <p><b>{u.name}</b>, {u.role}<br /><small>{u.email}</small></p>
          <button className="primary" onClick={() => approve(u._id)}>Approve</button>
        </div>
      ))}
    </section>
  );
}
