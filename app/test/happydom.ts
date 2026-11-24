import { GlobalRegistrator } from "@happy-dom/global-registrator";

// happy-dom replaces these globals with browser versions. The tests also run
// the API in this process: Miniflare disposal needs the runtime's timers, and
// a browser Response hides Set-Cookie, which the session tests read.
const runtime = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate,
  clearImmediate: globalThis.clearImmediate,
  fetch: globalThis.fetch,
  Request: globalThis.Request,
  Response: globalThis.Response,
  Headers: globalThis.Headers,
};
GlobalRegistrator.register();
Object.assign(globalThis, runtime);
