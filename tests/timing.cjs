const {readFileSync} = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
let Processor;
const clip = [];
let frame = 0;
vm.runInNewContext(readFileSync("extension/pcm-worklet.js","utf8"),{
 get currentFrame(){return frame;}, sampleRate:16000, AudioWorkletProcessor:class {constructor(){this.port={postMessage:x=>clip.push(x)}}},
 registerProcessor:(_,cls)=>{Processor=cls}
});
function feed(p,n,loud) {
 for(let i=0;i<n;i++){p.process([[new Float32Array(320).fill(loud?0.12:0)]],[]);frame+=320;}
}
const p=new Processor();
feed(p,139,true);assert.equal(clip.length,0);
feed(p,1,true);assert.equal(clip.length,1);
feed(p,30,true);feed(p,12,false);assert.equal(clip.length,1);
feed(p,1,false);assert.equal(clip.length,2);
console.log("Continuous speech emitted at 2.80 s; short phrase emitted after 0.26 s of silence.");

assert.ok(Math.abs(clip[1].end - 3.4) < 0.00001);
