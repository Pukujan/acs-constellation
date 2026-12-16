let tracker;
self.onmessage = async ({ data }) => {
  try {
    if (data.init) {
      // MediaPipe loads its WASM shim through importScripts, which needs a classic worker.
      const { GestureRecognizer } = await import(
        /* @vite-ignore */ data.vision
      );
      tracker = await GestureRecognizer.createFromOptions(
        { wasmLoaderPath: data.loader, wasmBinaryPath: data.wasm },
        {
          baseOptions: { modelAssetPath: data.model },
          runningMode: "VIDEO",
          numHands: 2,
        },
      );
      self.postMessage({ ready: true });
    } else {
      const result = tracker.recognizeForVideo(data.image, data.now);
      self.postMessage({
        points: result.landmarks,
        gestures: result.gestures,
        sides: result.handedness,
        time: data.now,
      });
    }
  } catch (error) {
    self.postMessage({ error: String(error) });
  } finally {
    data.image?.close();
  }
};
