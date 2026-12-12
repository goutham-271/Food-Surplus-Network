import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the API and Socket.IO run on port 8000; the proxy avoids CORS problems.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": "http://localhost:8000",
      "/socket.io": { target: "http://localhost:8000", ws: true },
    },
  },
});
