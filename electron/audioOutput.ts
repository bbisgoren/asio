/**
 * Sends a page's audio to the output device with the given name ('' = system default).
 * Device ids differ per origin, so the name is what the app, YouTube and Spotify pages share.
 * Must stay self-contained: it is also injected into those pages as source text.
 */
export function routeAudioOutput(label: string): void {
  type Sinkable = HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> };
  const page = window as unknown as {
    __asioOutput?: { label: string; elements: Set<Sinkable>; apply: (element: Sinkable) => Promise<void> };
  };
  if (!page.__asioOutput) {
    const state = {
      label: '',
      elements: new Set<Sinkable>(),
      apply: async (element: Sinkable) => {
        if (!element.setSinkId) return;
        const devices = state.label ? await navigator.mediaDevices.enumerateDevices() : [];
        const device = devices.find((d) => d.kind === 'audiooutput' && d.label === state.label);
        // A missing (unplugged) device falls back to the system default.
        await element.setSinkId(device ? device.deviceId : '').catch(() => {});
      }
    };
    page.__asioOutput = state;
    // Players may never attach their element to the document, so catch elements as they start.
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: Sinkable) {
      state.elements.add(this);
      if (state.label) void state.apply(this);
      return play.call(this);
    };
  }
  const state = page.__asioOutput;
  state.label = label;
  document.querySelectorAll<Sinkable>('audio, video').forEach((element) => state.elements.add(element));
  state.elements.forEach((element) => void state.apply(element));
}

export function audioOutputScript(label: string): string {
  return `(${routeAudioOutput.toString()})(${JSON.stringify(label)})`;
}
