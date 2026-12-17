// Model assets are fetched; input text is decoded entirely in this worker.
import { env, pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;
const modelName = 'Xenova/opus-mt-ko-en';
const revision = 'd9fa1ac6008242100fecb4fff9b0a5917a1be81f';
self.onmessage = async ({data}) => {
  if (!Array.isArray(data) || !data.length || data.length > 200 ||
      data.some(t => typeof t !== 'string' || !t) ||
      data.reduce((n,t) => n+t.length,0) > 400) {
    self.postMessage({kind:'error'}); return;
  }
  try {
    self.postMessage({kind:'progress',phase:'load'});
    const translator = await pipeline('translation',modelName,{revision,device:'wasm',dtype:'q8'});
    self.postMessage({kind:'progress',phase:'translate'});
    const output = [];
    for (const text of data) {
      const result = await translator(text,{max_new_tokens:100,num_beams:2});
      output.push(result[0]?.translation_text || '');
    }
    self.postMessage({kind:'result',text:output});
  } catch (_) {
    self.postMessage({kind:'error'});
  }
};
