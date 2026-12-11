const vm = require("node:vm");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const event = () => ({addListener(fn){this.fire = fn;}});
const connect = event(), onMessage = event(), onDisconnect = event(), sent = [];
const track = {label:"Polski",language:"pl-PL",kind:"subtitles",mode:"disabled",cues:[{}],
  activeCues:[{text:"Dzień dobry"}],addEventListener(_,fn){this.update=fn;},removeEventListener(){}};
const media = {isConnected:true,paused:false,textTracks:[track]};
vm.runInNewContext(fs.readFileSync("extension/track-reader.js","utf8"),{
  chrome:{runtime:{onConnect:connect}},document:{querySelectorAll:()=>[media]},setInterval:()=>1,clearInterval(){}
});
connect.fire({name:"relay.tracks",onMessage,onDisconnect,postMessage:m=>sent.push(m)});
onMessage.fire({target:"pl",supported:["pl"]});
assert.equal(track.mode,"hidden");
assert.equal(sent[0].ready,true);
assert.equal(sent[1].source,"pl");
assert.equal(sent[1].text,"Dzień dobry");
track.activeCues=[];track.update();assert.equal(sent.at(-1).text,"");
onDisconnect.fire();assert.equal(track.mode,"disabled");
media.textTracks=[];onMessage.fire({target:"pl",supported:["pl"]});assert.equal(sent.at(-1).fallback,true);
