/* 오카리나 합성기의 Web Audio 그래프·파라미터 스케줄을 Node.js에서 검증한다. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

"use strict";

class MockParam{
  constructor(value=0){ this.value=value; this.events=[]; }
  add(type,...values){
    for(const value of values){
      if(typeof value==="number"&&!Number.isFinite(value)){
        throw new Error(type+"에 유효하지 않은 숫자: "+value);
      }
    }
    this.events.push([type,...values]);
    if(values.length) this.value=values[0];
  }
  setValueAtTime(...v){ this.add("set",...v); }
  linearRampToValueAtTime(...v){ this.add("linear",...v); }
  exponentialRampToValueAtTime(...v){
    if(v[0]<=0) throw new Error("지수 램프의 목표값은 0보다 커야 합니다.");
    this.add("exponential",...v);
  }
  cancelScheduledValues(...v){ this.add("cancel",...v); }
}

class MockNode{
  constructor(){ this.outputs=[]; this.disconnected=false; }
  connect(target){
    if(!target) throw new Error("AudioNode 연결 대상이 없습니다.");
    this.outputs.push(target);
    return target;
  }
  disconnect(){ this.disconnected=true; this.outputs=[]; }
}
class MockGain extends MockNode{ constructor(){ super(); this.gain=new MockParam(1); } }
class MockOscillator extends MockNode{
  constructor(){
    super();
    this.frequency=new MockParam(440);
    this.detune=new MockParam(0);
    this.type="sine";
    this.started=[];
    this.stopped=[];
    this.onended=null;
  }
  setPeriodicWave(wave){ if(!wave) throw new Error("PeriodicWave가 없습니다."); this.wave=wave; }
  start(...v){ this.started.push(v); }
  stop(...v){ this.stopped.push(v); }
}
class MockBufferSource extends MockNode{
  constructor(){ super(); this.buffer=null; this.loop=false; this.started=[]; this.stopped=[]; }
  start(...v){ if(!this.buffer) throw new Error("노이즈 버퍼가 없습니다."); this.started.push(v); }
  stop(...v){ this.stopped.push(v); }
}
class MockFilter extends MockNode{
  constructor(){
    super();
    this.type="lowpass";
    this.frequency=new MockParam(350);
    this.detune=new MockParam(0);
    this.Q=new MockParam(1);
    this.gain=new MockParam(0);
  }
}
class MockAudioBuffer{
  constructor(channels,length,sampleRate){
    this.numberOfChannels=channels;
    this.length=length;
    this.sampleRate=sampleRate;
    this.data=Array.from({length:channels},()=>new Float32Array(length));
  }
  getChannelData(channel){ return this.data[channel]; }
}
class MockAudioContext{
  constructor(){
    this.sampleRate=48000;
    this.currentTime=0.125;
    this.destination=new MockNode();
    this.created=[];
  }
  keep(type,node){ this.created.push([type,node]); return node; }
  createGain(){ return this.keep("gain",new MockGain()); }
  createDelay(){ const n=new MockNode(); n.delayTime=new MockParam(0); return this.keep("delay",n); }
  createConvolver(){ const n=new MockNode(); n.buffer=null; return this.keep("convolver",n); }
  createDynamicsCompressor(){
    const n=new MockNode();
    for(const p of ["threshold","knee","ratio","attack","release"]) n[p]=new MockParam(0);
    return this.keep("compressor",n);
  }
  createBuffer(channels,length,sampleRate){
    return this.keep("buffer",new MockAudioBuffer(channels,length,sampleRate));
  }
  createPeriodicWave(real,imag){
    if(real.length!==imag.length||real.length<2) throw new Error("PeriodicWave 배열 길이 오류");
    for(const value of [...real,...imag]){
      if(!Number.isFinite(value)) throw new Error("PeriodicWave에 유효하지 않은 값");
    }
    return this.keep("wave",{real,imag});
  }
  createBiquadFilter(){ return this.keep("filter",new MockFilter()); }
  createOscillator(){ return this.keep("oscillator",new MockOscillator()); }
  createBufferSource(){ return this.keep("bufferSource",new MockBufferSource()); }
  resume(){ return Promise.resolve(); }
}

const htmlPath=path.resolve(process.argv[2]||"오카리나_운지_모션_프로토타입(Fable5).html");
const notesPath=path.join(path.dirname(htmlPath),"notes(Fable5).json");
const html=fs.readFileSync(htmlPath,"utf8");
const start=html.indexOf("function OcarinaSynth(){");
const end=html.indexOf("var ocarinaSynth=new OcarinaSynth();");
if(start<0||end<0) throw new Error("HTML에서 OcarinaSynth 구현을 찾지 못했습니다.");

global.window={AudioContext:MockAudioContext};
const Synth=vm.runInThisContext(
  "(function(){"+html.slice(start,end)+";return OcarinaSynth;})()",
  {filename:htmlPath}
);
const notes=JSON.parse(fs.readFileSync(notesPath,"utf8"));
const synth=new Synth();

for(const note of notes) synth.play(note.midi,note.breath);

if(!synth.ctx) throw new Error("AudioContext가 생성되지 않았습니다.");
if(synth.waveCache&&Object.keys(synth.waveCache).length!==notes.length*2){
  throw new Error("음역별 pure/edge PeriodicWave 캐시 수가 맞지 않습니다.");
}
function spectrumStats(wave){
  let fundamental=0,harmonics=0,strongestHarmonic=0;
  for(let i=1;i<wave.imag.length;i++){
    const energy=wave.imag[i]**2+wave.real[i]**2;
    if(i===1) fundamental=energy;
    else{
      harmonics+=energy;
      strongestHarmonic=Math.max(strongestHarmonic,energy);
    }
  }
  return {
    fundamentalShare:fundamental/(fundamental+harmonics),
    harmonicEnergy:harmonics,
    strongestHarmonic
  };
}
const lowPure=spectrumStats(synth.waveCache["69p"]);
const highPure=spectrumStats(synth.waveCache["88p"]);
const lowEdge=spectrumStats(synth.waveCache["69e"]);
const highEdge=spectrumStats(synth.waveCache["88e"]);
if(lowPure.fundamentalShare<0.98||highPure.fundamentalShare<0.98||
   lowEdge.fundamentalShare<0.94||highEdge.fundamentalShare<0.94){
  throw new Error("오카리나 파형의 기본음 우세가 부족합니다.");
}
if(!(highEdge.harmonicEnergy>lowEdge.harmonicEnergy&&
     highPure.harmonicEnergy>lowPure.harmonicEnergy)){
  throw new Error("고음역의 제한적인 에지 배음 증가가 반영되지 않았습니다.");
}
for(const wave of Object.values(synth.waveCache)){
  const stats=spectrumStats(wave);
  if(stats.strongestHarmonic>=1||wave.imag.length>10){
    throw new Error("상위 배음이 기본음보다 강하거나 9배음을 초과했습니다.");
  }
}
if(synth.voices.length!==notes.length) throw new Error("20개 음의 voice 생성 수가 맞지 않습니다.");
if(!synth.noiseBuffer||synth.noiseBuffer.length!==Math.floor(synth.ctx.sampleRate*1.75)){
  throw new Error("호흡 노이즈 버퍼 길이가 맞지 않습니다.");
}
for(const voice of synth.voices){
  if(voice.nodes.length<24) throw new Error("voice 오디오 그래프가 불완전합니다.");
  if(!Number.isFinite(voice.level)||!Number.isFinite(voice.cutoff)||
     !Number.isFinite(voice.jetSustain)){
    throw new Error("voice 음향 파라미터에 유효하지 않은 값이 있습니다.");
  }
}
for(let i=1;i<synth.voices.length;i++){
  if(synth.voices[i].level<synth.voices[i-1].level||
     synth.voices[i].cutoff<synth.voices[i-1].cutoff||
     synth.voices[i].jetSustain<synth.voices[i-1].jetSustain){
    throw new Error("고음역으로 갈수록 입김·밝기가 증가하지 않습니다.");
  }
}
synth.stopAll();
if(synth.voices.some(voice=>!voice.released)) throw new Error("stopAll 페이드가 적용되지 않았습니다.");

const heldSynth=new Synth();
const heldVoice=heldSynth.play(72,2,true);
if(!heldVoice||heldVoice.sources.some(source=>source.stopped.length!==0)){
  throw new Error("지속음이 키를 떼기 전에 강제 종료되도록 예약됐습니다.");
}
heldSynth.noteOff();
if(!heldVoice.released||heldSynth.activeVoice!==null){
  throw new Error("키를 뗄 때 지속음 release가 적용되지 않았습니다.");
}
if(heldVoice.sources.some(source=>source.stopped.length===0)){
  throw new Error("키를 뗀 뒤 지속음 source 종료가 예약되지 않았습니다.");
}

const ownerSynth=new Synth();
const voiceA=ownerSynth.play(72,2,true);
const voiceB=ownerSynth.play(74,2,true);
ownerSynth.noteOff(voiceA);
if(ownerSynth.activeVoice!==voiceB){
  throw new Error("이전 입력의 noteOff가 새 보이스를 종료했습니다.");
}
ownerSynth.noteOff(voiceB);
if(ownerSynth.activeVoice!==null) throw new Error("입력 소유 보이스가 종료되지 않았습니다.");

const counts={};
for(const [type] of synth.ctx.created) counts[type]=(counts[type]||0)+1;
console.log("오카리나 합성 검증 PASS");
console.log("음표:",notes.length,"· PeriodicWave:",Object.keys(synth.waveCache).length);
console.log("기본음 에너지 비율:",
  "pure",percent(lowPure.fundamentalShare)+"/"+percent(highPure.fundamentalShare),
  "· edge",percent(lowEdge.fundamentalShare)+"/"+percent(highEdge.fundamentalShare));
console.log("오디오 노드:",counts);

function percent(value){ return (value*100).toFixed(1)+"%"; }
