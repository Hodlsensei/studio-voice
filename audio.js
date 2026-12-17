(() => {
  const md = navigator.mediaDevices;
  const original = md.getUserMedia.bind(md);
  const chains = new Set();
  let enabled = true;

  // [type, frequency, gain in dB, Q]
  const EQ = [
    ["highpass", 80, 0, 0.7],   // remove rumble
    ["lowshelf", 180, 5, 0.7],  // warmth
    ["peaking", 350, -4, 1],    // reduce boxiness
    ["peaking", 3500, 4, 0.9],  // clarity
    ["highshelf", 8000, 4, 0.7] // air
  ];

  function apply(c) {
    c.filters.forEach((f, i) => {
      f.gain.value = enabled ? EQ[i][2] : 0;
      if (f.type === "highpass") f.frequency.value = enabled ? EQ[i][1] : 10;
    });
    c.comp.threshold.value = enabled ? -28 : 0;
    c.comp.ratio.value = enabled ? 4 : 1;
    c.gain.gain.value = enabled ? 1.2 : 1;
    c.limiter.threshold.value = enabled ? -3 : 0;
    c.limiter.ratio.value = enabled ? 20 : 1;
  }

  async function enhance(raw) {
    const ctx = new AudioContext({ latencyHint: "interactive" });
    await Promise.race([ctx.resume(), new Promise(r => setTimeout(r, 1500))]);
    // A suspended context would send silence, so keep the normal mic instead.
    if (ctx.state !== "running") { ctx.close(); return raw; }

    const filters = EQ.map(([type, freq, , q]) =>
      new BiquadFilterNode(ctx, { type, frequency: freq, Q: q }));
    const comp = new DynamicsCompressorNode(ctx, { knee: 12, attack: 0.005, release: 0.15 });
    const gain = new GainNode(ctx);
    const limiter = new DynamicsCompressorNode(ctx, { knee: 0, attack: 0.001, release: 0.1 });
    const out = ctx.createMediaStreamDestination();
    [...filters, comp, gain, limiter, out].reduce(
      (from, to) => (from.connect(to), to),
      ctx.createMediaStreamSource(new MediaStream([raw])));

    const chain = { filters, comp, gain, limiter };
    chains.add(chain);
    apply(chain);
    ctx.onstatechange = () => { if (ctx.state === "suspended") ctx.resume(); };

    // Meet may clone the track, so release the real mic only when all copies stop.
    const live = new Set();
    const dress = track => {
      live.add(track);
      const stop = track.stop.bind(track);
      const clone = track.clone.bind(track);
      track.getSettings = () => raw.getSettings();
      track.getCapabilities = () => raw.getCapabilities();
      track.applyConstraints = c => raw.applyConstraints(c);
      Object.defineProperty(track, "label", { get: () => raw.label });
      track.clone = () => dress(clone());
      track.stop = () => {
        stop();
        live.delete(track);
        if (!live.size && chains.delete(chain)) { raw.stop(); ctx.close(); }
      };
      return track;
    };
    const processed = dress(out.stream.getAudioTracks()[0]);
    raw.addEventListener("ended", () => [...live].forEach(t => {
      t.stop();
      t.dispatchEvent(new Event("ended"));
    }));
    return processed;
  }

  md.getUserMedia = async constraints => {
    const stream = await original(constraints);
    const [mic] = stream.getAudioTracks();
    if (!mic) return stream;
    try {
      return new MediaStream([await enhance(mic), ...stream.getVideoTracks()]);
    } catch (err) {
      console.warn("Studio Voice: using normal mic", err);
      return stream;
    }
  };

  window.addEventListener("message", e => {
    if (e.source !== window || e.data?.type !== "studio-voice") return;
    enabled = e.data.enabled;
    chains.forEach(apply);
  });
  window.postMessage({ type: "studio-voice-ready" }, location.origin);
})();