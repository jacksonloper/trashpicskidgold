/*
 * Gemini's speech comes back as bare samples: 16-bit little-endian mono PCM.
 * Nothing outside the app can play that, so a take that is downloaded gets
 * the 44-byte header that makes it a WAV file.
 */

/**
 * @param {{ pcm: ArrayBuffer, sampleRate: number }} reading
 * @returns {Blob} a mono 16-bit WAV file
 */
export function wavBlob({ pcm, sampleRate }) {
  const size = pcm.byteLength - (pcm.byteLength % 2);
  const header = new DataView(new ArrayBuffer(44));
  const tag = (at, word) =>
    [...word].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  header.setUint32(4, 36 + size, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  header.setUint32(16, 16, true); // the fmt chunk's own length
  header.setUint16(20, 1, true); // PCM
  header.setUint16(22, 1, true); // mono
  header.setUint32(24, sampleRate, true);
  header.setUint32(28, sampleRate * 2, true); // bytes a second
  header.setUint16(32, 2, true); // bytes a sample
  header.setUint16(34, 16, true); // bits a sample
  tag(36, "data");
  header.setUint32(40, size, true);
  return new Blob([header, new Uint8Array(pcm, 0, size)], {
    type: "audio/wav",
  });
}
