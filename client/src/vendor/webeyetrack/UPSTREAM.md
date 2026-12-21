# WebEyeTrack inference sources (MIT)

Exact upstream commit: https://github.com/RedForestAI/WebEyeTrack/tree/5c0a7548df1c70a6739debadd1e16ab795d1b5ee (npm webeyetrack 0.0.2 gitHead). Original LICENSE is adjacent. Original authors: Eduardo Davalos, Yike Zhang, Amanda Goodwin, Gautam Biswas; paper and full author list https://arxiv.org/abs/2508.19544.

SRW modifications: model and MediaPipe WASM paths are local and prefix-aware; CPU inference and zero-input warmup; no global clicks, no gradient training, no retention of eye or face patches, no clipped out-of-viewport guesses. Upstream geometry and BlazeGaze inference are retained, and SRW independently fits an affine transform on nine completed points. The upstream proxy/worker is replaced by a lifecycle-controlled worker that transmits only point coordinates. See public vendor provenance and model hashes. The upstream MIT repo ships weights, but the upstream training data includes non-commercial datasets; this is a research prototype, not a commercial/clinical product. No dataset images are included.

SRW eye-open adaptation: use pixel-aspect-correct landmark distance ratios and
MediaPipe eyeBlinkLeft/Right scalars with an explicitly initiated per-eye baseline
in RAM. Reject missing/closed/occluded eyes before expensive face reconstruction
and CNN inference; reset Kalman after missing data. VIDEO mode uses monotonic
frame timestamps and a real blank-frame detector preflight. No landmark geometry,
eye crops or images leave the worker. Only rounded scalar opening diagnostics
may be exported after the user's explicit recording action. The 9+4 gate remains.

CNN now uses pinned TF.js WASM (single thread, SIMD if available) and a fresh
CPU worker if startup fails. Synthetic model warmup and numeric CPU/WASM
comparison are covered by the benchmark; no human gaze accuracy claim.
Exact package integrity, WASM asset SHA-256, native dependency notices and
upstream source links are included with the build.
