// KeyShiftWorklet.ts — the pitch shifter of the Key slider (keyShift.ts), as
// an AudioWorklet module: Signalsmith Stretch, compiled to WebAssembly. Loaded
// in an audio worklet the package registers its processor, "signalsmith-stretch",
// by itself. A file of ours (Vite's ?worker&url) rather than the package's own
// way, which builds the module from its source text at run time: that text is
// minified by then, and this goes through the build like every other worker.

import 'signalsmith-stretch';
