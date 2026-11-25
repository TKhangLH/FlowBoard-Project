import { builtinEnvironments, type Environment } from 'vitest/environments'

// jsdom supplies the DOM/XHR while native fetch uses Node's WebIDL brands.
// Keep the Node cancellation constructors; do not drop or fake request signals.
export default {
  ...builtinEnvironments.jsdom,
  name: 'pbi046-dom-node-http',
  async setup(global, options) {
    const controller = global.AbortController, signal = global.AbortSignal
    const environment = await builtinEnvironments.jsdom.setup(global, options)
    global.AbortController = controller; global.AbortSignal = signal
    return environment
  },
} satisfies Environment
