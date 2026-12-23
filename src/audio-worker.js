import { Mp3Encoder } from '@breezystack/lamejs';

// 10 min at 32 kb/s = ~3.2 MB after base64, below Vercel's 4.5 MB request limit.
self.onmessage = ({ data: pcm }) => {
  const encoder = new Mp3Encoder(1, 16000, 32);
  const blocks = [];
  const samples = new Int16Array(1152);
  let progress = 0;
  for (let offset = 0; offset < pcm.length; offset += samples.length) {
    const length = Math.min(samples.length, pcm.length - offset);
    for (let i = 0; i < length; i++) {
      const sample = Math.max(-1, Math.min(1, pcm[offset + i]));
      samples[i] = sample * (sample < 0 ? 32768 : 32767);
    }
    blocks.push(encoder.encodeBuffer(samples.subarray(0, length)));
    const step = Math.floor(29 * (offset + length) / pcm.length);
    if (step > progress) {
      progress = step;
      self.postMessage(progress);
    }
  }
  blocks.push(encoder.flush());
  const encoded = new FileReaderSync().readAsDataURL(new Blob(blocks, { type: 'audio/mpeg' }));
  self.postMessage(encoded.split(',')[1]);
};
