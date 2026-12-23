import {
  ALL_FORMATS, BlobSource, BufferTarget, EncodedAudioPacketSource, EncodedPacketSink,
  Input, Mp3OutputFormat, Mp4OutputFormat, OggOutputFormat, Output, WavOutputFormat,
} from 'mediabunny';

const hour = 3600;
const tooLong = 'La reunión supera el máximo de 3 horas.';
const unsupported = 'No se puede extraer el audio. Prueba con MP4 con audio AAC, WebM, M4A, MP3 o WAV.';

// Remux compressed packets without decoding the entire file or uploading any video frames.
export async function* audioParts(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('El archivo no contiene una pista de audio.');
    const codec = await track.getCodec();
    const Format = codec === 'aac' ? Mp4OutputFormat : codec === 'mp3' ? Mp3OutputFormat :
      ['opus', 'vorbis'].includes(codec) ? OggOutputFormat : WavOutputFormat;
    if (!new Format().getSupportedCodecs().includes(codec)) throw new Error(unsupported);
    const decoderConfig = await track.getDecoderConfig();
    const duration = await track.getDurationFromMetadata() ?? await track.computeDuration();
    if (duration > 3 * hour + 1) throw new Error(tooLong);
    let output, source, start, first, end, size;
    const finish = async () => {
      await output.finalize();
      const type = codec === 'aac' ? 'audio/mp4' : output.format.mimeType.replace('application/ogg', 'audio/ogg');
      return { buffer: output.target.buffer, type, seconds: end - first, duration };
    };
    for await (const packet of new EncodedPacketSink(track).packets()) {
      first ??= packet.timestamp;
      if (packet.timestamp - first > 3 * hour) throw new Error(tooLong);
      if (output && ((packet.timestamp - start >= 1200 && (duration - packet.timestamp > 1 || packet.timestamp - start >= 1201)) || size + packet.byteLength > 24_000_000)) {
        yield await finish();
        output = null;
      }
      if (!output) {
        start = packet.timestamp;
        size = 0;
        source = new EncodedAudioPacketSource(codec);
        output = new Output({ format: new Format(), target: new BufferTarget() });
        output.addAudioTrack(source);
        await output.start();
      }
      await source.add(packet.clone({ timestamp: packet.timestamp - start }), size ? undefined : { decoderConfig });
      size += packet.byteLength;
      end = packet.timestamp + packet.duration;
    }
    if (!output) throw new Error('El audio está vacío.');
    if (end - first > 3 * hour + 1) throw new Error(tooLong);
    yield await finish();
  } catch (error) {
    throw new Error(error.message?.startsWith('El ') || error.message === tooLong ? error.message : unsupported);
  } finally {
    input.dispose();
  }
}
