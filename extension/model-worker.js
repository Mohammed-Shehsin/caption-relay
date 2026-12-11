import {env, pipeline, LogitsProcessorList} from "./vendor/transformers.min.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.wasmPaths = new URL("./vendor/", import.meta.url).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;
const models = new Map();
const targetList = fetch(new URL("languages.json", import.meta.url)).then(r => r.json());
async function model(task) {
  const speech = task === "automatic-speech-recognition";
  const name = speech ? "Xenova/whisper-tiny" : "Xenova/m2m100_418M";
  const revision = speech ? "5332fcc35e32a33b86612b9a57a89be7906102b1" : "9c374f0b7aca709787cea97b047bfbbd1559d177";
  if (!models.has(task)) models.set(task, pipeline(task, name, {revision, device:"wasm", dtype:"q8",
    progress_callback(event) {
      if (event.status === "initiate") postMessage({status:"Preparing " + name.split("/")[1] + " · " + event.file});
    }
  }));
  try { return await models.get(task); } catch (error) { models.delete(task); throw error; }
}

let tail = Promise.resolve();
onmessage = ({data}) => {
  tail = tail.then(async () => {
    try {
      const targets = await targetList;
      if (typeof data.text === "string") {
        const translate = await model("translation");
        const [result] = await translate(data.text, {src_lang:data.source, tgt_lang:data.target, num_beams:1, max_new_tokens:128});
        postMessage({id:data.id, result:{text:result.translation_text}});
        return;
      }
      const speech = await model("automatic-speech-recognition");
      if (data.prepare) {
        if (data.target !== "en") await model("translation");
        postMessage({id:data.id, result:{}});
        return;
      }
      const audio = Float32Array.from(new Int16Array(data.pcm), n => n / 32768);
      const features = await speech.processor(audio);
      const cfg = speech.model.generation_config;
      const languages = Object.entries(cfg.lang_to_id);
      let source, bridge;
      const processors = new LogitsProcessorList();
      processors.push((ids, scores) => {
        const step = ids[0].length;
        if (step > 3) return scores;
        let token;
        if (step === 1) {
          const [label, best] = languages.find(([label]) => label === '<|' + data.source + '|>') || languages.reduce((a,b) => scores.data[a[1]] >= scores.data[b[1]] ? a : b);
          source = label.slice(2,-2);
          source = ({jw:"jv",nn:"no"})[source] || source;
          bridge = data.target !== source && (data.target === "en" || !targets.includes(source));
          token = best;
        } else if (step === 2) token = cfg.task_to_id[bridge ? "translate" : "transcribe"];
        else token = cfg.no_timestamps_token_id;
        scores.data.fill(-Infinity);
        scores.data[token] = 0;
        return scores;
      });
      const ids = await speech.model.generate({inputs:features.input_features, decoder_input_ids:[cfg.decoder_start_token_id],
        logits_processor:processors, num_beams:1, max_new_tokens:72});
      let text = speech.tokenizer.batch_decode(ids,{skip_special_tokens:true})[0].trim();
      if (text && data.target !== source && data.target !== "en") {
        const translate = await model("translation");
        const [result] = await translate(text,{src_lang:bridge ? "en" : source,tgt_lang:data.target,num_beams:1,max_new_tokens:96});
        text = result.translation_text;
      }
      postMessage({id:data.id,result:{source,text,target:data.target}});
    } catch (error) { postMessage({id:data.id,error:error.message}); }
  });
};
