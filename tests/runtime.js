// Offline test bridge. The extension scripts below use their real detection,
// filtering, rate limiting, message handlers and audio dispatch. Only browser
// APIs, the clock and the physical audio output are substituted here.
const mock = {config:{}};
let background=true, focused=false, connected=true, probeCallback, configListener;
let now=Date.now();
const sent=[], outbound=[], allStates=[], audioStarts=[], sessionData={}, listeners=[];
const cloneValue = value => JSON.parse(JSON.stringify(value));
const testURL = f => new URL('../PonyBell/'+f,document.baseURI).href;
const testSource = {id:'test',url:'https://pony.town/',frameId:0,tab:{id:42},documentId:'example'};
const fakeArea = data => ({
  get:async keys => cloneValue(Object.fromEntries((keys==null ? Object.keys(data) : [keys].flat()).filter(k=>k in data).map(k=>[k,data[k]]))),
  set:async values => Object.assign(data,cloneValue(values)),
  remove:async key => {delete data[key]}
});
Object.defineProperty(Document.prototype,'hidden',{get:()=>background,configurable:true});
Object.defineProperty(document,'hasFocus',{value:()=>focused,configurable:true});
Object.defineProperty(navigator,'onLine',{get:()=>connected,configurable:true});
Date.now = () => now;
// This document loads only local test data. Each script registers its handler
// through the same public API it uses in Edge.
window.importScripts = () => {};
window.chrome = {
  runtime:{
    id:'test',getURL:testURL,getContexts:async()=>[{}],
    onMessage:{addListener:cb=>{listeners.push(cb);probeCallback=cb}},
    sendMessage:async msg=>{
      const from = msg.to==='speaker' ? {id:'test',url:testURL('worker.js')} : testSource;
      if(msg.op==='state')allStates.push(cloneValue(msg.state));
      if(msg.op==='alert')sent.push(msg);
      const answer=await new Promise((resolve,reject)=>{
        for(const listener of listeners) if(listener(cloneValue(msg),from,resolve))return;
        reject(Error('No receiver for '+msg.op));
      });
      if(msg.op==='alert' && answer.ok && !answer.skipped)outbound.push(msg);
      return answer;
    }
  },
  tabs:{onUpdated:{addListener(){}},onRemoved:{addListener(){}},update:async()=>({}),query:async()=>[{id:42}]},
  storage:{local:fakeArea(mock),session:fakeArea(sessionData),onChanged:{addListener:cb=>{configListener=cb}}}
};
window.Audio=class {
  constructor(url){this.url=url;this.muted=true;this.events={}}
  addEventListener(k,cb){this.events[k]=cb}
  pause(){}
  async play(){
    if(this.muted||!this.volume)throw Error('Muted test output');
    audioStarts.push(this.url.split('/').pop());
    Promise.resolve().then(()=>this.events.ended?.());
  }
};
window.onerror=(m,u,l)=>{document.title='FAIL '+l+' '+m;document.getElementById('report').textContent+='\n'+m};
window.onunhandledrejection=e=>{document.title='FAIL '+e.reason};
