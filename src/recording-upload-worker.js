import { audioParts } from './recording-media.js';

// Only prepare another part after Storage acknowledges the previous upload.
let parts;
self.onmessage = async ({ data }) => {
  try {
    if (data.file) parts = audioParts(data.file);
    const { value, done } = await parts.next();
    if (done) self.postMessage({ done });
    else self.postMessage(value, [value.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
