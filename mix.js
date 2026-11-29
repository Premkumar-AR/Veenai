"use strict";

const AudioLibrary = (() => {
  const {rate, beat, score} = RECORDINGS;
  const lineLength = 8 * beat;
  const nameGap = Math.round(rate * 0.23);
  const decode = (encoded) => {
    const raw = atob(encoded);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Int16Array(bytes.buffer);
  };
  const voices = RECORDINGS.voice.map(decode);
  const names = RECORDINGS.cue.map(decode);
  const plucks = Object.fromEntries(Object.entries(RECORDINGS.pluck).map(([key, value]) => [key, decode(value)]));
  const clicks = RECORDINGS.ticks.map(decode);
  const guide = new Float32Array(lineLength);
  const answer = new Float32Array(lineLength);
  function add(dst, src, at, gain) {
    const length = Math.min(src.length, dst.length - at);
    for (let i = 0; i < length; i++) dst[at + i] += src[i] * gain;
  }
  for (let n = 0; n < 8; n++) {
    const accented = [0, 4, 6].includes(n);
    const tap = clicks[Number(accented)];
    add(guide, tap, n * beat, (accented ? 0.16 : 0.125));
    add(answer, tap, n * beat, n === 0 ? 0.42 : accented ? 0.32 : 0.25);
  }
  const beds = new Map();
  function veena(line) {
    if (beds.has(line)) return beds.get(line);
    const dst = new Float32Array(lineLength);
    const tonic = 130.81278265;
    // Carry the drone's phase across the line boundaries in the printed score.
    for (let i = 0; i < lineLength; i++) {
      const phase = 2 * Math.PI * tonic * (i + (line - 1) * lineLength) / rate;
      const fade = Math.min(1, i / 48, (lineLength - 1 - i) / 120);
      dst[i] = 32768 * fade * (0.011 * Math.sin(phase) + 0.006 * Math.sin(1.5 * phase) + 0.004 * Math.sin(2 * phase));
    }
    [...score[line - 1]].forEach((note, n) => add(dst, plucks[note], n * beat, 1.65));
    beds.set(line, dst);
    return dst;
  }
  function wavHeader(samples) {
    const bytes = new ArrayBuffer(44);
    const view = new DataView(bytes);
    function label(offset, text) {
      for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
    }
    label(0,"RIFF"); view.setUint32(4, 36 + samples*2, true);
    label(8,"WAVE"); label(12,"fmt "); view.setUint32(16,16,true);
    view.setUint16(20,1,true); view.setUint16(22,1,true); view.setUint32(24,rate,true);
    view.setUint32(28,rate*2,true); view.setUint16(32,2,true); view.setUint16(34,16,true);
    label(36,"data"); view.setUint32(40,samples*2,true);
    return bytes;
  }
  function render(config) {
    const parts = [], lines = [];
    let frames = 0;
    const voiceGain = config.muted.voice ? 0 : config.levels.voice / 100 * .88;
    const stringGain = config.muted.veena ? 0 : config.levels.veena / 100 * 1.65;
    const beatGain = config.muted.beat ? 0 : config.levels.beat / 100;
    function append(samples) { parts.push(samples); frames += samples.length; }
    const reply = new Int16Array(lineLength);
    if (config.response && beatGain > 0) {
      for (let i = 0; i < lineLength; i++) reply[i] = Math.round(answer[i] * beatGain);
    }
    for (const line of config.order) {
      const start = frames / rate;
      if (config.announce) {
        const cue = names[line - 1];
        // Spoken labels have their own switch and remain clear during instrumental practice.
        append(Int16Array.from(cue, x => Math.round(x * .88)));
        append(new Int16Array(nameGap));
      }
      const demo = frames / rate;
      const mix = new Int16Array(lineLength);
      const vocal = voices[line - 1];
      const strings = stringGain ? veena(line) : null;
      for (let i = 0; i < lineLength; i++) {
        const v = vocal[i] * voiceGain + (strings ? strings[i] * stringGain : 0) + guide[i] * beatGain;
        mix[i] = Math.round(Math.max(-32767, Math.min(32767, v)));
      }
      append(mix);
      const turn = frames / rate;
      if (config.response) append(reply);
      lines.push({line, start, demo, turn, end:frames/rate});
    }
    const blob = new Blob([wavHeader(frames), ...parts], {type:"audio/wav"});
    return {blob, lines, duration:frames / rate};
  }
  return {render, rate, beatSeconds: beat / rate, score};
})();
