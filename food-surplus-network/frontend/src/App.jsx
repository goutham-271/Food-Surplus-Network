import { useCallback, useEffect, useState } from "react";
import { io } from "socket.io-client";
import { api, SOCKET_URL } from "./api.js";
import Auth from "./Auth.jsx";
import Donor from "./Donor.jsx";
import Ngo from "./Ngo.jsx";
import Admin from "./Admin.jsx";

const stored = () => {
  try { return JSON.parse(localStorage.getItem("user")); } catch { return null; }
};

export default function App() {
  const [user, setUser] = useState(stored);
  const [meals, setMeals] = useState(0);
  const [live, setLive] = useState(0); // increases whenever the server reports a change

  const loadStats = useCallback(
    () => api("/stats").then((d) => setMeals(d.mealsSaved)).catch(() => {}),
    []
  );

  useEffect(() => {
    if (!user) return;
    loadStats();
    const socket = io(SOCKET_URL);
    socket.on("listings:changed", () => { setLive((n) => n + 1); loadStats(); });
    return () => socket.disconnect();
  }, [user, loadStats]);

  function onLogin(d) {
    localStorage.setItem("token", d.token);
    const u = { name: d.name, role: d.role };
    localStorage.setItem("user", JSON.stringify(u));
    setUser(u);
  }

  function logout() {
    localStorage.clear();
    setUser(null);
  }

  return (
    <main className="page">
      <header className="top">
        <h1>Food Surplus Network</h1>
        {user && (
          <div className="who">
            <span className="meals"><b>{meals}</b> servings saved</span>
            <span>{user.name} ({user.role})</span>
            <button className="ghost" onClick={logout}>Log out</button>
          </div>
        )}
      </header>

      {!user && <Auth onLogin={onLogin} />}
      {user?.role === "donor" && <Donor live={live} />}
      {user?.role === "ngo" && <Ngo live={live} />}
      {user?.role === "admin" && <Admin />}
    </main>
  );
}
