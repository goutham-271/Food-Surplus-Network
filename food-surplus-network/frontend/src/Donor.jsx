import { useCallback, useEffect, useState } from "react";
import { api, fmt } from "./api.js";

const pad = (n) => String(n).padStart(2, "0");
const local = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const blank = () => ({
  title: "", servings: "", pickupAddress: "",
  preparedAt: local(new Date()), expiresAt: local(new Date(Date.now() + 3 * 3600e3)),
  lat: "", lng: "", // filled in automatically from the pickup address
});

export default function Donor({ live }) {
  const [form, setForm] = useState(blank);
  const [items, setItems] = useState([]);
  const [codes, setCodes] = useState({});
  const [msg, setMsg] = useState(null);
  const [geo, setGeo] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const load = useCallback(() => api("/listings/mine").then(setItems).catch((e) => setMsg({ ok: false, text: e.message })), []);
  useEffect(() => { load(); }, [load, live]);

  // Look up latitude and longitude about 1 second after the donor stops typing the address
  useEffect(() => {
    const text = form.pickupAddress.trim();
    if (text.length < 6) {
      setGeo(null);
      setForm((f) => ({ ...f, lat: "", lng: "" }));
      return;
    }
    setGeo({ ok: null, text: "Finding location..." });
    let stale = false;
    const timer = setTimeout(() => {
      api(`/geocode?q=${encodeURIComponent(text)}`)
        .then((p) => {
          if (stale) return;
          setForm((f) => ({ ...f, lat: p.lat.toFixed(5), lng: p.lng.toFixed(5) }));
          setGeo({ ok: true, text: "Location found from the address." });
        })
        .catch((e) => {
          if (stale) return;
          setForm((f) => ({ ...f, lat: "", lng: "" }));
          setGeo({ ok: false, text: e.message });
        });
    }, 1000);
    return () => { stale = true; clearTimeout(timer); };
  }, [form.pickupAddress]);

  async function post(e) {
    e.preventDefault();
    setMsg(null);
    try {
      await api("/listings", {
        method: "POST",
        body: {
          title: form.title, servings: Number(form.servings), pickupAddress: form.pickupAddress,
          preparedAt: new Date(form.preparedAt).toISOString(), expiresAt: new Date(form.expiresAt).toISOString(),
        },
      });
      setForm(blank());
      setMsg({ ok: true, text: "Posted. NGOs within range can see it now." });
      load();
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  async function collect(id) {
    setMsg(null);
    try {
      await api(`/listings/${id}/collect`, { method: "PATCH", body: { code: codes[id] || "" } });
      setMsg({ ok: true, text: "Pickup confirmed. Thank you!" });
      load();
    } catch (err) { setMsg({ ok: false, text: err.message }); }
  }

  return (
    <>
      <section className="card">
        <h2>Post surplus food</h2>
        <form onSubmit={post} className="grid">
          <label>Food<input value={form.title} onChange={set("title")} required /></label>
          <label>Servings<input type="number" min="1" value={form.servings} onChange={set("servings")} required /></label>
          <label className="wide">Pickup address<input value={form.pickupAddress} onChange={set("pickupAddress")} required /></label>
          {geo && <p className={geo.ok === false ? "msg err wide" : "hint wide"}>{geo.text}</p>}
          <label>Prepared at<input type="datetime-local" value={form.preparedAt} onChange={set("preparedAt")} required /></label>
          <label>Best before<input type="datetime-local" value={form.expiresAt} onChange={set("expiresAt")} required /></label>
          <label>Latitude<input value={form.lat} readOnly placeholder="Filled from address" /></label>
          <label>Longitude<input value={form.lng} readOnly placeholder="Filled from address" /></label>
          <div className="wide row">
            <button className="primary" type="submit">Post food</button>
          </div>
        </form>
        {msg && <p className={msg.ok ? "msg" : "msg err"} role="alert">{msg.text}</p>}
      </section>

      <section className="card">
        <h2>My posts</h2>
        {!items.length && <p className="hint">Nothing posted yet. Use the form above to share your first surplus meal.</p>}
        {items.map((l) => (
          <div className="item" key={l._id}>
            <p>
              <b>{l.title}</b>, {l.servings} servings <span className={`tag ${l.status}`}>{l.status}</span>
              <br /><small>{l.pickupAddress}. Best before {fmt(l.expiresAt)}</small>
            </p>
            {l.status === "claimed" && (
              <div className="row">
                <input className="code" inputMode="numeric" maxLength={4} placeholder="NGO pickup code"
                  aria-label="NGO pickup code" value={codes[l._id] || ""}
                  onChange={(e) => setCodes({ ...codes, [l._id]: e.target.value })} />
                <button className="primary" onClick={() => collect(l._id)}>Confirm pickup</button>
              </div>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
