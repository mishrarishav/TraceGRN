let context: AudioContext | undefined;

// Unlock audio on the input gesture, before awaiting the server response.
export function prepareScanSound() {
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch {
    // Visual confirmation still works on devices without Web Audio.
  }
}

export function playScanSound(success: boolean) {
  const audio = context;
  if (!audio || audio.state !== "running") return false;
  try {
    const tones = success ? [1046] : [330, 220];
    const start = audio.currentTime;
    tones.forEach((frequency, index) => {
      const at = start + index * 0.17;
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = success ? "sine" : "triangle";
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.24, at + 0.008);
      gain.gain.setValueAtTime(0.24, at + 0.085);
      gain.gain.linearRampToValueAtTime(0, at + 0.125);
      oscillator.connect(gain).connect(audio.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.13);
    });
    return true;
  } catch {
    return false;
  }
}
