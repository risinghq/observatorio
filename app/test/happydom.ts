import { GlobalRegistrator } from "@happy-dom/global-registrator";

const timers = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate,
  clearImmediate: globalThis.clearImmediate,
};
GlobalRegistrator.register();
Object.assign(globalThis, timers);
