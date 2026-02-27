import { createContext } from "./core/context.js";
import { initApp } from "./core/initApp.js";

const ctx = createContext();
if (ctx) {
  initApp(ctx);
}
