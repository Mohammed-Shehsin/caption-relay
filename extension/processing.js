let worker, sequence = 0;
const jobs = new Map();
export let server = "";
let access = "";
export function configure(origin, token) { server = origin; access = token; }
function device(data, signal) {
  signal.throwIfAborted();
  if (!worker) {
    worker = new Worker(new URL("model-worker.js",import.meta.url),{type:"module"});
    worker.onmessage = ({data}) => {
      if (data.status) { window.dispatchEvent(new CustomEvent("modelprogress",{detail:data.status})); return; }
      jobs.get(data.id)?.(data.error ? Error(data.error) : null,data.result);
    };
    worker.onerror = () => {
      for (const finish of jobs.values()) finish(Error("Browser runtime failed. Install the packaged extension ZIP."));
      worker.terminate(); worker = null;
    };
  }
  return new Promise((resolve,reject) => {
    const id = ++sequence;
    const finish = (error,value) => {
      jobs.delete(id); signal.removeEventListener("abort",cancel);
      if (error) reject(error); else resolve(value);
    };
    const cancel = () => finish(signal.reason);
    jobs.set(id,finish); signal.addEventListener("abort",cancel,{once:true});
    worker.postMessage({...data,id},data.pcm ? [data.pcm] : []);
  });
}
function remote(path, signal, pcm) {
  const headers = {"X-Caption-Relay":"1"};
  if (access) headers.Authorization = "Bearer " + access;
  if (pcm) headers["Content-Type"]="application/octet-stream";
  return fetch(server+"/v1/"+path,{method:pcm?"POST":"GET",headers,body:pcm,signal,redirect:"error",credentials:"omit",cache:"no-store"});
}
export async function prepare(target,signal) {
  if (!server) return device({prepare:true,target},signal);
  const r = await remote("health",AbortSignal.any([signal,AbortSignal.timeout(10000)]));
  if (!r.ok || (await r.json()).service !== "caption-relay") throw Error("Check your server address and access code.");
}
export async function sendPhrase(pcm,target,signal,source = "") {
  if (server) return remote("caption?target="+encodeURIComponent(target) + "&source=" + encodeURIComponent(source),signal,pcm);
  return Response.json(await device({pcm,target,source},signal));
}

export async function translateCue(text, source, target, signal) {
  if (source === target || !text) return text;
  const result = await device({text, source, target}, signal);
  return result.text;
}
