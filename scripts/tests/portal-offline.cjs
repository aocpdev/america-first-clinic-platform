// Block outgoing JS connections, including integrations, even if a test imports a real provider.
const net = require("node:net");
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const options = net._normalizeArgs(args)[0];
  if (options.host !== "127.0.0.1" || Number(options.port) !== 55439) {
    throw new Error("PORTAL_FIXTURE_NETWORK_BLOCKED");
  }
  return connect.apply(this, args);
};
globalThis.fetch = async () => { throw new Error("PORTAL_FIXTURE_FETCH_BLOCKED"); };
