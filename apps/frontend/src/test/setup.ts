import "@testing-library/jest-dom/vitest";
import { vi } from "vitest";

// Deterministic env for modules that read import.meta.env (lib/api.ts, lib/chains.ts).
vi.stubEnv("VITE_BACKEND_URL", "http://localhost:8000");
vi.stubEnv("VITE_CHAIN_ID", "1");
