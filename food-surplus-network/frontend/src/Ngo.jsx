import { useCallback, useEffect, useRef, useState } from "react";
import L from "leaflet";
import { api, fmt } from "./api.js";

const HYDERABAD = [17.3616, 78.4747];

// Opens Google Maps with driving directions to the pickup address
// (Google reads the address text itself, which is more exact than the saved map point)
function navigate(listing) {
  const dest = encodeURIComponent(listing.pickupAddress);
  window.open(
    `https://www.google.com/maps/dir/?api=1&destination=${dest}&travelmode=driving`,
    "_blank", "noopener"
  );
}

function MapView({ center, accuracy, items, picked, onPick, onMapClick }) {
  const el = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const clickRef = useRef(onMapClick);
  clickRef.current = onMapClick;

  useEffect(() => {
    map.current = L.map(el.current).setView(center, 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap contributors", maxZoom: 19,
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    // clicking an empty spot on the map moves the NGO's location there
    map.current.on("click", (e) => clickRef.current?.([e.latlng.lat, e.latlng.lng]));
    return () => map.current.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { map.current.setView(center); }, [center]);

  useEffect(() => {
    layer.current.clearLayers();
    // circle showing how uncertain the device's reading is
    if (accuracy) {
      L.circle(center, {
        radius: accuracy, color: "#14262b", weight: 1, fillOpacity: 0.08, interactive: false,
      }).addTo(layer.current);
    }
    L.circleMarker(center, {
      radius: 8, color: "#14262b", fillColor: "#14262b", fillOpacity: 1, bubblingMouseEvents: false,
    }).bindTooltip("You are here").addTo(layer.current);
    items.forEach((i) => {
      const [lng, lat] = i.location.coordinates;
      L.circleMarker([lat, lng], {
        radius: i._id === picked ? 13 : 10, color: "#14262b", weight: 2, fillColor: "#f2a93b", fillOpacity: 1,
        bubblingMouseEvents: false, // so picking a listing doesn't also move "you are here"
      })
        .bindTooltip(`${i.title}, ${i.servings} servings`)
        .on("click", () => onPick(i._id))
        .addTo(layer.current);
    });
  }, [center, accuracy, items, picked, onPick]);

  return <div ref={el} className="map" role="region" aria-label="Map of available food" />;
}

export default function Ngo({ live }) {
  const [center, setCenter] = useState(HYDERABAD);
  const [accuracy, setAccuracy] = useState(null); // metres, only known for device readings
  const [km, setKm] = useState(10);
  const [nearby, setNearby] = useState([]);
  const [mine, setMine] = useState([]);
  const [picked, setPicked] = useState(null);
  const [msg, setMsg] = useState(null);

  const load = useCallback(async () => {
    try {
      const [n, m] = await Promise.all([
        api(`/listings/nearby?lat=${center[0]}&lng=${center[1]}&km=${km}`),
        api("/listings/mine"),
      ]);
      setNearby(n); setMine(m);
    } catch (e) { setMsg({ ok: false, text: e.message }); }
  }, [center, km]);

  useEffect(() => { load(); }, [load, live]);

  function useMyLocation() {
    if (!navigator.geolocation) {
      setMsg({ ok: false, text: "This browser cannot read your location. Click the map to place yourself." });
      return;
    }
    setMsg({ ok: true, text: "Finding your location..." });
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCenter([p.coords.latitude, p.coords.longitude]);
        setAccuracy(p.coords.accuracy);
        const m = Math.round(p.coords.accuracy);
        setMsg({
          ok: true,
          text: m > 300
            ? `Location found, but only accurate to about ${m} m. For an exact spot, click the map where you are.`
            : `Location found, accurate to about ${m} m. You can also click the map to move the dot.`,
        });
      },
      () => setMsg({ ok: false, text: "Could not read your location. Allow location access, or click the map to place yourself." }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }

  const placeOnMap = useCallback((point) => {
    setCenter(point);
    setAccuracy(null);
    setMsg({ ok: true, text: "Location set from the map." });
  }, []);

  async function claim(id) {
    setMsg(null);
    try {
      const r = await api(`/listings/${id}/claim`, { method: "PATCH" });
      setMsg({ ok: true, text: `Claimed. Show code ${r.pickupCode} to the donor at pickup.` });
      load();
    } catch (e) { setMsg({ ok: false, text: e.message }); load(); }
  }

  const onPick = useCallback((id) => setPicked(id), []);

  return (
    <>
      <section className="card">
        <h2>Food near you</h2>
        <div className="row">
          <button className="ghost" onClick={useMyLocation}>Use my location</button>
          <label className="inline">Within
            <select value={km} onChange={(e) => setKm(Number(e.target.value))}>
              {[2, 5, 10, 20].map((k) => <option key={k} value={k}>{k} km</option>)}
            </select>
          </label>
        </div>
        <p className="hint">Tip: click the map to place the dark dot exactly where you are.</p>
        <MapView center={center} accuracy={accuracy} items={nearby} picked={picked}
          onPick={onPick} onMapClick={placeOnMap} />
        {msg && <p className={msg.ok ? "msg" : "msg err"} role="alert">{msg.text}</p>}
        {!nearby.length && <p className="hint">No food is available in this range right now. New posts show up here automatically.</p>}
        {nearby.map((l) => (
          <div className={`item ${picked === l._id ? "picked" : ""}`} key={l._id}>
            <p>
              <b>{l.title}</b>, {l.servings} servings
              <br /><small>{l.pickupAddress}. Best before {fmt(l.expiresAt)}</small>
            </p>
            <div className="row">
              <button className="primary" onClick={() => claim(l._id)}>Claim food</button>
              <button className="ghost" onClick={() => navigate(l)}>Navigate</button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>My claims</h2>
        {!mine.length && <p className="hint">You have not claimed anything yet.</p>}
        {mine.map((l) => (
          <div className="item" key={l._id}>
            <p>
              <b>{l.title}</b>, {l.servings} servings <span className={`tag ${l.status}`}>{l.status}</span>
              <br /><small>{l.pickupAddress}</small>
            </p>
            {l.status === "claimed" && (
              <div className="row">
                <p className="pickup">Pickup code <b>{l.pickupCode}</b></p>
                <button className="ghost" onClick={() => navigate(l)}>Navigate</button>
              </div>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
