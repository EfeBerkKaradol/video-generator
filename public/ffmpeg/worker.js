// ffmpeg'i arka planda çalıştırır; sayfa donmaz. Mesajlar: {id, op, ...} → {id, result | error}
/* global importScripts, createFFmpegCore */
importScripts("ffmpeg-core.js");

let log = [];
const ready = createFFmpegCore({ locateFile: (f) => f }).then((core) => {
  core.setLogger(({ message }) => log.push(message));
  return core;
});

const ops = {
  write: (core, { name, data }) => core.FS.writeFile(name, new Uint8Array(data)),
  read: (core, { name }) => core.FS.readFile(name),
  async exec(core, { args }) {
    log = [];
    const ret = await core.exec("-hide_banner", ...args);
    return { code: Number.isInteger(ret) ? ret : core.ret, log: log.join("\n") };
  },
};

let queue = Promise.resolve();
onmessage = ({ data: msg }) => {
  queue = queue.then(async () => {
    try {
      postMessage({ id: msg.id, result: await ops[msg.op](await ready, msg) });
    } catch (e) {
      postMessage({ id: msg.id, error: String((e && e.message) || e) });
    }
  });
};
