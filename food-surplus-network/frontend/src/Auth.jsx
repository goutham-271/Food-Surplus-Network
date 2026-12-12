import { useState } from "react";
import { api } from "./api.js";

export default function Auth({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ name: "", email: "", password: "", role: "donor" });
  const [msg, setMsg] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setMsg(null);
    try {
      if (mode === "register") {
        const r = await api("/auth/register", { method: "POST", body: form });
        setMsg({ ok: true, text: r.message });
        setMode("login");
      } else {
        localStorage.removeItem("token");
        onLogin(await api("/auth/login", { method: "POST", body: { email: form.email, password: form.password } }));
      }
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    }
  }

  return (
    <section className="card narrow">
      <div className="tabs">
        <button type="button" aria-pressed={mode === "login"} onClick={() => setMode("login")}>Log in</button>
        <button type="button" aria-pressed={mode === "register"} onClick={() => setMode("register")}>Register</button>
      </div>
      <form onSubmit={submit}>
        {mode === "register" && (
          <label>Name or organisation<input value={form.name} onChange={set("name")} required /></label>
        )}
        <label>Email<input type="email" value={form.email} onChange={set("email")} required /></label>
        <label>Password<input type="password" minLength={6} maxLength={64} value={form.password} onChange={set("password")} required /></label>
        {mode === "register" && (
          <label>I am a
            <select value={form.role} onChange={set("role")}>
              <option value="donor">Donor (hotel, caterer, hostel)</option>
              <option value="ngo">NGO or community kitchen</option>
            </select>
          </label>
        )}
        {msg && <p className={msg.ok ? "msg" : "msg err"} role="alert">{msg.text}</p>}
        <button className="primary" type="submit">{mode === "login" ? "Log in" : "Create account"}</button>
      </form>
      {mode === "register" && <p className="hint">New accounts can log in after an admin approves them.</p>}
    </section>
  );
}
