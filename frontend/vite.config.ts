import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the FastAPI backend runs on :8000; /api is proxied to it.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:8000", changeOrigin: true } },
  },
});
